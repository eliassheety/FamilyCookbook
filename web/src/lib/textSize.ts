// Per-device text size preference ("normal" | "large") for easier reading.
import { useEffect, useState } from 'react';

export type TextSize = 'normal' | 'large';
export const TEXT_SIZE_KEY = 'fkb.textSize';

const listeners = new Set<(size: TextSize) => void>();

export function readTextSize(): TextSize {
  try {
    return localStorage.getItem(TEXT_SIZE_KEY) === 'large' ? 'large' : 'normal';
  } catch {
    return 'normal';
  }
}

export function applyTextSize(size: TextSize) {
  if (typeof document !== 'undefined') {
    if (size === 'large') document.documentElement.dataset.textSize = 'large';
    else delete document.documentElement.dataset.textSize;
  }
  try {
    if (size === 'large') localStorage.setItem(TEXT_SIZE_KEY, 'large');
    else localStorage.removeItem(TEXT_SIZE_KEY);
  } catch {
    /* ignore storage errors (e.g. private browsing) */
  }
  for (const fn of listeners) fn(size);
}

export function useTextSize(): [TextSize, (size: TextSize) => void] {
  const [size, setSize] = useState<TextSize>(readTextSize);

  useEffect(() => {
    listeners.add(setSize);
    const onStorage = (e: StorageEvent) => {
      if (e.key === TEXT_SIZE_KEY) {
        const next = readTextSize();
        if (next === 'large') document.documentElement.dataset.textSize = 'large';
        else delete document.documentElement.dataset.textSize;
        setSize(next);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(setSize);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return [size, applyTextSize];
}
