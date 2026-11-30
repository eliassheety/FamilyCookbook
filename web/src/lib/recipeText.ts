import type { Lang, Recipe, RecipeText, SourceLang } from '@shared/types';

/** The language the original is shown in for UI purposes. */
export function isOriginalIn(r: Pick<Recipe, 'originalLanguage'>, lang: Lang): boolean {
  return r.originalLanguage === lang;
}

/** Text to read in `lang`: translation if present, original otherwise. */
export function pickText(r: Pick<Recipe, 'text' | 'originalLanguage'>, lang: Lang, showOriginal = false): { text: RecipeText; isOriginal: boolean } {
  if (showOriginal || isOriginalIn(r, lang)) return { text: r.text.original, isOriginal: true };
  const t = r.text[lang];
  if (t && t.title) return { text: t, isOriginal: false };
  return { text: r.text.original, isOriginal: true };
}

export function displayTitle(r: Pick<Recipe, 'text' | 'originalLanguage'>, lang: Lang): string {
  return pickText(r, lang).text.title || r.text.original.title;
}

export function dirFor(lang: SourceLang | Lang): 'rtl' | 'ltr' {
  return lang === 'ar' ? 'rtl' : 'ltr';
}

export function emptyText(): RecipeText {
  return { title: '', description: '', ingredients: [], steps: [], notes: '' };
}

/** Unicode bidi isolate (FSI…PDI) for user text interpolated into translated UI strings. */
export function iso(s: string | number): string {
  return `⁨${s}⁩`;
}
