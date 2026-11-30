import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import zlib from 'node:zlib';
import type { AddressInfo } from 'node:net';
import { pinnedLookup, requestPinned, resolvePublic, safeFetch } from '../src/lib/fetch';

let server: http.Server;
let port = 0;
const seenHosts: string[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    seenHosts.push(String(req.headers.host));
    if (req.url === '/gz') {
      res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' });
      res.end(zlib.gzipSync('<html>hallo</html>'));
    } else {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('pinned-ok');
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

async function readAll(body: AsyncIterable<Buffer>): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of body) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

describe('resolvePublic', () => {
  const fake = (addrs: { address: string; family: number }[]) => async () => addrs;
  it('rejects private literals and names (incl. trailing dot, mapped/NAT64 IPv6)', async () => {
    for (const u of ['http://localhost./', 'http://127.0.0.1/', 'http://[::ffff:7f00:1]/', 'http://[::ffff:127.0.0.1]/', 'http://[64:ff9b::a9fe:a9fe]/', 'http://metadata.google.internal./', 'ftp://x.at/', 'http://u:p@x.at/'])
      await expect(resolvePublic(new URL(u), fake([{ address: '8.8.8.8', family: 4 }])), u).rejects.toThrow();
  });
  it('rejects names that resolve to any private address (DNS)', async () => {
    await expect(resolvePublic(new URL('https://evil.example/'), fake([{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.5', family: 4 }]))).rejects.toThrow(/private/);
    await expect(resolvePublic(new URL('https://evil.example/'), fake([{ address: '::ffff:a00:1', family: 6 }]))).rejects.toThrow(/private/);
    await expect(resolvePublic(new URL('https://evil.example/'), fake([]))).rejects.toThrow();
  });
  it('returns the vetted public address to pin', async () => {
    expect(await resolvePublic(new URL('https://chefkoch.de./x'), fake([{ address: '2a00:1450::1', family: 6 }]))).toEqual({ address: '2a00:1450::1', family: 6 });
    expect(await resolvePublic(new URL('https://8.8.8.8/'))).toEqual({ address: '8.8.8.8', family: 4 });
  });
});

describe('pinning', () => {
  it('pinnedLookup answers both lookup call styles with the pin', () => {
    const lk = pinnedLookup({ address: '1.2.3.4', family: 4 }) as unknown as (h: string, o: unknown, cb: (...a: unknown[]) => void) => void;
    lk('x', { all: true }, (err, addrs) => expect([err, addrs]).toEqual([null, [{ address: '1.2.3.4', family: 4 }]]));
    lk('x', {}, (err, a, f) => expect([err, a, f]).toEqual([null, '1.2.3.4', 4]));
  });
  it('connects to the pinned IP although the hostname does not resolve; Host header keeps the name', async () => {
    const res = await requestPinned(new URL(`http://does-not-exist.invalid:${port}/`), { address: '127.0.0.1', family: 4 }, {}, new AbortController().signal);
    expect(res.status).toBe(200);
    expect(await readAll(res.body as AsyncIterable<Buffer>)).toBe('pinned-ok');
    expect(seenHosts.at(-1)).toBe(`does-not-exist.invalid:${port}`);
  });
  it('decompresses gzip bodies', async () => {
    const res = await requestPinned(new URL(`http://x.invalid:${port}/gz`), { address: '127.0.0.1', family: 4 }, {}, new AbortController().signal);
    expect(await readAll(res.body as AsyncIterable<Buffer>)).toBe('<html>hallo</html>');
  });
  it('safeFetch refuses a name that resolves to loopback (rebinding)', async () => {
    await expect(safeFetch(`http://rebind.example:${port}/`, { maxBytes: 1000, resolver: async () => [{ address: '127.0.0.1', family: 4 }] })).rejects.toThrow(/private/);
  });
});
