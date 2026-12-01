import { get, del } from 'idb-keyval';

/** Data the service worker stashed from an Android "Share with…" POST. */
export interface SharedPayload {
  title?: string;
  text?: string;
  url?: string;
  /** Materialised copies (Blob with type) — File handles from the share POST don't survive reliably in IndexedDB. */
  files: Blob[];
  at: number;
}

export const SHARE_KEY = 'fkb-share-inbox';
const MAX_AGE = 24 * 3600 * 1000;

/** Reads the stashed share WITHOUT removing it (it is removed only after the draft was created — clearSharedPayload). */
export async function peekSharedPayload(): Promise<SharedPayload | null> {
  const p = await get<SharedPayload>(SHARE_KEY);
  if (!p) return null;
  if (Date.now() - p.at > MAX_AGE) {
    await del(SHARE_KEY); // stale share from yesterday
    return null;
  }
  return p;
}

export async function clearSharedPayload(): Promise<void> {
  await del(SHARE_KEY);
}

const URL_RE = /https?:\/\/[^\s<>"']+/gi;
const trimUrl = (u: string) => u.replace(/[).,;!?]+$/, '');

/** Pulls the first URL out of shared or pasted text; every occurrence of it is removed from the rest. */
export function splitUrlAndText(raw: string): { url?: string; text?: string } {
  const all = raw.match(URL_RE);
  if (!all) return { text: raw.trim() || undefined };
  const url = trimUrl(all[0]);
  const text = raw
    .split(url)
    .join(' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
  return { url, text: text || undefined };
}

/** url + text for the draft from an Android share: title kept (also without text), the link only once. */
export function sharedInput(p: Pick<SharedPayload, 'title' | 'text' | 'url'>): { url?: string; text?: string } {
  const fromText = splitUrlAndText([p.text, p.url].filter(Boolean).join('\n'));
  const url = p.url ? trimUrl(p.url) : fromText.url;
  let text = fromText.text;
  if (url && text) text = text.split(url).join(' ').replace(/\s+\n/g, '\n').trim() || undefined;
  const title = p.title?.trim();
  if (title && title !== url && !(text ?? '').includes(title)) text = text ? `${title}\n${text}` : title;
  return { url, text };
}
