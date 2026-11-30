import type { Recipe, RecipeText } from '@shared/types';

const ARABIC_MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;
const TATWEEL = /ـ/g;
const LATIN_MARKS = /[̀-ͯ]/g;

/**
 * Normalizes text for diacritics-insensitive search in German, English,
 * Arabic and Arabizi: lower-case, strip Latin accents (ä→a, é→e), ß→ss,
 * strip Arabic tashkeel and tatweel, unify alef/yeh/teh-marbuta variants.
 */
export function normalizeForSearch(input: string): string {
  return input
    .normalize('NFKD')
    .replace(LATIN_MARKS, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(ARABIC_MARKS, '')
    .replace(TATWEEL, '')
    .replace(/[آأإٱ]/g, 'ا') // آ أ إ ٱ → ا
    .replace(/ى/g, 'ي') // ى → ي
    .replace(/ة/g, 'ه') // ة → ه
    .replace(/ؤ/g, 'و') // ؤ → و
    .replace(/ئ/g, 'ي') // ئ → ي
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function tokenize(query: string): string[] {
  return normalizeForSearch(query).split(' ').filter(Boolean);
}

function textHaystack(t: RecipeText | undefined): string {
  if (!t) return '';
  return [t.title, ...t.ingredients.map((i) => i.name)].join(' ');
}

/** Everything a recipe can be found by: titles + ingredient names in all languages. */
export function recipeHaystack(r: Pick<Recipe, 'text'>): string {
  const { original, de, en, ar } = r.text;
  return normalizeForSearch([original, de, en, ar].map(textHaystack).join(' '));
}

/** All query tokens must appear somewhere (prefix-free substring match). */
export function matchesQuery(haystack: string, tokens: string[]): boolean {
  return tokens.every((tok) => haystack.includes(tok));
}
