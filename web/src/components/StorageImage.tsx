import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { getDownloadURL, ref } from 'firebase/storage';
import { storage } from '../firebase';

const CACHE_KEY = 'fkb.urls';
const memory = new Map<string, string>(Object.entries(JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as Record<string, string>));
const pending = new Map<string, Promise<string>>();

function persist() {
  // Keep the newest 600 entries so the map can't grow forever.
  const entries = [...memory.entries()].slice(-600);
  localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
}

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

export function useImageUrl(path: string | null | undefined): string | null {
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
  }, [path]);
  return url;
}

export function StorageImage({ path, alt, ...rest }: { path: string | null | undefined; alt: string } & Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'>) {
  const url = useImageUrl(path);
  if (!url) return <span className={`img-placeholder ${rest.className ?? ''}`} aria-hidden="true" />;
  return <img src={url} alt={alt} loading="lazy" decoding="async" {...rest} />;
}
