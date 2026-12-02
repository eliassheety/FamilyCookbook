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
    const tops = [...el.children].map((k) => (k as HTMLElement).offsetTop);
    if (countLines(tops) <= maxLines) return;
    // Jump directly to how many optional items (children 1..visible) sit on the first `maxLines` rows
    // instead of decrementing by 1 per render (avoids 4–5 forced reflows on initial paint).
    const rows: number[] = [];
    let fit = 0;
    for (let i = 0; i < tops.length; i++) {
      const top = tops[i];
      if (!rows.some((r) => Math.abs(r - top) <= 12)) rows.push(top);
      if (rows.length > maxLines) break;
      if (i > 0 && i <= visible) fit++;
    }
    setState({ key, visible: Math.min(fit, visible - 1) });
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
