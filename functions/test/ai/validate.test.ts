import { describe, expect, it } from 'vitest';
import { asAmount, filterLabelIds, repairExtraction, repairProposedLabels } from '../../src/ai/validate';
import type { LabelLike } from '../../src/ai/types';

const labels: LabelLike[] = [
  { id: 'sweets', category: 'type', names: { de: 'Süßes', en: 'Sweets', ar: 'حلويات' } },
  { id: 'austrian', category: 'cuisine', names: { de: 'Österreichisch', en: 'Austrian', ar: 'مطبخ نمساوي' } },
  { id: 'vegetarian', category: 'diet', names: { de: 'Vegetarisch', en: 'Vegetarian', ar: 'نباتي' }, status: 'active' },
  { id: 'street-food', category: 'type', names: { de: 'Streetfood', en: 'Street food', ar: 'أكل شارع' }, status: 'proposed' },
];

describe('asAmount', () => {
  it('parses fractions, ranges, decimals and Arabic-Indic digits', () => {
    expect(asAmount(2)).toBe(2);
    expect(asAmount('1,5')).toBe(1.5);
    expect(asAmount('1/2')).toBe(0.5);
    expect(asAmount('1 1/2')).toBe(1.5);
    expect(asAmount('½')).toBe(0.5);
    expect(asAmount('1½')).toBe(1.5);
    expect(asAmount('2-3')).toBe(2);
    expect(asAmount('٣')).toBe(3);
    expect(asAmount('some')).toBeNull();
    expect(asAmount(-1)).toBeNull();
    expect(asAmount(null)).toBeNull();
  });
});

describe('label filtering', () => {
  it('keeps only active ids, dedupes', () => {
    expect(filterLabelIds(['sweets', 'sweets', 'unknown', 'street-food', 'vegetarian', 42], labels)).toEqual(['sweets', 'vegetarian']);
    expect(filterLabelIds('sweets', labels)).toEqual([]);
  });
  it('maps synonym proposals onto existing labels and slugifies new ones', () => {
    const r = repairProposedLabels(
      [
        { id: 'Süßspeisen', category: 'type', names: { de: 'Süßes', en: 'Sweet stuff', ar: '' } }, // name collides → sweets
        { id: 'street food', category: 'type', names: { de: 'Streetfood', en: 'Street food', ar: 'أكل شارع' } }, // already proposed
        { id: 'Fermented Foods', category: 'bogus', names: { en: 'Fermented' } },
        { id: 'x', category: 'type', names: {} }, // no names → dropped
      ],
      labels,
    );
    expect(r.mapped).toEqual(['sweets']);
    expect(r.proposed.map((p) => p.id)).toEqual(['street-food', 'fermented-foods']);
    expect(r.proposed[1]).toEqual({ id: 'fermented-foods', category: 'other', names: { de: 'Fermented', en: 'Fermented', ar: 'Fermented' } });
  });
});

describe('repairExtraction', () => {
  it('repairs a messy model output', () => {
    const out = repairExtraction(
      {
        isRecipe: true,
        originalLanguage: 'ar-Latn',
        text: {
          original: {
            title: '  Mjadra ',
            ingredients: [{ amount: '1 1/2', unit: 'kase', name: '3adas' }, 'mel7', { amount: 1, name: '' }],
            steps: ['1. Ghali el 3adas', { text: 'Zid el ruz' }, ''],
          },
          de: { title: 'Mjadra', ingredients: [{ amount: 285, unit: 'g', name: 'Linsen', originalText: '1 1/2 kase' }], steps: ['Linsen kochen'] },
          en: 'not an object',
          ar: { title: 'مجدرة', ingredients: [], steps: [] },
        },
        servings: '4',
        prepMinutes: 10,
        cookMinutes: 40.4,
        totalMinutes: null,
        labels: ['vegetarian', 'vegetarian', 'lebanese-not-in-list'],
        proposedLabels: [{ id: 'sweets', category: 'type', names: { de: 'x', en: 'y', ar: 'z' } }],
        flags: [
          { field: 'ingredients[0].name', text: '3adas', reason: 'ok', alternatives: ['3adas', 'lentils'] },
          { field: 'ingredients[0].name', text: '3adas', reason: 'dup' },
          { field: '', text: 'x' },
        ],
        source: { name: 'Teta', author: 42 },
        warnings: ['1 kase assumed = 240 ml', '1 kase assumed = 240 ml'],
      },
      labels,
    );
    expect(out.text.original.title).toBe('Mjadra');
    expect(out.text.original.ingredients).toEqual([
      { amount: 1.5, unit: 'cup', name: '3adas' },
      { amount: null, unit: null, name: 'mel7' },
    ]);
    expect(out.text.original.steps).toEqual(['Ghali el 3adas', 'Zid el ruz']);
    expect(out.text.de?.ingredients[0].originalText).toBe('1 1/2 kase');
    expect(out.text.en).toBeUndefined();
    expect(out.text.ar?.title).toBe('مجدرة');
    expect(out.servings).toBe(4);
    expect(out.cookMinutes).toBe(40);
    expect(out.totalMinutes).toBe(50);
    expect(out.labels).toEqual(['vegetarian', 'sweets']);
    expect(out.proposedLabels).toEqual([]);
    expect(out.flags).toEqual([{ field: 'ingredients[0].name', text: '3adas', reason: 'ok', alternatives: ['lentils'] }]);
    expect(out.source).toEqual({ name: 'Teta', author: '42' });
    expect(out.warnings[0]).toBe('1 kase assumed = 240 ml');
    expect(out.warnings.some((w) => /translations are missing/.test(w))).toBe(true);
  });

  it('survives garbage and marks it as not a recipe', () => {
    for (const raw of [undefined, null, 'x', 42, [], { text: null }]) {
      const out = repairExtraction(raw, labels);
      expect(out.isRecipe).toBe(false);
      expect(out.text.original).toEqual({ title: '', ingredients: [], steps: [] });
      expect(out.labels).toEqual([]);
    }
  });

  it('copies the original into its own language and drops ar for Arabic originals', () => {
    const t = { title: 'Kuchen', ingredients: [{ amount: 1, unit: 'pc', name: 'Ei' }], steps: ['Backen'] };
    const out = repairExtraction({ isRecipe: true, originalLanguage: 'de', text: { original: t, en: t, ar: t }, labels: [], flags: [] }, labels);
    expect(out.text.de).toEqual(t);
    const ar = repairExtraction({ isRecipe: true, originalLanguage: 'ar', text: { original: t, de: t, en: t, ar: t }, labels: [], flags: [] }, labels);
    expect(ar.text.ar).toBeUndefined();
  });

  it('relocates mis-indexed flags onto the ingredient/step that actually contains the flagged text', () => {
    const out = repairExtraction(
      {
        isRecipe: true,
        originalLanguage: 'de',
        text: {
          original: {
            title: 'Nusskuchen',
            ingredients: [
              { amount: 10, unit: 'dkg', name: 'Nüsse' },
              { amount: 10, unit: 'dkg', name: 'Zucker' },
              { amount: 1, unit: 'pc', name: 'Dotter' },
              { amount: 0.5, unit: 'tsp', name: 'Zimt' },
            ],
            steps: ['Dotter mit Zucker schaumig rühren.', 'Nüsse und Zimt unterheben.'],
          },
        },
        labels: [],
        flags: [
          // Off-by-2 on ingredient name: pointed at Dotter [2], actually Nüsse [0]
          { field: 'ingredients[2].name', text: 'Nüsse', reason: 'unclear kind', alternatives: ['geriebene Nüsse'] },
          // Off-by-1 on ingredient amount (fraction form vs decimal 0.5)
          { field: 'ingredients[2].amount', text: '1/2', reason: 'could be 1/2 or 1/4', alternatives: ['1/4'] },
          // Off-by-1 on step
          { field: 'steps[0]', text: 'unterheben', reason: 'handwriting unclear', alternatives: ['einrühren'] },
        ],
      },
      labels,
    );
    expect(out.flags.map((f) => [f.field, f.text])).toEqual([
      ['ingredients[0].name', 'Nüsse'],
      ['ingredients[3].amount', '1/2'],
      ['steps[1]', 'unterheben'],
    ]);
  });
});
