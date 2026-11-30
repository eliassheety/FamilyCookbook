import { get, del } from 'idb-keyval';

/** Data the service worker stashed from an Android "Share with…" POST. */
export interface SharedPayload {
  title?: string;
  text?: string;
  url?: string;
  files: File[];
  at: number;
}

export const SHARE_KEY = 'fkb-share-inbox';

export async function takeSharedPayload(): Promise<SharedPayload | null> {
  const p = await get<SharedPayload>(SHARE_KEY);
  if (!p) return null;
  await del(SHARE_KEY);
  // Ignore stale shares older than a day.
  if (Date.now() - p.at > 24 * 3600 * 1000) return null;
  return p;
}

const URL_RE = /https?:\/\/[^\s<>"']+/i;

/** Pulls the first URL out of shared or pasted text, returning the rest as text. */
export function splitUrlAndText(raw: string): { url?: string; text?: string } {
  const m = raw.match(URL_RE);
  if (!m) return { text: raw.trim() || undefined };
  const url = m[0].replace(/[).,;!?]+$/, '');
  const text = raw.replace(m[0], '').trim();
  return { url, text: text || undefined };
}
