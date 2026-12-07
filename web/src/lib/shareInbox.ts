import { get, del } from 'idb-keyval';

/** Data the service worker stashed from an Android "Share with…" POST. */
export interface SharedPayload {
  title?: string;
  text?: string;
  url?: string;
  /** Materialised copies (Blob with type) — File handles from the share POST don't survive reliably in IndexedDB. */
  files: Blob[];
  /** Shared PDF documents, materialised as Blobs with type application/pdf. */
  pdfFiles?: Blob[];
  /** Shared audio files (e.g. WhatsApp voice notes), materialised as Blobs with audio MIME types. */
  audioFiles?: Blob[];
  at: number;
}

export const SHARE_KEY = 'fkb-share-inbox';
const MAX_AGE = 24 * 3600 * 1000;

const AUDIO_EXT_MIME: Record<string, string> = {
  opus: 'audio/ogg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  mp3: 'audio/mpeg',
  aac: 'audio/aac',
  wav: 'audio/wav',
  webm: 'audio/webm',
  flac: 'audio/flac',
  '3gp': 'audio/3gpp',
  '3gpp': 'audio/3gpp',
};
const AUDIO_FILENAME_RE = /\.(opus|ogg|oga|m4a|mp3|aac|wav|webm|flac|3gp|3gpp)$/i;
const PDF_FILENAME_RE = /\.pdf$/i;

/** True when a file's declared MIME type or filename identifies it as a PDF. */
export function isPdfFile(type: string, name = ''): boolean {
  const base = (type || '').split(';')[0].trim().toLowerCase();
  return base === 'application/pdf' || PDF_FILENAME_RE.test(name.trim());
}

/** Infers a normalised audio MIME type from a shared File's type/name (handles WhatsApp .opus and application/ogg). */
export function inferAudioMime(type: string, name: string): string {
  const base = (type || '').split(';')[0].trim().toLowerCase();
  if (base === 'application/ogg') return 'audio/ogg';
  if (base.startsWith('audio/')) return base;
  const ext = /\.([a-z0-9]{2,5})$/i.exec(name)?.[1]?.toLowerCase();
  return (ext && AUDIO_EXT_MIME[ext]) || '';
}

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
export function sharedInput(p: Pick<SharedPayload, 'title' | 'text' | 'url' | 'audioFiles' | 'pdfFiles'>): { url?: string; text?: string } {
  const fromText = splitUrlAndText([p.text, p.url].filter(Boolean).join('\n'));
  const url = p.url ? trimUrl(p.url) : fromText.url;
  let text = fromText.text;
  if (url && text) text = text.split(url).join(' ').replace(/\s+\n/g, '\n').trim() || undefined;
  const title = p.title?.trim();
  // Android often puts the filename ("PTT-20261202-WA0001.opus" or "recipe.pdf") in title when sharing a file.
  const isBareAudioFilename = !!p.audioFiles?.length && !!title && AUDIO_FILENAME_RE.test(title) && !/\s/.test(title);
  const isBarePdfFilename = !!p.pdfFiles?.length && !!title && PDF_FILENAME_RE.test(title) && !/\s/.test(title);
  if (title && !isBareAudioFilename && !isBarePdfFilename && title !== url && !(text ?? '').includes(title)) text = text ? `${title}\n${text}` : title;
  return { url, text };
}
