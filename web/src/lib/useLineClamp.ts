import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * How many of `total` optional items fit in a wrapping row of at most `maxLines` lines.
 * Render that many items plus a trailing "+N more" item when some are hidden; the hook
 * measures after layout (before paint) and drops one item at a time until everything,
 * including the "+N" item, fits. Re-measures when `key` (the content) or the width changes.
 */
export function useLineClamp(ref: RefObject<HTMLElement | null>, total: number, key: string, maxLines = 2): number {
  const [state, setState] = useState({ key, visible: total });
  const stale = state.key !== key;
  const visible = stale ? total : Math.min(state.visible, total);

  useLayoutEffect(() => {
    if (stale) {
      setState({ key, visible: total });
      return;
    }
    const el = ref.current;
    if (!el || visible === 0) return;
    if (countLines([...el.children].map((k) => (k as HTMLElement).offsetTop)) > maxLines) setState({ key, visible: visible - 1 });
  });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let w = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === w) return;
      w = el.clientWidth;
      setState((s) => ({ ...s, visible: Number.MAX_SAFE_INTEGER }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);

  return visible;
}

/** Rows in a wrapping flex line-up, from the children's offsetTop (items of one row differ by a few px when centred). */
export function countLines(tops: number[], tolerance = 12): number {
  let lines = 0;
  let row = -Infinity;
  for (const top of [...tops].sort((a, b) => a - b)) {
    if (top > row + tolerance) {
      lines++;
      row = top;
    }
  }
  return lines;
}
