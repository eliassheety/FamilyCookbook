import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { getDownloadURL, ref } from 'firebase/storage';
import { storage } from '../firebase';

const CACHE_KEY = 'fkb.urls';
const memory = new Map<string, string>(Object.entries(JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as Record<string, string>));
const pending = new Map<string, Promise<string>>();

let persistTimer: ReturnType<typeof setTimeout> | null = null;
function flushPersist() {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  // Keep the newest 600 entries so the map can't grow forever.
  const entries = [...memory.entries()].slice(-600);
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* quota / private browsing */
  }
}
function persist() {
  if (persistTimer) return;
  persistTimer = setTimeout(flushPersist, 300);
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', flushPersist);

/** Resolves a Storage path (or passes through an http URL). Download URLs are remembered so photos work offline. */
export function resolveImageUrl(path: string): Promise<string> {
  if (/^(https?:|blob:|data:)/.test(path)) return Promise.resolve(path);
  const hit = memory.get(path);
  if (hit) return Promise.resolve(hit);
  let p = pending.get(path);
  if (!p) {
    p = getDownloadURL(ref(storage, path)).then((url) => {
      memory.set(path, url);
      persist();
      pending.delete(path);
      return url;
    });
    p.catch(() => pending.delete(path));
    pending.set(path, p);
  }
  return p;
}

export function forgetImageUrl(path: string) {
  memory.delete(path);
  persist();
}

export function useImageUrl(path: string | null | undefined, retry = 0): string | null {
  const [url, setUrl] = useState<string | null>(() => (path ? (memory.get(path) ?? (/^(https?:|blob:|data:)/.test(path) ? path : null)) : null));
  useEffect(() => {
    let alive = true;
    if (!path) {
      setUrl(null);
      return;
    }
    resolveImageUrl(path)
      .then((u) => alive && setUrl(u))
      .catch(() => alive && setUrl(null));
    return () => {
      alive = false;
    };
  }, [path, retry]);
  return url;
}

export function StorageImage({
  path,
  alt,
  lcpKey,
  onError,
  ...rest
}: { path: string | null | undefined; alt: string; lcpKey?: string } & Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'>) {
  // A remembered download URL goes stale when a file is rewritten with a new token (e.g. the
  // function-made thumb.jpg): on a load error forget it and resolve a fresh URL once.
  const [retry, setRetry] = useState(0);
  useEffect(() => setRetry(0), [path]);
  const url = useImageUrl(path, retry);
  useEffect(() => {
    if (!lcpKey || !url) return;
    try {
      if (localStorage.getItem(lcpKey) !== url) localStorage.setItem(lcpKey, url);
    } catch {
      /* ignore storage errors */
    }
  }, [lcpKey, url]);
  if (!url) return <span className={`img-placeholder ${rest.className ?? ''}`} aria-hidden="true" />;
  return (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={(e) => {
        if (path && retry === 0 && !/^(https?:|blob:|data:)/.test(path)) {
          forgetImageUrl(path);
          setRetry(1);
        }
        onError?.(e);
      }}
      {...rest}
    />
  );
}
