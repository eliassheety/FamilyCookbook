// Pure parsing for the iPhone Shortcut import endpoint.
import { cleanString, extractFirstUrl } from './util';

/** Body may arrive as parsed JSON, a raw string or a Buffer (Shortcuts often send text/plain). */
export function parseBody(body: unknown, rawBody?: Buffer): Record<string, unknown> | null {
  let b: unknown = body;
  if (Buffer.isBuffer(b)) b = b.toString('utf8');
  if ((b === undefined || b === null || (typeof b === 'object' && !Array.isArray(b) && Object.keys(b as object).length === 0)) && rawBody?.length) {
    b = rawBody.toString('utf8');
  }
  if (typeof b === 'string') {
    try {
      b = JSON.parse(b);
    } catch {
      return null;
    }
  }
  return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : null;
}

/** Normalizes url/text per Shortcut quirks: empty strings absent, URL pulled out of text. */
export function normalizeImportFields(body: Record<string, unknown>): { url?: string; text?: string } {
  let url = cleanString(body.url, 2048);
  let text = cleanString(body.text, 50000);
  if (url && !/^https?:\/\//i.test(url)) {
    // A Shortcut may hand over "example.com/x" or text in the url field.
    const ex = extractFirstUrl(url);
    if (ex.url) url = ex.url;
    else {
      text = [url, text].filter(Boolean).join('\n');
      url = undefined;
    }
  }
  if (!url && text) {
    const ex = extractFirstUrl(text);
    if (ex.url) {
      url = ex.url;
      text = ex.rest || undefined;
    }
  }
  return { url, text };
}

/** Optional recipe name from the Shortcut ("name" or "title"); one line, max 200 chars. */
export function importName(body: Record<string, unknown>): string | undefined {
  const raw = cleanString(body.name, 1000) ?? cleanString(body.title, 1000);
  const one = raw?.replace(/\s+/g, ' ').trim().slice(0, 200);
  return one || undefined;
}
