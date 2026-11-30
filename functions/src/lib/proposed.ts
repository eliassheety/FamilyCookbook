// Sanitizes a suggestion's `proposed` payload before it is applied with the admin SDK
// (which bypasses validRecipe in firestore.rules). Pure — unit-tested.
import { asRecipeText, asString } from '../ai/validate';
import { LABEL_ID_RE } from './util';
import type { RecipeSource, RecipeText, SourceType, Suggestion } from '@shared/types';

const SOURCE_TYPES: SourceType[] = ['url', 'photo', 'text', 'manual'];
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 100000 ? v : null);

export type SanitizedProposed = Partial<Suggestion['proposed']>;

/** Returns only well-formed fields; `text` only if original has a title. Never throws. */
export function sanitizeProposed(raw: unknown): SanitizedProposed {
  const p = isObj(raw) ? raw : {};
  const out: SanitizedProposed = {};

  if (isObj(p.text)) {
    const original = asRecipeText(p.text.original);
    if (original?.title) {
      const text: Record<string, RecipeText> = { original };
      for (const k of ['de', 'en', 'ar'] as const) {
        const t = asRecipeText(p.text[k]);
        if (t && (t.title || t.ingredients.length || t.steps.length)) text[k] = t;
      }
      out.text = text as unknown as Suggestion['proposed']['text'];
    }
  }
  for (const k of ['servings', 'prepMinutes', 'cookMinutes', 'totalMinutes'] as const) if (k in p) out[k] = num(p[k]);
  if (Array.isArray(p.labels)) {
    out.labels = [...new Set(p.labels.filter((l): l is string => typeof l === 'string' && LABEL_ID_RE.test(l)))].slice(0, 50);
  }
  if (isObj(p.source) && SOURCE_TYPES.includes(p.source.type as SourceType)) {
    const src: RecipeSource = { type: p.source.type as SourceType };
    const url = asString(p.source.url, 2048);
    if (url && /^https?:\/\//i.test(url)) src.url = url;
    const name = asString(p.source.name, 200);
    const author = asString(p.source.author, 200);
    if (name) src.name = name;
    if (author) src.author = author;
    out.source = src;
  }
  return out;
}
