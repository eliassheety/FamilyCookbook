import type { Lang, Recipe, RecipeText, SourceLang } from '@shared/types';

export type RecipeLangChoice = 'original' | Lang;

const LANGS_ORDER: Lang[] = ['de', 'en', 'ar'];

/** The language the original is shown in for UI purposes. */
export function isOriginalIn(r: Pick<Recipe, 'originalLanguage'>, lang: Lang): boolean {
  return r.originalLanguage === lang;
}

/** Language versions actually available on a recipe (original + any populated translations). */
export function availableRecipeLangs(r: Pick<Recipe, 'text' | 'originalLanguage'>): RecipeLangChoice[] {
  const translated = LANGS_ORDER.filter((l) => l !== r.originalLanguage && !!r.text[l]?.title);
  if (r.originalLanguage === 'de' || r.originalLanguage === 'en' || r.originalLanguage === 'ar') {
    const set = new Set<Lang>([r.originalLanguage, ...translated]);
    return LANGS_ORDER.filter((l) => set.has(l));
  }
  return ['original', ...translated];
}

/** Pick text for an explicit recipe-language override (or follow appLang when chosen is null). */
export function pickRecipeLang(
  r: Pick<Recipe, 'text' | 'originalLanguage'>,
  appLang: Lang,
  chosen: RecipeLangChoice | null,
): { choice: RecipeLangChoice; text: RecipeText; isOriginal: boolean; textLang: SourceLang } {
  const choices = availableRecipeLangs(r);
  const fallback: RecipeLangChoice = choices.includes(appLang) ? appLang : choices[0] ?? 'original';
  const choice: RecipeLangChoice = chosen && choices.includes(chosen) ? chosen : fallback;
  if (choice === 'original' || isOriginalIn(r, choice)) {
    return { choice, text: r.text.original, isOriginal: true, textLang: r.originalLanguage };
  }
  const t = r.text[choice];
  if (t && t.title) return { choice, text: t, isOriginal: false, textLang: choice };
  return { choice: choices[0] ?? 'original', text: r.text.original, isOriginal: true, textLang: r.originalLanguage };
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
