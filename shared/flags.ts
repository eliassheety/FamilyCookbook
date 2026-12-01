// Flag path repair and index remapping — shared by the AI validator and the web editor.
// Models occasionally miscount 0-based array indices (especially on multi-recipe pages),
// and users reorder/delete ingredient or step rows while editing. Keeping flag paths aligned
// with the actual text prevents highlighting the wrong row or overwriting the wrong field.
import type { Ingredient, RecipeText, UncertainFlag } from './types';
import { parseAmount } from './amount';
import { normalizeUnit } from './units';

type IngSub = 'name' | 'amount' | 'amountMax' | 'unit' | 'note' | 'originalText' | 'group';
const ING_SUBS: IngSub[] = ['name', 'amount', 'amountMax', 'unit', 'note', 'originalText', 'group'];
const TOP_FIELDS = ['title', 'description', 'notes'] as const;

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

function textContains(haystack: string | undefined | null, needle: string): boolean {
  if (!haystack) return false;
  const h = norm(haystack);
  const n = norm(needle);
  return !!n && h.includes(n);
}

function amountMatches(ing: Ingredient, target: string): boolean {
  if (ing.amount == null) return false;
  const parsed = parseAmount(target);
  if (parsed) {
    if (parsed.amountMax != null && ing.amountMax != null) {
      return parsed.amount === ing.amount && parsed.amountMax === ing.amountMax;
    }
    if (parsed.amount === ing.amount || (ing.amountMax != null && parsed.amount === ing.amountMax)) return true;
  }
  const n = norm(target);
  if (norm(String(ing.amount)) === n) return true;
  if (ing.amountMax != null && norm(String(ing.amountMax)) === n) return true;
  return false;
}

function unitMatches(ing: Ingredient, target: string): boolean {
  if (!ing.unit) return false;
  if (textContains(ing.unit, target)) return true;
  const code = normalizeUnit(target);
  return !!code && code.toLowerCase() === ing.unit.toLowerCase();
}

function ingSubMatches(ing: Ingredient, sub: IngSub, target: string): boolean {
  if (sub === 'amount' || sub === 'amountMax') return amountMatches(ing, target);
  if (sub === 'unit') return unitMatches(ing, target);
  return textContains(ing[sub], target);
}

function ingCombinedMatches(ing: Ingredient, target: string): boolean {
  const parts = [
    ing.amount != null ? String(ing.amount) : '',
    ing.amountMax != null ? String(ing.amountMax) : '',
    ing.unit ?? '',
    ing.name,
    ing.note ?? '',
    ing.originalText ?? '',
  ].filter(Boolean);
  return textContains(parts.join(' '), target);
}

/** Returns the best matching subfield of `ing` for `target`, preferring `preferred`. */
function matchIngredient(ing: Ingredient, target: string, preferred?: IngSub): IngSub | '' | null {
  if (preferred && ingSubMatches(ing, preferred, target)) return preferred;
  for (const sub of ING_SUBS) {
    if (sub !== preferred && ingSubMatches(ing, sub, target)) return sub;
  }
  if (ingCombinedMatches(ing, target)) return preferred ?? '';
  return null;
}

function closestIndex(indices: number[], targetIdx: number): number {
  let best = indices[0];
  let bestDist = Math.abs(best - targetIdx);
  for (let i = 1; i < indices.length; i++) {
    const d = Math.abs(indices[i] - targetIdx);
    if (d < bestDist) {
      best = indices[i];
      bestDist = d;
    }
  }
  return best;
}

function findInIngredients(ingredients: Ingredient[], target: string, preferred?: IngSub, hintIdx = 0): string | null {
  // First pass: prefer matches in the exact same subfield (e.g. .name → .name).
  if (preferred) {
    const exact: number[] = [];
    ingredients.forEach((ing, k) => {
      if (ingSubMatches(ing, preferred, target)) exact.push(k);
    });
    if (exact.length) return `ingredients[${closestIndex(exact, hintIdx)}].${preferred}`;
  }
  // Second pass: any subfield (or combined ingredient text).
  const any: { idx: number; sub: IngSub | '' }[] = [];
  ingredients.forEach((ing, k) => {
    const sub = matchIngredient(ing, target, preferred);
    if (sub !== null) any.push({ idx: k, sub });
  });
  if (!any.length) return null;
  const bestIdx = closestIndex(
    any.map((x) => x.idx),
    hintIdx,
  );
  const chosen = any.find((x) => x.idx === bestIdx)!;
  return chosen.sub ? `ingredients[${chosen.idx}].${chosen.sub}` : `ingredients[${chosen.idx}]`;
}

function findInSteps(steps: string[], target: string, hintIdx = 0): string | null {
  const matches: number[] = [];
  steps.forEach((s, k) => {
    if (textContains(s, target)) matches.push(k);
  });
  return matches.length ? `steps[${closestIndex(matches, hintIdx)}]` : null;
}

function findInTopFields(original: RecipeText, target: string): string | null {
  for (const k of TOP_FIELDS) {
    if (textContains(original[k], target)) return k;
  }
  return null;
}

const ING_PATH_RE = /^ingredients\[(\d+)\](?:\.([A-Za-z]+))?$/;
const STEP_PATH_RE = /^steps\[(\d+)\]$/;

function repairOneField(flag: UncertainFlag, original: RecipeText): string {
  const { field, text } = flag;

  const im = ING_PATH_RE.exec(field);
  if (im) {
    const idx = Number(im[1]);
    const rawSub = im[2];
    const preferred: IngSub | undefined = rawSub && (ING_SUBS as string[]).includes(rawSub) ? (rawSub as IngSub) : undefined;
    const atIdx = original.ingredients[idx];
    if (atIdx) {
      if (preferred && ingSubMatches(atIdx, preferred, text)) return field;
      if (!rawSub && matchIngredient(atIdx, text) !== null) return field;
      const otherSub = matchIngredient(atIdx, text, preferred);
      if (otherSub !== null) return otherSub ? `ingredients[${idx}].${otherSub}` : `ingredients[${idx}]`;
    }
    return (
      findInIngredients(original.ingredients, text, preferred, idx) ??
      findInSteps(original.steps, text) ??
      findInTopFields(original, text) ??
      field
    );
  }

  const sm = STEP_PATH_RE.exec(field);
  if (sm) {
    const idx = Number(sm[1]);
    if (textContains(original.steps[idx], text)) return field;
    return findInSteps(original.steps, text, idx) ?? findInIngredients(original.ingredients, text) ?? findInTopFields(original, text) ?? field;
  }

  if ((TOP_FIELDS as readonly string[]).includes(field)) {
    if (textContains(original[field as (typeof TOP_FIELDS)[number]], text)) return field;
    return findInTopFields(original, text) ?? findInIngredients(original.ingredients, text) ?? findInSteps(original.steps, text) ?? field;
  }

  // Unknown or malformed field path: try locating the uncertain text anywhere in the recipe.
  return findInIngredients(original.ingredients, text) ?? findInSteps(original.steps, text) ?? findInTopFields(original, text) ?? field;
}

/**
 * Verifies each flag's field path against `original` and relocates off-by-N / mismatched paths
 * to the field that actually contains `flag.text` (preferring the nearest index).
 */
export function repairFlags(flags: UncertainFlag[], original: RecipeText): UncertainFlag[] {
  const repaired = flags.map((f) => {
    const nextField = repairOneField(f, original);
    return nextField === f.field ? f : { ...f, field: nextField };
  });
  return repaired.filter((f, i, a) => a.findIndex((g) => g.field === f.field && g.text === f.text) === i);
}

/** Keeps flag indices aligned when swapping rows `from` and `to` in `ingredients` or `steps`. */
export function remapFlagsOnMove(flags: UncertainFlag[], list: 'ingredients' | 'steps', from: number, to: number): UncertainFlag[] {
  if (!flags.length || from === to) return flags;
  const re = new RegExp(`^${list}\\[(\\d+)\\](.*)$`);
  return flags.map((f) => {
    const m = re.exec(f.field);
    if (!m) return f;
    const idx = Number(m[1]);
    if (idx === from) return { ...f, field: `${list}[${to}]${m[2]}` };
    if (idx === to) return { ...f, field: `${list}[${from}]${m[2]}` };
    return f;
  });
}

/** Drops flags for a deleted row and shifts subsequent row indices down by 1. */
export function remapFlagsOnRemove(flags: UncertainFlag[], list: 'ingredients' | 'steps', removedIdx: number): UncertainFlag[] {
  if (!flags.length) return flags;
  const re = new RegExp(`^${list}\\[(\\d+)\\](.*)$`);
  const out: UncertainFlag[] = [];
  for (const f of flags) {
    const m = re.exec(f.field);
    if (!m) {
      out.push(f);
      continue;
    }
    const idx = Number(m[1]);
    if (idx === removedIdx) continue;
    out.push(idx > removedIdx ? { ...f, field: `${list}[${idx - 1}]${m[2]}` } : f);
  }
  return out;
}
