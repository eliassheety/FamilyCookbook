// Small hand-written validator/repairer for model output (zod is not available).
import type { ExtractedRecipe, ExtractionResult, Ingredient, LabelCategory, Lang, RecipeText, SourceLang, UncertainFlag } from '@shared/types';
import type { LabelLike } from './types';
import { parseAmount } from '@shared/amount';
import { normalizeUnit } from '@shared/units';

export const LIMITS = {
  ingredients: 120,
  steps: 80,
  flags: 40,
  alternatives: 6,
  labels: 15,
  proposedLabels: 2,
  recipes: 6,
  warnings: 10,
  title: 200,
  shortText: 500,
  longText: 4000,
};

const SOURCE_LANGS: SourceLang[] = ['de', 'en', 'ar', 'ar-Latn', 'other'];
const CATEGORIES: LabelCategory[] = ['type', 'cuisine', 'method', 'diet', 'occasion', 'effort', 'ingredient', 'other'];

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function asString(v: unknown, max = LIMITS.longText): string | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/\u0000/g, '').trim();
  return s ? s.slice(0, max) : undefined;
}

/** number | "1,5" | "1/2" | "1 1/2" | "½" | "1½" | "٢" | "2-3" → number (lower bound) | null */
export function asAmount(v: unknown): number | null {
  return parseAmount(v as string | number | null | undefined)?.amount ?? null;
}

/** Like asAmount, plus the upper bound of a range ("2-3" → 2 / 3). Accepts the model's amountMax too. */
export function asAmountRange(v: unknown, max?: unknown): { amount: number | null; amountMax?: number } {
  const p = parseAmount(v as string | number | null | undefined);
  if (!p) return { amount: null };
  const m = max != null ? parseAmount(max as string | number)?.amount : p.amountMax;
  return m != null && m > p.amount ? { amount: p.amount, amountMax: m } : { amount: p.amount };
}

export function asInt(v: unknown, min: number, max: number): number | null {
  const n = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN;
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n);
  return r >= min && r <= max ? r : null;
}

function asIngredient(v: unknown): Ingredient | null {
  if (typeof v === 'string') {
    const name = asString(v, LIMITS.shortText);
    return name ? { amount: null, unit: null, name } : null;
  }
  if (!isObj(v)) return null;
  const name = asString(v.name, LIMITS.shortText);
  if (!name) return null;
  const range = asAmountRange(v.amount, v.amountMax);
  const ing: Ingredient = {
    amount: range.amount,
    unit: normalizeUnit(asString(v.unit, 40)),
    name,
  };
  if (range.amountMax != null) ing.amountMax = range.amountMax;
  const note = asString(v.note, LIMITS.shortText);
  const originalText = asString(v.originalText, 120);
  const group = asString(v.group, 120);
  if (note) ing.note = note;
  if (originalText) ing.originalText = originalText;
  if (group) ing.group = group;
  return ing;
}

function asStep(v: unknown): string | undefined {
  if (isObj(v)) return asString(v.text ?? v.step ?? v.name, LIMITS.longText);
  const s = asString(v, LIMITS.longText);
  return s?.replace(/^\s*(?:\d{1,2}[.)]|step\s*\d+[:.]?|schritt\s*\d+[:.]?)\s+/i, '').trim() || undefined;
}

export function emptyRecipeText(): RecipeText {
  return { title: '', ingredients: [], steps: [] };
}

/** Repair one RecipeText. Returns undefined if the value is not an object. */
export function asRecipeText(v: unknown): RecipeText | undefined {
  if (!isObj(v)) return undefined;
  const ingredients = (Array.isArray(v.ingredients) ? v.ingredients : [])
    .map(asIngredient)
    .filter((x): x is Ingredient => !!x)
    .slice(0, LIMITS.ingredients);
  const steps = (Array.isArray(v.steps) ? v.steps : typeof v.steps === 'string' ? v.steps.split(/\n+/) : [])
    .map(asStep)
    .filter((x): x is string => !!x)
    .slice(0, LIMITS.steps);
  const t: RecipeText = { title: asString(v.title, LIMITS.title) ?? '', ingredients, steps };
  const description = asString(v.description, LIMITS.longText);
  const notes = asString(v.notes, LIMITS.longText);
  if (description) t.description = description;
  if (notes) t.notes = notes;
  return t;
}

function asFlag(v: unknown): UncertainFlag | null {
  if (!isObj(v)) return null;
  const field = asString(v.field, 80);
  const text = asString(v.text, LIMITS.shortText);
  if (!field || !text) return null;
  const f: UncertainFlag = { field, text, reason: asString(v.reason, LIMITS.shortText) ?? 'uncertain' };
  const alts = Array.isArray(v.alternatives)
    ? [...new Set(v.alternatives.map((a) => asString(a, 200)).filter((a): a is string => !!a && a !== text))].slice(0, LIMITS.alternatives)
    : [];
  if (alts.length) f.alternatives = alts;
  return f;
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

const normName = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');

/** Keep only ids of active labels; dedupe; clamp. */
export function filterLabelIds(ids: unknown, labels: LabelLike[]): string[] {
  const active = new Set(labels.filter((l) => !l.status || l.status === 'active').map((l) => l.id));
  const arr = Array.isArray(ids) ? ids : [];
  const out: string[] = [];
  for (const raw of arr) {
    const id = typeof raw === 'string' ? raw.trim() : '';
    if (id && active.has(id) && !out.includes(id)) out.push(id);
  }
  return out.slice(0, LIMITS.labels);
}

/**
 * Repair proposed labels: valid slug + category + names; a proposal that matches an existing
 * label (by id or by any name) is turned into that label id instead (returned in `mapped`).
 */
export function repairProposedLabels(v: unknown, labels: LabelLike[]) {
  const proposed: ExtractionResult['proposedLabels'] = [];
  const mapped: string[] = [];
  const byId = new Map(labels.map((l) => [l.id, l]));
  const byName = new Map<string, LabelLike>();
  for (const l of labels) for (const n of Object.values(l.names)) if (n) byName.set(normName(n), l);

  for (const p of Array.isArray(v) ? v : []) {
    if (!isObj(p)) continue;
    const n = isObj(p.names) ? p.names : {};
    const de = asString(n.de, 60);
    const en = asString(n.en, 60);
    const ar = asString(n.ar, 60);
    const any = en ?? de ?? ar;
    if (!any) continue;
    const id = slugify(asString(p.id, 60) ?? en ?? de ?? '');
    if (!id) continue;
    const existing = byId.get(id) ?? [de, en, ar].map((x) => (x ? byName.get(normName(x)) : undefined)).find(Boolean);
    if (existing) {
      if (!existing.status || existing.status === 'active') mapped.push(existing.id);
      else if (!proposed.some((x) => x.id === existing.id)) {
        // Already proposed earlier (pending admin approval) — propose again so backend can link it.
        proposed.push({ id: existing.id, category: existing.category, names: existing.names });
      }
      continue;
    }
    if (proposed.some((x) => x.id === id)) continue;
    const category = CATEGORIES.includes(p.category as LabelCategory) ? (p.category as LabelCategory) : 'other';
    const names: Record<Lang, string> = { de: de ?? any, en: en ?? any, ar: ar ?? any };
    proposed.push({ id, category, names });
  }
  return { proposed: proposed.slice(0, LIMITS.proposedLabels), mapped };
}

function dedupeStrings(arr: unknown, max: number, len = LIMITS.shortText): string[] {
  const out: string[] = [];
  for (const w of Array.isArray(arr) ? arr : []) {
    const s = asString(w, len);
    if (s && !out.includes(s)) out.push(s);
  }
  return out.slice(0, max);
}

/** Model-computed part of ExtractionResult (source.type/url, imageUrl are set by the caller). */
export type ModelExtraction = Omit<ExtractionResult, 'source' | 'imageUrl' | 'recipes'> & {
  source: { name?: string; author?: string };
  /** Every recipe found (≥ 1; [0] equals the top-level fields). */
  recipes: ExtractedRecipe[];
};

/** Repairs one recipe of the model output. `extraLabels` = proposals mapped onto existing labels. */
function repairRecipe(r: Record<string, unknown>, labels: LabelLike[], extraLabels: string[], warnings: string[]): ExtractedRecipe & { isRecipe: boolean } {
  const textIn = isObj(r.text) ? r.text : {};
  let original = asRecipeText(textIn.original);
  const de = asRecipeText(textIn.de);
  const en = asRecipeText(textIn.en);
  const ar = asRecipeText(textIn.ar);
  if (!original) original = de ?? en ?? ar ?? emptyRecipeText();

  let originalLanguage: SourceLang = SOURCE_LANGS.includes(r.originalLanguage as SourceLang) ? (r.originalLanguage as SourceLang) : guessLanguage(original);

  const text: ExtractionResult['text'] = { original };
  // Missing translation for the original's own language → copy the original.
  text.de = de ?? (originalLanguage === 'de' ? original : undefined);
  text.en = en ?? (originalLanguage === 'en' ? original : undefined);
  if (originalLanguage !== 'ar' && ar) text.ar = ar;
  if (!text.de) delete text.de;
  if (!text.en) delete text.en;

  const hasContent = original.ingredients.length > 0 || original.steps.length > 0;
  let isRecipe = typeof r.isRecipe === 'boolean' ? r.isRecipe : hasContent;
  if (isRecipe && !hasContent) {
    isRecipe = false;
    warnings.push('No ingredients or steps could be found.');
  }
  if (isRecipe && (!text.de || !text.en)) warnings.push('Some translations are missing — they can be regenerated from the edit screen.');
  if (isRecipe && !original.title) original.title = text.de?.title || text.en?.title || '';

  const labelIds = filterLabelIds([...(Array.isArray(r.labels) ? r.labels : []), ...extraLabels], labels);

  const flags = (Array.isArray(r.flags) ? r.flags : [])
    .map(asFlag)
    .filter((f): f is UncertainFlag => !!f)
    .filter((f, i, a) => a.findIndex((g) => g.field === f.field && g.text === f.text) === i)
    .slice(0, LIMITS.flags);

  const prep = asInt(r.prepMinutes, 1, 10080);
  const cook = asInt(r.cookMinutes, 1, 10080);
  let total = asInt(r.totalMinutes, 1, 20160);
  if (total === null && prep !== null && cook !== null) total = prep + cook;
  if (originalLanguage === 'other' && isRecipe) originalLanguage = guessLanguage(original);

  return {
    originalLanguage,
    text,
    servings: asInt(r.servings, 1, 999),
    prepMinutes: prep,
    cookMinutes: cook,
    totalMinutes: total,
    labels: isRecipe ? labelIds : [],
    flags,
    isRecipe,
  };
}

/**
 * Validate + repair the raw tool input of save_recipe. Never throws.
 * Accepts the multi-recipe shape ({ recipes: [...], source, warnings, proposedLabels }) and the older
 * single-recipe shape (recipe fields at the top level).
 */
export function repairExtraction(raw: unknown, labels: LabelLike[]): ModelExtraction {
  const r = isObj(raw) ? raw : {};
  const warnings = dedupeStrings(r.warnings, LIMITS.warnings);

  // Labels: proposals mapped back onto existing labels count as labels of the first recipe.
  const { proposed, mapped } = repairProposedLabels(r.proposedLabels, labels);

  const rawList = Array.isArray(r.recipes) ? r.recipes.filter(isObj) : [];
  const many = rawList.length > 0;
  if (rawList.length > LIMITS.recipes) warnings.push(`Only the first ${LIMITS.recipes} recipes were read.`);
  const inputs = many ? rawList.slice(0, LIMITS.recipes) : [r];
  const repaired = inputs.map((x, i) => {
    // a single top-level isRecipe also applies to the only recipe in the list
    const withFlag = many && typeof x.isRecipe !== 'boolean' && typeof r.isRecipe === 'boolean' && rawList.length === 1 ? { ...x, isRecipe: r.isRecipe } : x;
    return repairRecipe(withFlag, labels, i === 0 ? mapped : [], warnings);
  });
  // Keep the real recipes; if none is one, keep the first (empty) entry so the shape stays valid.
  const real = repaired.filter((x) => x.isRecipe);
  const list = real.length ? real : repaired.slice(0, 1);
  const isRecipe = real.length > 0;
  const recipes: ExtractedRecipe[] = list.map(({ isRecipe: _ignored, ...rest }) => rest);

  const src = isObj(r.source) ? r.source : isObj(rawList[0]?.source) ? (rawList[0].source as Record<string, unknown>) : {};
  const source: ModelExtraction['source'] = {};
  const sName = asString(src.name, 200);
  const sAuthor = asString(src.author, 200);
  if (sName) source.name = sName;
  if (sAuthor) source.author = sAuthor;

  return {
    ...recipes[0],
    recipes,
    proposedLabels: isRecipe ? proposed : [],
    source,
    isRecipe,
    warnings: dedupeStrings(warnings, LIMITS.warnings),
  };
}

/** Cheap script heuristic (used when the model did not say). */
export function guessLanguage(t: RecipeText | string): SourceLang {
  const s = typeof t === 'string' ? t : [t.title, ...t.ingredients.map((i) => i.name), ...t.steps].join(' ');
  if (!s.trim()) return 'other';
  const arabic = (s.match(/[؀-ۿ]/g) ?? []).length;
  const latin = (s.match(/[A-Za-zÀ-ž]/g) ?? []).length;
  if (arabic > latin) return 'ar';
  if (/[äöüß]/i.test(s) || /\b(und|mit|der|die|das|zucker|mehl|eier?|salz)\b/i.test(s)) return 'de';
  if (/\b[a-z]*[2378953][a-z]+\b/i.test(s) && /\b(w|ma3|bi|kil|ktir|shway|ba3d|7atta|mni7)\b/i.test(s)) return 'ar-Latn';
  if (/\b(and|with|the|sugar|flour|salt|eggs?)\b/i.test(s)) return 'en';
  return 'other';
}

/** Repair a {de,en,ar} translations object; returns only the targets that came back usable. */
export function repairTranslations(raw: unknown, targets: Lang[]): Partial<Record<Lang, RecipeText>> {
  const r = isObj(raw) ? raw : {};
  const out: Partial<Record<Lang, RecipeText>> = {};
  for (const t of targets) {
    const v = asRecipeText(r[t]);
    if (v && (v.title || v.ingredients.length || v.steps.length)) out[t] = v;
  }
  return out;
}
