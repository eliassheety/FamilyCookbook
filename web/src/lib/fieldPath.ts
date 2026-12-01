import type { RecipeText } from '@shared/types';
import { parseAmount } from '@shared/amount';
import { normalizeUnit } from '@shared/units';

/** Parses 'title' | 'steps[2]' | 'ingredients[3].name' into segments. */
export function parsePath(path: string): (string | number)[] {
  const out: (string | number)[] = [];
  for (const part of path.split('.')) {
    const m = part.match(/^([A-Za-z]+)((?:\[\d+\])*)$/);
    if (!m) return [];
    out.push(m[1]);
    for (const idx of m[2].matchAll(/\[(\d+)\]/g)) out.push(Number(idx[1]));
  }
  return out;
}

export function getTextField(t: RecipeText, path: string): string | undefined {
  let cur: unknown = t;
  for (const seg of parsePath(path)) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string | number, unknown>)[seg];
  }
  return typeof cur === 'string' ? cur : undefined;
}

/** Immutable set of a string field inside a RecipeText. Unknown paths return the input unchanged. */
export function setTextField(t: RecipeText, path: string, value: string): RecipeText {
  const segs = parsePath(path);
  if (!segs.length || getTextField(t, path) === undefined) return t;
  const rec = (obj: unknown, i: number): unknown => {
    if (i === segs.length) return value;
    const seg = segs[i];
    if (Array.isArray(obj)) {
      const copy = obj.slice();
      copy[seg as number] = rec(obj[seg as number], i + 1);
      return copy;
    }
    const o = obj as Record<string, unknown>;
    return { ...o, [seg]: rec(o[seg as string], i + 1) };
  };
  return rec(t, 0) as RecipeText;
}

const ING_AMOUNT_RE = /^ingredients\[(\d+)\]\.(amount|amountMax)$/;
const ING_UNIT_RE = /^ingredients\[(\d+)\]\.unit$/;

/** Replaces the first occurrence of `from` in the field with `to` (also handles ingredient amount & unit). */
export function replaceInField(t: RecipeText, path: string, from: string, to: string): RecipeText {
  const am = ING_AMOUNT_RE.exec(path);
  if (am) {
    const idx = Number(am[1]);
    const ing = t.ingredients[idx];
    const parsed = parseAmount(to);
    if (!ing || !parsed) return t;
    const nextIng =
      am[2] === 'amountMax'
        ? { ...ing, amountMax: parsed.amount }
        : { ...ing, amount: parsed.amount, ...(parsed.amountMax != null ? { amountMax: parsed.amountMax } : { amountMax: null }) };
    return { ...t, ingredients: t.ingredients.map((x, k) => (k === idx ? nextIng : x)) };
  }
  const um = ING_UNIT_RE.exec(path);
  if (um) {
    const idx = Number(um[1]);
    const ing = t.ingredients[idx];
    if (!ing) return t;
    const unit = normalizeUnit(to);
    return { ...t, ingredients: t.ingredients.map((x, k) => (k === idx ? { ...x, unit } : x)) };
  }
  const cur = getTextField(t, path);
  if (cur === undefined) return t;
  const next = cur.includes(from) ? cur.replace(from, to) : to;
  return setTextField(t, path, next);
}
