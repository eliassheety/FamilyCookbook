// Ingredient unit codes (stored in Ingredient.unit) with de/en/ar display names and input aliases.
// Used by the web editor (combobox + normalisation), the recipe view and the AI prompts/validator.
// Free text stays allowed: anything that is not a known code/alias is stored as typed.
import type { Lang } from './types';

export interface UnitDef {
  code: string;
  /** Measured by weight/volume → shown as decimals ("1,5 kg"); count units show fractions ("1½ EL"). */
  metric?: boolean;
  names: Record<Lang, string>;
  /** Lower-case spellings people type (any language), mapped to this code. */
  aliases: string[];
}

export const UNITS: UnitDef[] = [
  { code: 'g', metric: true, names: { de: 'g', en: 'g', ar: 'غ' }, aliases: ['gr', 'gramm', 'gram', 'grams', 'غرام', 'غم'] },
  { code: 'kg', metric: true, names: { de: 'kg', en: 'kg', ar: 'كغ' }, aliases: ['kilo', 'kilogramm', 'كيلو'] },
  { code: 'ml', metric: true, names: { de: 'ml', en: 'ml', ar: 'مل' }, aliases: ['milliliter', 'millilitre'] },
  { code: 'l', metric: true, names: { de: 'l', en: 'l', ar: 'ل' }, aliases: ['liter', 'litre', 'ltr', 'ليتر', 'لتر'] },
  { code: 'tsp', names: { de: 'TL', en: 'tsp', ar: 'معلقة صغيرة' }, aliases: ['tl', 'teelöffel', 'teaspoon', 'ملعقة صغيرة', 'mal3a2et shay'] },
  { code: 'tbsp', names: { de: 'EL', en: 'tbsp', ar: 'معلقة كبيرة' }, aliases: ['el', 'esslöffel', 'eßlöffel', 'tablespoon', 'tbs', 'ملعقة كبيرة', 'mal3a2a'] },
  { code: 'cup', names: { de: 'Tasse', en: 'cup', ar: 'كاسة' }, aliases: ['tasse', 'cups', 'kase', 'kesse', 'كاسة', 'كباية', 'كوب'] },
  { code: 'pc', names: { de: 'Stk.', en: 'pc', ar: 'حبة' }, aliases: ['stk', 'stück', 'stueck', 'pcs', 'piece', 'pieces', 'حبات'] },
  { code: 'pinch', names: { de: 'Prise', en: 'pinch', ar: 'رشّة' }, aliases: ['prise', 'prisen', 'رشة'] },
  { code: 'knifetip', names: { de: 'Msp.', en: 'knife tip', ar: 'راس سكينة' }, aliases: ['msp', 'messerspitze', 'tip of a knife'] },
  { code: 'clove', names: { de: 'Zehe', en: 'clove', ar: 'سن' }, aliases: ['zehe', 'zehen', 'cloves', 'سنّ', 'سنون'] },
  { code: 'bunch', names: { de: 'Bund', en: 'bunch', ar: 'ضمّة' }, aliases: ['bund', 'bunches', 'ضمة'] },
  { code: 'can', names: { de: 'Dose', en: 'can', ar: 'علبة' }, aliases: ['dose', 'dosen', 'tin', 'cans', 'tins'] },
  { code: 'pack', names: { de: 'Pkg.', en: 'pack', ar: 'باكيت' }, aliases: ['pkg', 'packung', 'packerl', 'päckchen', 'pk', 'packet', 'package', 'sachet', 'كيس'] },
  { code: 'cube', names: { de: 'Würfel', en: 'cube', ar: 'مكعّب' }, aliases: ['würfel', 'wuerfel', 'cubes', 'مكعب'] },
  { code: 'tub', names: { de: 'Becher', en: 'tub', ar: 'كوباية' }, aliases: ['becher', 'pot', 'carton'] },
  { code: 'slice', names: { de: 'Scheibe', en: 'slice', ar: 'شريحة' }, aliases: ['scheibe', 'scheiben', 'slices', 'شرايح', 'شقفة'] },
  { code: 'handful', names: { de: 'Handvoll', en: 'handful', ar: 'كمشة' }, aliases: ['hand voll', 'handfuls', 'كمشة'] },
];

export const UNIT_CODES = UNITS.map((u) => u.code);
const BY_CODE = new Map(UNITS.map((u) => [u.code, u]));

const norm = (s: string) => s.trim().toLowerCase().replace(/\.$/, '').replace(/\s+/g, ' ');
const LOOKUP = new Map<string, string>();
for (const u of UNITS) {
  for (const k of [u.code, ...Object.values(u.names), ...u.aliases]) {
    const n = norm(k);
    if (!LOOKUP.has(n)) LOOKUP.set(n, u.code);
  }
}

export function unitDef(code: string | null | undefined): UnitDef | undefined {
  return code ? BY_CODE.get(code) : undefined;
}

/** "EL", "Esslöffel", "tbsp" → "tbsp"; unknown text is kept (trimmed); empty → null. */
export function normalizeUnit(input: string | null | undefined): string | null {
  const s = (input ?? '').trim();
  if (!s) return null;
  return LOOKUP.get(norm(s)) ?? s;
}

/** Display name of a unit in a language; free-text units are shown as stored. */
export function unitName(unit: string | null | undefined, lang: Lang): string {
  if (!unit) return '';
  return BY_CODE.get(unit)?.names[lang] ?? unit;
}

/** Weight/volume units get decimals, count units fractions. Free text → fractions. */
export function isMetricUnit(unit: string | null | undefined): boolean {
  if (!unit) return false;
  return !!BY_CODE.get(unit)?.metric || /^(cl|dl|dag|dkg)$/i.test(unit);
}
