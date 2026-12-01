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

const UNICODE_MIXED_RE = new RegExp(`^(?:(\\d+)\\s*)?([${FRAC_CHARS}])$`);
// Range separator: dash/en-dash/em-dash (preserving leading hyphenated mixed fractions like "1-1/2 - 2"),
// or range words in EN/DE/AR (incl. "٢ ل ٣", "٢ لـ٣", "٢ لـ ٣", "٢ إلى ٣", "٢ الى ٣").
const RANGE_RE = /^(?:(\d+-\d+\/\d+)|(.+?))(?:\s*[-–—]\s*|\s+(?:to|bis|or|oder|أو|او|إلى|الى|ل|لـ)\s+|\s+لـ(?=\d))(.+)$/i;

/** One number: "1", "1.5", "1,5", "1/2", "1 1/2", "1-1/2", "½", "1½", "1 ½". null if not a number. */
function parseOne(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const uf = UNICODE_MIXED_RE.exec(s);
  if (uf) {
    const frac = UNICODE_FRACTIONS[uf[2]];
    return uf[1] ? Number(uf[1]) + frac : frac;
  }
  const mixed = /^(\d+)(?:\s+|-)(\d+)\/(\d+)$/.exec(s);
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
 * Ranges ("2-3", "2–3", "2 bis 3", "2 to 3", "2 or 3", "٢ ل ٣", "٢ إلى ٣") → amount = lower, amountMax = upper (only when upper > lower).
 */
export function parseAmount(input: string | number | null | undefined): ParsedAmount | null {
  if (typeof input === 'number') return Number.isFinite(input) && input >= 0 && input < AMOUNT_MAX ? { amount: round3(input) } : null;
  if (typeof input !== 'string') return null;
  const s = normalise(input);
  if (!s) return null;
  // Single value first (handles "1-1/2" as 1.5 instead of splitting on the hyphen).
  const single = parseOne(s);
  if (single != null) return single >= 0 && single < AMOUNT_MAX ? { amount: round3(single) } : null;
  const m = RANGE_RE.exec(s);
  if (!m) return null;
  const lo = parseOne(m[1] ?? m[2]);
  if (lo == null || lo < 0 || lo >= AMOUNT_MAX) return null;
  const hi = parseOne(m[3]);
  if (hi == null || hi < 0 || hi >= AMOUNT_MAX) return null;
  if (hi <= lo) return { amount: round3(lo) };
  return { amount: round3(lo), amountMax: round3(hi) };
}
