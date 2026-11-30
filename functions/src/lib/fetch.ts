// Server-side fetch with SSRF guard, redirect checks, timeout and size cap.
// Every hop resolves the host once, checks all addresses, and then connects to exactly that
// vetted address (DNS pinning via the `lookup` override) — no second resolution that a
// rebinding DNS server could answer differently.
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP, type LookupFunction } from 'node:net';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import type { Readable } from 'node:stream';
import { isPrivateHost, normalizeHost } from './util';

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export type Resolver = (host: string) => Promise<{ address: string; family: number }[]>;

const defaultResolver: Resolver = (host) => dnsLookup(host, { all: true, verbatim: true });

/** Validates the URL and returns one vetted public address to connect to. */
export async function resolvePublic(url: URL, resolve: Resolver = defaultResolver): Promise<ResolvedAddress> {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only http(s) URLs');
  if (url.username || url.password) throw new Error('Credentials in URL not allowed');
  const host = normalizeHost(url.hostname);
  if (isPrivateHost(host)) throw new Error('Host not allowed');
  const literal = isIP(host);
  const addrs = literal ? [{ address: host, family: literal }] : await resolve(host);
  if (!addrs.length || addrs.some((a) => isPrivateHost(a.address))) throw new Error('Host resolves to a private address');
  const a = addrs[0];
  return { address: normalizeHost(a.address), family: a.family === 6 ? 6 : 4 };
}

/** A `lookup` for http(s).request that always answers with the pinned address. */
export function pinnedLookup(pin: ResolvedAddress): LookupFunction {
  return ((_hostname: string, options: { all?: boolean } | number | undefined, cb: (...args: unknown[]) => void) => {
    const callback = typeof options === 'function' ? (options as (...args: unknown[]) => void) : cb;
    const all = typeof options === 'object' && options?.all;
    if (all) callback(null, [{ address: pin.address, family: pin.family }]);
    else callback(null, pin.address, pin.family);
  }) as unknown as LookupFunction;
}

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Readable;
}

/** One GET request over a connection to the pinned address (SNI / Host header stay the original host). */
export function requestPinned(url: URL, pin: ResolvedAddress, headers: Record<string, string>, signal: AbortSignal): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(url, { method: 'GET', headers, lookup: pinnedLookup(pin), signal, agent: false }, (res) => {
      const enc = String(res.headers['content-encoding'] ?? '').toLowerCase().trim();
      let body: Readable = res;
      if (enc === 'gzip' || enc === 'x-gzip') body = res.pipe(zlib.createGunzip());
      else if (enc === 'br') body = res.pipe(zlib.createBrotliDecompress());
      else if (enc === 'deflate') body = res.pipe(zlib.createInflate());
      if (body !== res) res.on('error', (e) => body.destroy(e));
      resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
    });
    req.on('error', reject);
    req.end();
  });
}

const header = (h: http.IncomingHttpHeaders, k: string) => {
  const v = h[k];
  return Array.isArray(v) ? v[0] : v;
};

export async function safeFetch(
  rawUrl: string,
  opts: { maxBytes: number; timeoutMs?: number; accept?: string; truncate?: boolean; resolver?: Resolver },
): Promise<{ body: Buffer; finalUrl: string; contentType: string }> {
  let url = new URL(rawUrl);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error('Timeout')), opts.timeoutMs ?? 15000);
  try {
    for (let hop = 0; hop < 6; hop++) {
      const pin = await resolvePublic(url, opts.resolver);
      const res = await requestPinned(
        url,
        pin,
        { 'user-agent': UA, accept: opts.accept ?? '*/*', 'accept-language': 'de,en;q=0.8,ar;q=0.6', 'accept-encoding': 'gzip, deflate, br' },
        ctrl.signal,
      );
      const location = header(res.headers, 'location');
      if (res.status >= 300 && res.status < 400 && location) {
        res.body.destroy();
        url = new URL(location, url);
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        res.body.destroy();
        throw new Error(`HTTP ${res.status}`);
      }
      const len = Number(header(res.headers, 'content-length') ?? 0);
      if (len > opts.maxBytes && !opts.truncate && !header(res.headers, 'content-encoding')) {
        res.body.destroy();
        throw new Error('Response too large');
      }
      const chunks: Buffer[] = [];
      let total = 0;
      try {
        for await (const chunk of res.body as AsyncIterable<Buffer>) {
          total += chunk.length;
          if (total > opts.maxBytes) {
            if (!opts.truncate) throw new Error('Response too large');
            chunks.push(chunk.subarray(0, chunk.length - (total - opts.maxBytes)));
            break; // keep the head (JSON-LD / meta tags)
          }
          chunks.push(chunk);
        }
      } finally {
        res.body.destroy();
      }
      return { body: Buffer.concat(chunks), finalUrl: url.toString(), contentType: header(res.headers, 'content-type') ?? '' };
    }
    throw new Error('Too many redirects');
  } finally {
    clearTimeout(timer);
  }
}

/** For the AI pipeline's ctx.fetchUrl. */
export async function fetchHtml(url: string): Promise<{ html: string; finalUrl: string }> {
  const r = await safeFetch(url, { maxBytes: 3 * 1024 * 1024, truncate: true, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5' });
  if (r.contentType && !/html|xml|text\/plain/i.test(r.contentType)) throw new Error(`Unsupported content type ${r.contentType}`);
  return { html: r.body.toString('utf8'), finalUrl: r.finalUrl };
}
