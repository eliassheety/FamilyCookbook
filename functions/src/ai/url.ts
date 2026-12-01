// URL helpers + default page fetcher.

const TRACKING_PARAMS = new Set([
  'fbclid', 'gclid', 'dclid', 'msclkid', 'igsh', 'igshid', 'dmpr', 'ig_rid', 'si', 'mc_cid', 'mc_eid', '_ga', '_gl',
  // TikTok share junk
  '_r', '_t', 'is_from_webapp', 'sender_device', 'is_copy_url', 'share_app_id', 'share_link_id',
]);
/** Only stripped on YouTube (too generic elsewhere). */
const YOUTUBE_PARAMS = new Set(['feature', 'pp']);

/**
 * Normalize a shared URL: add https if missing, lower-case host, drop fragment, tracking params
 * (utm_*, fbclid, igsh, si …) and a trailing slash. Returns null if it is not a valid http(s) URL.
 * Also used by the backend for duplicate detection (same-url).
 */
export function normalizeUrl(raw: string): string | null {
  let s = (raw || '').trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    if (/^[\w-]+(\.[\w-]+)+(\/|$|\?)/.test(s)) s = 'https://' + s;
    else return null;
  }
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  u.hash = '';
  u.hostname = u.hostname.toLowerCase();
  const yt = /(^|\.)(youtube\.com|youtu\.be)$/.test(u.hostname);
  for (const key of [...new Set(u.searchParams.keys())]) {
    const k = key.toLowerCase();
    if (k.startsWith('utm_') || TRACKING_PARAMS.has(k) || (yt && YOUTUBE_PARAMS.has(k))) u.searchParams.delete(key);
  }
  const path = u.pathname.replace(/\/+$/, '');
  const query = u.searchParams.toString();
  return `${u.protocol}//${u.host}${path}${query ? '?' + query : ''}`;
}

const URL_RE = /\bhttps?:\/\/[^\s<>"'“”‘’]+/gi;

/** All http(s) URLs in a text (trailing punctuation trimmed). */
export function findUrls(text: string): string[] {
  return (text.match(URL_RE) ?? []).map((u) => u.replace(/[),.;:!?\]]+$/, ''));
}

/** True if the text is essentially just a URL (plus a few words like "Check this out"). */
export function isMostlyUrl(text: string): boolean {
  const urls = findUrls(text);
  // the same link pasted twice (share sheets often add it again) still counts as one
  if (!urls.length || new Set(urls.map((u) => normalizeUrl(u) ?? u)).size !== 1) return false;
  let rest = text;
  for (const u of urls) rest = rest.split(u).join(' ');
  rest = rest.replace(/\s+/g, ' ').trim();
  return rest.length <= 80;
}

export type Platform = 'instagram' | 'tiktok' | 'youtube' | 'facebook' | 'pinterest' | 'web';

export function platformOf(url: string): Platform {
  let h = '';
  try {
    h = new URL(url).hostname.replace(/^(www|m|vm|vt)\./, '');
  } catch {
    return 'web';
  }
  if (/(^|\.)instagram\.com$|^instagr\.am$/.test(h)) return 'instagram';
  if (/(^|\.)tiktok\.com$/.test(h)) return 'tiktok';
  if (/(^|\.)youtube\.com$|^youtu\.be$/.test(h)) return 'youtube';
  if (/(^|\.)facebook\.com$|^fb\.watch$/.test(h)) return 'facebook';
  if (/(^|\.)pinterest\.[a-z.]+$|^pin\.it$/.test(h)) return 'pinterest';
  return 'web';
}

export const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const FETCH_TIMEOUT_MS = 15_000;
export const MAX_PAGE_BYTES = 3 * 1024 * 1024;

/** Default fetcher: browser-like UA, 15 s timeout, max 3 MB, follows redirects. */
export async function defaultFetchUrl(url: string): Promise<{ html: string; finalUrl: string }> {
  const res = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      'User-Agent': BROWSER_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'de-AT,de;q=0.9,en;q=0.8,ar;q=0.7',
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const ct = res.headers.get('content-type') ?? '';
  if (ct && !/html|xml|text\/plain/i.test(ct)) throw new Error(`Unsupported content type ${ct}`);
  const len = Number(res.headers.get('content-length') ?? 0);
  if (len > MAX_PAGE_BYTES * 2) throw new Error('Page too large');

  const chunks: Uint8Array[] = [];
  let total = 0;
  if (res.body) {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_PAGE_BYTES) {
        // Keep what we have (JSON-LD and meta tags are usually in <head>).
        chunks.push(value.subarray(0, value.byteLength - (total - MAX_PAGE_BYTES)));
        await reader.cancel().catch(() => undefined);
        break;
      }
      chunks.push(value);
    }
  }
  const buf = Buffer.concat(chunks);
  const charset = /charset=([\w-]+)/i.exec(ct)?.[1] ?? 'utf-8';
  let html: string;
  try {
    html = new TextDecoder(charset).decode(buf);
  } catch {
    html = new TextDecoder('utf-8').decode(buf);
  }
  return { html, finalUrl: res.url || url };
}
