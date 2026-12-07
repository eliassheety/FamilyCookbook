import type { Ingredient } from '@shared/types';

export interface IngredientGroup {
  name?: string;
  items: [Ingredient, number][];
}

/** Group ingredients by `group`, keeping their order of first appearance. */
export function groupIngredients(ingredients: readonly Ingredient[]): IngredientGroup[] {
  const groups: IngredientGroup[] = [];
  ingredients.forEach((ing, i) => {
    const g = groups.find((x) => x.name === ing.group);
    if (g) g.items.push([ing, i]);
    else groups.push({ name: ing.group, items: [[ing, i]] });
  });
  return groups;
}

const UNSAFE_FILENAME_RE = /[<>:"/\\|?*\u0000-\u001f]+/g;

/** Build a clean document title so the browser's "Save as PDF" suggests a readable filename. */
export function formatPrintTitle(subject: string, appName: string): string {
  const cleanSubject = subject.replace(UNSAFE_FILENAME_RE, ' ').replace(/\s+/g, ' ').trim();
  const cleanApp = appName.replace(UNSAFE_FILENAME_RE, ' ').replace(/\s+/g, ' ').trim();
  if (!cleanSubject) return cleanApp || 'Family Cookbook';
  if (!cleanApp || cleanSubject.toLowerCase() === cleanApp.toLowerCase()) return cleanSubject;
  return `${cleanSubject} — ${cleanApp}`;
}

let activeRestore: (() => void) | null = null;

/**
 * Open the browser's Print / Save as PDF dialog synchronously inside a user tap,
 * temporarily setting `document.title` so the suggested PDF filename matches the recipe or cookbook.
 */
export function printWithTitle(subject: string, appName: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // If a previous print session hasn't restored yet, restore first so we capture the true base title.
  activeRestore?.();

  const previousTitle = document.title;
  let restored = false;

  const restore = () => {
    if (restored) return;
    restored = true;
    window.removeEventListener('afterprint', restore);
    clearTimeout(fallbackTimer);
    document.title = previousTitle;
    if (activeRestore === restore) activeRestore = null;
  };

  // Fallback timer in case a mobile browser doesn't fire `afterprint` (e.g. cancelled share/print sheet).
  const fallbackTimer = setTimeout(restore, 60_000);
  activeRestore = restore;

  document.title = formatPrintTitle(subject, appName);
  window.addEventListener('afterprint', restore, { once: true });
  try {
    window.print();
  } catch {
    restore();
  }
}
