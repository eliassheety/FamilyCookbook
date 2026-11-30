const FRACTIONS: [number, string][] = [
  [0.25, '¼'],
  [1 / 3, '⅓'],
  [0.5, '½'],
  [2 / 3, '⅔'],
  [0.75, '¾'],
];

/** Scales an amount and rounds it to something a cook would actually measure. */
export function scaleAmount(amount: number | null, factor: number): number | null {
  if (amount == null || !Number.isFinite(amount)) return null;
  const v = amount * factor;
  if (v >= 100) return Math.round(v / 5) * 5;
  if (v >= 10) return Math.round(v);
  if (v >= 1) return Math.round(v * 4) / 4;
  return Math.round(v * 100) / 100;
}

/** Formats an amount, using ¼ ½ ¾ for small non-metric quantities. */
export function formatAmount(v: number | null, unit: string | null, locale: string): string {
  if (v == null) return '';
  const metric = unit != null && /^(g|kg|ml|l|cl|dl)$/i.test(unit);
  if (!metric) {
    const whole = Math.floor(v);
    const frac = v - whole;
    const hit = FRACTIONS.find(([f]) => Math.abs(frac - f) < 0.02);
    if (hit) return whole > 0 ? `${whole}${hit[1]}` : hit[1];
  }
  return new Intl.NumberFormat(locale, { maximumFractionDigits: v < 10 ? 2 : 0 }).format(v);
}

export function servingsFactor(base: number | null | undefined, wanted: number): number {
  if (!base || base <= 0 || !wanted || wanted <= 0) return 1;
  return wanted / base;
}
