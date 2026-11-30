import type { RecipeText } from '@shared/types';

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

/** Replaces the first occurrence of `from` in the field with `to`. */
export function replaceInField(t: RecipeText, path: string, from: string, to: string): RecipeText {
  const cur = getTextField(t, path);
  if (cur === undefined) return t;
  const next = cur.includes(from) ? cur.replace(from, to) : to;
  return setTextField(t, path, next);
}
