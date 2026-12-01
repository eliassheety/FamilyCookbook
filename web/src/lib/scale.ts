import type { Ingredient, NutritionValues } from '@shared/types';
import { NUTRIENT_KEYS } from '@shared/types';
import { isMetricUnit } from '@shared/units';
import { parseAmount } from '@shared/amount';

const FRACTIONS: [number, string][] = [
  [0.25, '¼'],
  [1 / 3, '⅓'],
  [0.5, '½'],
  [2 / 3, '⅔'],
  [0.75, '¾'],
];
/** Narrow no-break space between the whole number and the fraction: "1 ½" never wraps. */
const NNBSP = ' ';

/** Scales an amount and rounds it to something a cook would actually measure. */
export function scaleAmount(amount: number | null | undefined, factor: number): number | null {
  if (amount == null || !Number.isFinite(amount)) return null;
  const v = amount * factor;
  if (factor === 1) return Math.round(v * 1000) / 1000;
  if (v >= 100) return Math.round(v / 5) * 5;
  if (v >= 10) return Math.round(v);
  if (v >= 1) {
    // nearest quarter or third, whichever is closer (1⅓ × 2 = 2⅔, not 2¾)
    const q = Math.round(v * 4) / 4;
    const t = Math.round(v * 3) / 3;
    return Math.round((Math.abs(t - v) < Math.abs(q - v) ? t : q) * 1000) / 1000;
  }
  return Math.round(v * 100) / 100;
}

/**
 * Formats an amount for a locale: weight/volume units as decimals ("1,5 kg" in German),
 * count units and free text with common fractions ("1 ½ EL", "¼ TL", "⅔ Tasse").
 */
export function formatAmount(v: number | null, unit: string | null, locale: string): string {
  if (v == null) return '';
  if (!isMetricUnit(unit)) {
    const whole = Math.floor(v);
    const frac = v - whole;
    const hit = FRACTIONS.find(([f]) => Math.abs(frac - f) < 0.02);
    if (hit) return whole > 0 ? `${new Intl.NumberFormat(locale, { useGrouping: false }).format(whole)}${NNBSP}${hit[1]}` : hit[1];
    if (frac < 0.02 || frac > 0.98) return new Intl.NumberFormat(locale, { maximumFractionDigits: 0, useGrouping: false }).format(Math.round(v));
  }
  return new Intl.NumberFormat(locale, { maximumFractionDigits: v < 10 ? 2 : v < 100 ? 1 : 0, useGrouping: false }).format(v);
}

/** Amount incl. range ("2–3"), scaled by `factor`. Empty string when there is no amount. */
export function formatIngredientAmount(ing: Pick<Ingredient, 'amount' | 'amountMax' | 'unit'>, factor: number, locale: string): string {
  const lo = formatAmount(scaleAmount(ing.amount, factor), ing.unit, locale);
  if (!lo) return '';
  const hiVal = ing.amountMax != null && ing.amount != null && ing.amountMax > ing.amount ? scaleAmount(ing.amountMax, factor) : null;
  return hiVal != null ? `${lo}–${formatAmount(hiVal, ing.unit, locale)}` : lo;
}

/**
 * The amount field of the editor: parses what was typed ("1,5", "1 1/2", "½", "2-3") into amount/amountMax.
 * '' → no amount. Returns 'invalid' when the text can't be read (the field keeps the text and shows an error).
 */
export function parseAmountInput(text: string): { amount: number | null; amountMax: number | null } | 'invalid' {
  if (!text.trim()) return { amount: null, amountMax: null };
  const p = parseAmount(text);
  if (!p) return 'invalid';
  return { amount: p.amount, amountMax: p.amountMax ?? null };
}

export function servingsFactor(base: number | null | undefined, wanted: number): number {
  if (!base || base <= 0 || !wanted || wanted <= 0) return 1;
  return wanted / base;
}

/** Totals for `servings` portions from per-serving values (null stays null). */
export function nutritionTotals(perServing: NutritionValues, servings: number): NutritionValues {
  const out = { ...perServing };
  for (const k of NUTRIENT_KEYS) {
    const v = perServing[k];
    out[k] = v == null ? null : k === 'kcal' ? Math.round(v * servings) : Math.round(v * servings * 10) / 10;
  }
  return out;
}
