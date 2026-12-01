// Parsing of ingredient amounts as people write them — shared by the web editor and the AI validator.
// "1.5", "1,5", "1 1/2", "½", "1½", "1/4", "2-3", "2 – 3", "2 bis 3", "٢", "1,5-2" → { amount, amountMax? }.

export interface ParsedAmount {
  amount: number;
  amountMax?: number;
}

const UNICODE_FRACTIONS: Record<string, number> = {
  '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5,
  '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8,
};
const FRAC_CHARS = Object.keys(UNICODE_FRACTIONS).join('');
export const AMOUNT_MAX = 1_000_000;

/** Rounds to 3 decimals (⅓ → 0.333) – enough for cooking, avoids float noise. */
export const round3 = (n: number) => Math.round(n * 1000) / 1000;

function normalise(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٫]/g, '.')
    .replace(/[⁄∕]/g, '/') // fraction slash
    .replace(/[   ]/g, ' ')
    .trim();
}

/** One number: "1", "1.5", "1,5", "1/2", "1 1/2", "½", "1½", "1 ½". null if not a number. */
function parseOne(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  let total = 0;
  const uf = new RegExp(`([${FRAC_CHARS}])`).exec(s);
  if (uf) {
    total += UNICODE_FRACTIONS[uf[1]];
    s = (s.slice(0, uf.index) + s.slice(uf.index + 1)).trim();
    if (!s) return total;
    if (!/^\d+$/.test(s)) return null;
    return total + Number(s);
  }
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(s);
  if (mixed) return +mixed[3] ? +mixed[1] + +mixed[2] / +mixed[3] : null;
  const frac = /^(\d+)\/(\d+)$/.exec(s);
  if (frac) return +frac[2] ? +frac[1] / +frac[2] : null;
  // 1.5 / 1,5 (decimal point or German decimal comma)
  const num = /^(\d+(?:[.,]\d+)?|[.,]\d+)$/.exec(s);
  if (num) return parseFloat(num[1].replace(',', '.'));
  return null;
}

/**
 * Parses what a person typed into the amount field. Returns null for an empty or unreadable value.
 * Ranges ("2-3", "2–3", "2 bis 3", "2 to 3", "2 or 3") → amount = lower, amountMax = upper (only when upper > lower).
 */
export function parseAmount(input: string | number | null | undefined): ParsedAmount | null {
  if (typeof input === 'number') return Number.isFinite(input) && input >= 0 && input < AMOUNT_MAX ? { amount: round3(input) } : null;
  if (typeof input !== 'string') return null;
  const s = normalise(input);
  if (!s) return null;
  const parts = s.split(/\s*[-–—]\s*|\s+(?:to|bis|or|oder|-|او|أو|لـ)\s+/i).filter((p) => p !== '');
  if (parts.length === 0 || parts.length > 2) return null;
  const lo = parseOne(parts[0]);
  if (lo == null || lo < 0 || lo >= AMOUNT_MAX) return null;
  if (parts.length === 1) return { amount: round3(lo) };
  const hi = parseOne(parts[1]);
  if (hi == null || hi >= AMOUNT_MAX) return null;
  if (hi <= lo) return { amount: round3(lo) };
  return { amount: round3(lo), amountMax: round3(hi) };
}
