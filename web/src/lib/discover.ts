// Pure helpers for the home screen: what's new, what fits right now, which labels to suggest.
// Everything runs client-side over the already-loaded recipe list.
import type { Label, LabelCategory, Recipe, Ts } from '@shared/types';
import { normalizeForSearch } from './search';

type LabelLike = Pick<Label, 'category' | 'names' | 'status'> & { id: string };
type RecipeLike = Pick<Recipe, 'labels' | 'createdAt' | 'addedBy' | 'cookedCount'> & { id: string; deletedAt?: Ts | null; visibility?: Recipe['visibility']; publishedAt?: Ts | null };

const DAY = 86_400_000;
export const NEW_WINDOW_DAYS = 14;

export function tsMs(ts: Ts | null | undefined, fallback = Date.now()): number {
  if (!ts) return fallback;
  if (ts instanceof Date) return ts.getTime();
  const maybe = ts as unknown as { toMillis?: () => number };
  if (typeof maybe.toMillis === 'function') return maybe.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000 + Math.floor((ts.nanoseconds ?? 0) / 1e6);
  return fallback;
}

/** Whole calendar days between `ts` and `now` (0 = today), in local time. */
export function daysAgo(ts: Ts | null | undefined, now: Date): number {
  const d = new Date(tsMs(ts, now.getTime()));
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.max(0, Math.round((b - a) / DAY));
}

/** When the family got the recipe: publishedAt for recipes that were private ("try first") at first. */
export function sharedAt(r: Pick<Recipe, 'createdAt'> & { publishedAt?: Ts | null }): Ts {
  return r.publishedAt ?? r.createdAt;
}

export function isPrivateRecipe(r: { visibility?: Recipe['visibility'] }): boolean {
  return r.visibility === 'private';
}

export function isNew(r: Pick<Recipe, 'createdAt'> & { publishedAt?: Ts | null }, now: Date, days = NEW_WINDOW_DAYS): boolean {
  return now.getTime() - tsMs(sharedAt(r), now.getTime()) < days * DAY;
}

/** Recipes added in the last `days` days, newest first. */
export function newRecipes<T extends RecipeLike>(recipes: T[], now: Date, days = NEW_WINDOW_DAYS): T[] {
  return recipes
    .filter((r) => !r.deletedAt && !isPrivateRecipe(r) && isNew(r, now, days))
    .sort((a, b) => tsMs(sharedAt(b)) - tsMs(sharedAt(a)));
}

/** "News" for this reader: new, not opened yet, and not something they added themselves. */
export function isUnseen(r: RecipeLike, seen: ReadonlySet<string>, uid: string, now: Date): boolean {
  return r.addedBy !== uid && !isPrivateRecipe(r) && !seen.has(r.id) && isNew(r, now);
}

/** The family's most cooked dishes (cookedCount ≥ 1), most cooked first. */
export function oftenCooked<T extends RecipeLike>(recipes: T[], max = 8): T[] {
  return recipes
    .filter((r) => !r.deletedAt && !isPrivateRecipe(r) && (r.cookedCount ?? 0) > 0)
    .sort((a, b) => b.cookedCount - a.cookedCount || tsMs(b.createdAt) - tsMs(a.createdAt))
    .slice(0, max);
}

// ───────────────────────────── Season & occasion ─────────────────────────────

/** Gregorian Easter Sunday (anonymous Gregorian algorithm). */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

/** Hijri month/day via the Umm al-Qura calendar built into Intl (null if the runtime lacks it). */
export function hijriDate(date: Date): { month: number; day: number } | null {
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { month: 'numeric', day: 'numeric' }).formatToParts(date);
    const month = Number(parts.find((p) => p.type === 'month')?.value);
    const day = Number(parts.find((p) => p.type === 'day')?.value);
    return month && day ? { month, day } : null;
  } catch {
    return null;
  }
}

/**
 * Seed-label ids that fit the date, most specific first:
 * Ramadan (from a week before), Eid al-Fitr / al-Adha, Advent & Christmas, Easter, summer, winter.
 */
export function seasonalLabelIds(date: Date): string[] {
  const out: string[] = [];
  const h = hijriDate(date);
  if (h) {
    if (h.month === 9 || (h.month === 8 && h.day >= 23)) out.push('ramadan');
    if ((h.month === 10 && h.day <= 3) || (h.month === 9 && h.day >= 27) || (h.month === 12 && h.day >= 8 && h.day <= 13)) out.push('eid');
  }
  const m = date.getMonth() + 1;
  const d = date.getDate();
  if ((m === 11 && d >= 15) || (m === 12 && d <= 26)) out.push('christmas');
  const easter = easterSunday(date.getFullYear()).getTime();
  const t = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  if (t >= easter - 21 * DAY && t <= easter + 7 * DAY) out.push('easter');
  if (m >= 6 && m <= 8) out.push('summer', 'grill', 'bbq', 'salad');
  if (m === 12 || m <= 2) out.push('winter', 'soup');
  if (m === 11 || m === 3) out.push('soup');
  return [...new Set(out)];
}

/** Labels that fit the time of day / day of week. */
export function timeOfDayLabelIds(date: Date): string[] {
  const h = date.getHours();
  const weekend = date.getDay() === 0 || date.getDay() === 6;
  if (h >= 5 && h < 10) return ['breakfast'];
  if (h >= 10 && h < 12) return weekend ? ['breakfast', 'cake'] : ['quick'];
  if (h >= 14 && h < 17) return weekend ? ['cake', 'sweets'] : ['snack', 'sweets'];
  if (h >= 17 && h < 21) return weekend ? ['elaborate', 'main-course'] : ['weekday', 'quick'];
  if (h >= 21 || h < 5) return ['make-ahead', 'snack'];
  return ['quick', 'main-course'];
}

// ───────────────────────────── Facets ─────────────────────────────

/** For each label: how many of `recipes` carry it (= results if it were added to an AND filter over these recipes). */
export function facetCounts(recipes: Pick<Recipe, 'labels'>[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of recipes) for (const l of new Set(r.labels)) m.set(l, (m.get(l) ?? 0) + 1);
  return m;
}

export interface LabelSuggestion {
  id: string;
  count: number;
  reason: 'season' | 'time' | 'popular' | 'related';
}

function usable(labelById: Map<string, LabelLike>, id: string): boolean {
  const l = labelById.get(id);
  return !!l && l.status === 'active';
}

/**
 * Short row of quick filters for the current context.
 * Context labels (season/occasion, then time of day) come first, then the cookbook's most-used labels.
 * Only labels that would leave ≥1 result and actually narrow the list are suggested.
 */
export function suggestQuickFilters(opts: {
  results: Pick<Recipe, 'labels'>[];
  labelById: Map<string, LabelLike>;
  now: Date;
  active?: string[];
  max?: number;
}): LabelSuggestion[] {
  const { results, labelById, now, active = [], max = 6 } = opts;
  const counts = facetCounts(results);
  const total = results.length;
  const taken = new Set(active);
  const out: LabelSuggestion[] = [];
  const add = (id: string, reason: LabelSuggestion['reason']) => {
    const count = counts.get(id) ?? 0;
    if (taken.has(id) || !usable(labelById, id) || count === 0 || count === total) return;
    taken.add(id);
    out.push({ id, count, reason });
  };
  // At most two context picks each so the popular labels still get room.
  seasonalLabelIds(now)
    .filter((id) => (counts.get(id) ?? 0) > 0)
    .slice(0, 2)
    .forEach((id) => add(id, 'season'));
  timeOfDayLabelIds(now)
    .filter((id) => (counts.get(id) ?? 0) > 0)
    .slice(0, 1)
    .forEach((id) => add(id, 'time'));
  const popular = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  for (const [id] of popular) {
    if (out.length >= max) break;
    add(id, 'popular');
  }
  return out.slice(0, max);
}

/**
 * With filters active: labels that co-occur in the current results, with live counts.
 * Labels that would give 0 results, or that every result already has, are left out.
 */
export function relatedLabels(results: Pick<Recipe, 'labels'>[], labelById: Map<string, LabelLike>, active: string[], max = 8): LabelSuggestion[] {
  const counts = facetCounts(results);
  const total = results.length;
  return [...counts.entries()]
    .filter(([id, c]) => !active.includes(id) && usable(labelById, id) && c > 0 && c < total)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([id, count]) => ({ id, count, reason: 'related' as const }));
}

/**
 * Labels whose name (in any of the three languages) or id matches what's typed.
 * Word-start matches rank above substring matches; then by how many recipes carry the label.
 */
export function matchLabels(query: string, labels: LabelLike[], counts: Map<string, number>, exclude: string[] = [], max = 5): LabelSuggestion[] {
  const q = normalizeForSearch(query);
  if (q.length < 2) return [];
  const scored: { id: string; score: number; count: number }[] = [];
  for (const l of labels) {
    if (l.status !== 'active' || exclude.includes(l.id)) continue;
    const count = counts.get(l.id) ?? 0;
    if (!count) continue;
    let best = 0;
    for (const raw of [l.names.de, l.names.en, l.names.ar, l.id.replace(/-/g, ' ')]) {
      const n = normalizeForSearch(raw ?? '');
      if (!n) continue;
      if (n === q) best = Math.max(best, 3);
      else if (n.startsWith(q) || n.split(' ').some((w) => w.startsWith(q))) best = Math.max(best, 2);
      else if (q.length >= 3 && n.includes(q)) best = Math.max(best, 1);
    }
    if (best) scored.push({ id: l.id, score: best, count });
  }
  return scored
    .sort((a, b) => b.score - a.score || b.count - a.count || a.id.localeCompare(b.id))
    .slice(0, max)
    .map(({ id, count }) => ({ id, count, reason: 'related' as const }));
}

// ───────────────────────────── Cards ─────────────────────────────

const KEY_CATEGORY_ORDER: LabelCategory[] = ['cuisine', 'diet', 'effort', 'type', 'occasion', 'method', 'ingredient', 'other'];
/** Diet labels worth showing on a card (meat/chicken are obvious from the title). */
const KEY_DIET = new Set(['vegetarian', 'vegan', 'gluten-free', 'lactose-free']);
const KEY_EFFORT = new Set(['quick', 'make-ahead']);

/** The 1–2 labels that tell most about a dish at a glance: cuisine, then a diet or effort hint, then the dish type. */
export function keyLabels(ids: string[], labelById: Map<string, Pick<LabelLike, 'category' | 'status'>>, max = 2): string[] {
  const rank = (id: string) => {
    const l = labelById.get(id);
    if (!l || l.status !== 'active') return 99;
    if (l.category === 'diet' && !KEY_DIET.has(id)) return 50;
    if (l.category === 'effort' && !KEY_EFFORT.has(id)) return 50;
    return KEY_CATEGORY_ORDER.indexOf(l.category);
  };
  const ordered = ids.filter((id) => rank(id) < 99).sort((a, b) => rank(a) - rank(b));
  // vegan implies vegetarian – don't spend both slots on it
  const out: string[] = [];
  for (const id of ordered) {
    if (out.length >= max) break;
    if (id === 'vegetarian' && ids.includes('vegan')) continue;
    if (out.some((o) => labelById.get(o)?.category === labelById.get(id)?.category)) continue;
    out.push(id);
  }
  return out;
}

export function totalMinutes(r: Pick<Recipe, 'totalMinutes' | 'prepMinutes' | 'cookMinutes'>): number | null {
  return r.totalMinutes ?? ((r.prepMinutes ?? 0) + (r.cookMinutes ?? 0) || null);
}
