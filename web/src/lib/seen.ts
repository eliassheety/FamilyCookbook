// Which recipes this reader has opened — kept on the device (localStorage), per user.
// Used to highlight new recipes someone hasn't looked at yet. No Firestore writes, no rules changes.
import { useEffect, useState } from 'react';

const MAX = 400;
const EVENT = 'fkb:seen';
const key = (uid: string) => `fkb.seen.${uid}`;

export function parseSeen(raw: string | null): string[] {
  try {
    const v = JSON.parse(raw ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Adds `id` as most recent, de-duplicated, capped at `max` (oldest dropped). */
export function addSeen(list: string[], id: string, max = MAX): string[] {
  const next = list.filter((x) => x !== id);
  next.push(id);
  return next.length > max ? next.slice(next.length - max) : next;
}

export function readSeen(uid: string): Set<string> {
  try {
    return new Set(parseSeen(localStorage.getItem(key(uid))));
  } catch {
    return new Set();
  }
}

export function markSeen(uid: string, recipeId: string): void {
  try {
    const list = parseSeen(localStorage.getItem(key(uid)));
    if (list[list.length - 1] === recipeId) return;
    localStorage.setItem(key(uid), JSON.stringify(addSeen(list, recipeId)));
    window.dispatchEvent(new Event(EVENT));
  } catch {
    // storage full or blocked – highlighting is a nicety
  }
}

/** Live set of opened recipe ids for `uid` (updates across tabs too). */
export function useSeen(uid: string): Set<string> {
  const [seen, setSeen] = useState(() => readSeen(uid));
  useEffect(() => {
    const refresh = () => setSeen(readSeen(uid));
    refresh();
    window.addEventListener(EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [uid]);
  return seen;
}
