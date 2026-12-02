// Pure helpers (no Firebase imports) — unit-tested in functions/test.
import { createHash, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { NUTRIENT_KEYS, type Lang, type Nutrition, type Recipe } from '@shared/types';

// ───────────── Tokens ─────────────

export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Extracts the token from an `Authorization: Bearer <token>` header. */
export function parseBearer(header: string | string[] | undefined): string | null {
  const h = Array.isArray(header) ? header[0] : header;
  if (!h) return null;
  const m = /^\s*Bearer\s+([A-Za-z0-9_\-.~+/=]{20,200})\s*$/i.exec(h);
  return m ? m[1] : null;
}

/** Fixed-window rate limit. Returns the new state and whether the call is allowed. */
export function rateLimitStep(
  state: { windowStart: number; count: number } | undefined,
  now: number,
  limit: number,
  windowMs: number,
): { allowed: boolean; state: { windowStart: number; count: number } } {
  if (!state || now - state.windowStart >= windowMs) {
    return { allowed: true, state: { windowStart: now, count: 1 } };
  }
  if (state.count >= limit) return { allowed: false, state };
  return { allowed: true, state: { windowStart: state.windowStart, count: state.count + 1 } };
}

// ───────────── URLs ─────────────

const TRACKING_PARAMS = /^(utm_.*|fbclid|gclid|igshid|igsh|dmpr|ig_rid|si|mc_cid|mc_eid|ref|ref_src|feature|share_id|s|t)$/i;

/** Canonical form for duplicate detection: https, lower host w/o www, no hash, no tracking params, no trailing slash. */
export function normalizeUrl(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  u.protocol = 'https:';
  u.hostname = u.hostname.toLowerCase().replace(/^(www\.|m\.)/, '');
  u.hash = '';
  u.port = '';
  for (const k of [...u.searchParams.keys()]) if (TRACKING_PARAMS.test(k)) u.searchParams.delete(k);
  u.searchParams.sort();
  let s = u.toString();
  if (u.pathname.length > 1) s = s.replace(/\/(\?|$)/, '$1');
  else s = s.replace(/\/$/, '').replace(/\/\?/, '?');
  return s;
}

const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+/i;

/** Returns the first http(s) URL in a text (trailing punctuation trimmed), and the text without it. */
export function extractFirstUrl(text: string): { url: string | null; rest: string } {
  const m = URL_RE.exec(text);
  if (!m) return { url: null, rest: text };
  const url = m[0].replace(/[).,;:!?»”’\]]+$/, '');
  const rest = (text.slice(0, m.index) + text.slice(m.index + url.length)).replace(/[ \t]+\n/g, '\n').trim();
  return { url, rest };
}

/** Lower-cases, strips IPv6 brackets, a zone id and trailing dots ("localhost." → "localhost"). */
export function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/%.*$/, '').replace(/\.+$/, '');
}

function isPrivateV4(h: string): boolean {
  const [a, b, c] = h.split('.').map(Number);
  return (
    a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

/** Expands any valid IPv6 literal (incl. embedded dotted IPv4) into 8 16-bit groups. */
export function expandIPv6(h: string): number[] | null {
  if (isIP(h) !== 6) return null;
  let s = h;
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (v4) {
    const [a, b, c, d] = v4[1].split('.').map(Number);
    s = s.slice(0, -v4[1].length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = s.includes('::') ? s.split('::') : [s, undefined];
  const hp = head ? head.split(':') : [];
  const tp = tail !== undefined && tail ? tail.split(':') : [];
  const fill = tail !== undefined ? 8 - hp.length - tp.length : 0;
  const groups = [...hp, ...Array(fill).fill('0'), ...tp].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

const v4From = (hi: number, lo: number) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

function isPrivateV6(h: string): boolean {
  const g = expandIPv6(h);
  if (!g) return true; // unparsable → refuse
  const zero = (from: number, to: number) => g.slice(from, to).every((x) => x === 0);
  if (zero(0, 8)) return true; // ::
  if (zero(0, 7) && g[7] === 1) return true; // ::1
  if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true; // link-local, site-local
  if ((g[0] & 0xfe00) === 0xfc00) return true; // ULA fc00::/7
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  if (g[0] === 0x0100 && zero(1, 4)) return true; // discard 100::/64
  if (zero(0, 5) && g[5] === 0xffff) return isPrivateV4(v4From(g[6], g[7])); // ::ffff:a.b.c.d (mapped, any notation)
  if (zero(0, 4) && g[4] === 0xffff && g[5] === 0) return isPrivateV4(v4From(g[6], g[7])); // ::ffff:0:a.b.c.d (SIIT)
  if (zero(0, 6)) return isPrivateV4(v4From(g[6], g[7])); // ::a.b.c.d (compatible)
  if (g[0] === 0x0064 && g[1] === 0xff9b && zero(2, 6)) return isPrivateV4(v4From(g[6], g[7])); // NAT64 64:ff9b::/96
  if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 1) return true; // local-use NAT64 64:ff9b:1::/48
  if (g[0] === 0x2002) return isPrivateV4(v4From(g[1], g[2])); // 6to4
  return false;
}

/** True for hostnames/IPs that must never be fetched server-side (SSRF guard). */
export function isPrivateHost(host: string): boolean {
  const h = normalizeHost(host);
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === 'metadata.google.internal' || h === 'metadata') return true;
  const v = isIP(h);
  if (v === 4) return isPrivateV4(h);
  if (v === 6) return isPrivateV6(h);
  if (h.includes(':')) return true; // malformed IPv6
  if (/^[0-9.]+$/.test(h) || /^0x/i.test(h)) return true; // odd numeric IPv4 forms (e.g. "2130706433", "0x7f.1")
  if (!h.includes('.')) return true; // single-label names
  return false;
}

/** Runs `p` with an overall deadline; rejects with `message` when it is exceeded. */
export function withDeadline<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([p, deadline]).finally(() => clearTimeout(timer));
}

/** Document id of the per-user daily AI usage counter. */
export function aiUsageDocId(uid: string, now: Date): string {
  return `${uid}_${dateStamp(now)}`;
}

// ───────────── Duplicate detection ─────────────

const STOPWORDS = new Set([
  'und', 'mit', 'der', 'die', 'das', 'von', 'vom', 'nach', 'art', 'ein', 'eine', 'im', 'in', 'auf', 'zum', 'zur',
  'the', 'and', 'with', 'of', 'a', 'an', 'my', 'best', 'easy', 'recipe', 'rezept', 'einfach', 'einfache', 'einfacher',
  'و', 'مع',
]);

export function titleTokens(title: string): Set<string> {
  const norm = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // Latin diacritics
    .replace(/[ً-ٰٟ]/g, '') // Arabic harakat
    .replace(/ß/g, 'ss')
    .toLowerCase();
  const out = new Set<string>();
  for (const t of norm.split(/[^\p{L}\p{N}]+/u)) {
    if (t.length < 2 || STOPWORDS.has(t)) continue;
    out.add(t);
  }
  return out;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

export interface DupCandidate {
  id: string;
  titles: string[]; // original/de/en titles
  url?: string | null;
}

export type DuplicateHit = { recipeId: string; title: string; reason: 'same-url' | 'similar-title' };

export function findDuplicates(
  newTitles: string[],
  newUrl: string | null | undefined,
  candidates: DupCandidate[],
  threshold = 0.6,
  max = 5,
): DuplicateHit[] {
  const nu = normalizeUrl(newUrl ?? null);
  const newSets = newTitles.filter(Boolean).map(titleTokens).filter((s) => s.size > 0);
  const hits: (DuplicateHit & { score: number })[] = [];
  for (const c of candidates) {
    const title = c.titles.find(Boolean) ?? '';
    if (nu && normalizeUrl(c.url ?? null) === nu) {
      hits.push({ recipeId: c.id, title, reason: 'same-url', score: 2 });
      continue;
    }
    let best = 0;
    for (const t of c.titles) {
      if (!t) continue;
      const ts = titleTokens(t);
      for (const ns of newSets) best = Math.max(best, jaccard(ns, ts));
    }
    if (best >= threshold) hits.push({ recipeId: c.id, title, reason: 'similar-title', score: best });
  }
  return hits
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map(({ score: _s, ...h }) => h);
}

// ───────────── Mentions ─────────────

/** Dedupes mentions, drops the author and anything not in the member uid set; caps at `max`. */
export function validateMentions(mentions: unknown, authorUid: string, memberUids: Set<string>, max = 20): string[] {
  if (!Array.isArray(mentions)) return [];
  const out: string[] = [];
  for (const m of mentions) {
    if (typeof m !== 'string' || m === authorUid || !memberUids.has(m) || out.includes(m)) continue;
    out.push(m);
    if (out.length >= max) break;
  }
  return out;
}

// ───────────── Images ─────────────

export function detectImageType(buf: Buffer): { mediaType: string; ext: string } | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mediaType: 'image/jpeg', ext: 'jpg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return { mediaType: 'image/png', ext: 'png' };
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP')
    return { mediaType: 'image/webp', ext: 'webp' };
  if (buf.subarray(0, 3).toString('ascii') === 'GIF') return { mediaType: 'image/gif', ext: 'gif' };
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (/^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(brand)) return { mediaType: 'image/heic', ext: 'heic' };
    if (/^(avif|avis)$/.test(brand)) return { mediaType: 'image/avif', ext: 'avif' };
  }
  return null;
}

/**
 * Normalizes the Shortcut `images` field: a JSON array of base64 strings OR one string with several
 * base64 images separated by commas. Tolerates whitespace/newlines and `data:image/...;base64,` prefixes.
 */
export function splitBase64Images(input: unknown): string[] {
  const parts: string[] = [];
  const handle = (s: string) => {
    const cleaned = s.replace(/data:[^;,]*;base64,/gi, ',');
    for (const p of cleaned.split(',')) {
      const b = p.replace(/\s+/g, '');
      if (b && b !== 'null') parts.push(b);
    }
  };
  if (typeof input === 'string') handle(input);
  else if (Array.isArray(input)) for (const x of input) if (typeof x === 'string') handle(x);
  return parts;
}

export function isBase64(s: string): boolean {
  return /^[A-Za-z0-9+/_-]+={0,2}$/.test(s);
}

/** Treats undefined/null/""/"null"/"undefined" (after trim) as absent. */
export function cleanString(v: unknown, maxLen: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  if (!t || t === 'null' || t === 'undefined') return undefined;
  return t.slice(0, maxLen);
}

// ───────────── Visibility ─────────────

/** Private recipes ("try first") are visible only to their author — not even to admins. Absent visibility = family. */
export function isPrivate(r: { visibility?: unknown } | undefined | null): boolean {
  return r?.visibility === 'private';
}
export function isVisibleTo(r: { visibility?: unknown; addedBy?: unknown }, uid: string): boolean {
  return !isPrivate(r) || r.addedBy === uid;
}

export function hasNutritionValues(n: Pick<Nutrition, 'perServing'> | null | undefined): boolean {
  return !!n && NUTRIENT_KEYS.some((k) => n.perServing?.[k] != null);
}

/** Pure decision helper for saving an AI nutrition estimate onto a recipe (only if visible, active, and still empty). */
export function shouldPersistRecipeNutrition(
  recipe: Pick<Recipe, 'visibility' | 'addedBy' | 'deletedAt' | 'nutrition'> | null | undefined,
  callerUid: string,
): 'not-found' | 'already-set' | 'persist' {
  if (!recipe || recipe.deletedAt || !isVisibleTo(recipe, callerUid)) return 'not-found';
  return hasNutritionValues(recipe.nutrition) ? 'already-set' : 'persist';
}

// ───────────── Misc ─────────────

export function asLang(v: unknown): Lang {
  return v === 'en' || v === 'ar' || v === 'de' ? v : 'de';
}

/** YYYY-MM-DD in the given time zone. */
export function dateStamp(d: Date, timeZone = 'Europe/Vienna'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export const LABEL_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;

export function slugifyLabelId(s: string): string | null {
  const id = s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return LABEL_ID_RE.test(id) ? id : null;
}

/**
 * Label bookkeeping when a human-approved change sets `newLabels`:
 * removed ones go to removedLabels, added ones to manualLabels (and leave removedLabels).
 */
export function applyLabelChange(
  prev: { labels?: string[]; removedLabels?: string[]; manualLabels?: string[] },
  newLabels: string[],
): { labels: string[]; removedLabels: string[]; manualLabels: string[] } {
  const before = new Set(prev.labels ?? []);
  const after = [...new Set(newLabels.filter((x) => typeof x === 'string'))];
  const afterSet = new Set(after);
  const removed = new Set(prev.removedLabels ?? []);
  const manual = new Set(prev.manualLabels ?? []);
  for (const l of before) if (!afterSet.has(l)) {
    removed.add(l);
    manual.delete(l);
  }
  for (const l of after) if (!before.has(l)) {
    manual.add(l);
    removed.delete(l);
  }
  return { labels: after, removedLabels: [...removed], manualLabels: [...manual].filter((l) => afterSet.has(l)) };
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function isValidEmail(s: unknown): s is string {
  return typeof s === 'string' && s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

/** Runs `fn` over items with bounded concurrency. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

/** JSON with sorted object keys (for change detection). */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  if (typeof (o as { toMillis?: unknown }).toMillis === 'function') return `ts:${(o as { toMillis(): number }).toMillis()}`;
  return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(',')}}`;
}
