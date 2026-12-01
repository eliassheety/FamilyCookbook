import { describe, expect, it } from 'vitest';
import { estimateNutritionFor, ingredientLines, repairNutrition } from '../../src/ai/nutrition';
import { fakeClient, toolResponse } from './fakeClient';

const text = {
  title: 'Pizzateig',
  ingredients: [
    { amount: 500, unit: 'g', name: 'Mehl' },
    { amount: 1, unit: 'cube', name: 'Germ' },
    { amount: null, unit: null, name: 'Salz' },
    { amount: 2, amountMax: 3, unit: 'tbsp', name: 'Olivenöl' },
  ],
  steps: [],
};

describe('nutrition estimate', () => {
  it('lists ingredients with index, ranges and English unit names', () => {
    expect(ingredientLines(text)).toBe('0. 500 g Mehl\n1. 1 cube Germ\n2. Salz\n3. 2-3 tbsp Olivenöl');
  });
  it('sums in code, divides by servings, rounds, flags unquantified and lowers confidence', () => {
    const r = repairNutrition(
      {
        items: [
          { index: 0, grams: 500, kcal: 1700, protein: 50, carbs: 360, sugar: 2, fat: 5, saturatedFat: 1, fiber: 15, salt: 0.01 },
          { index: 1, grams: 42, kcal: 44, protein: 5, carbs: 5, fat: 0.6, unquantified: false },
          { index: 2, grams: 4, kcal: 0, protein: 0, carbs: 0, fat: 0, salt: 4, unquantified: true, note: 'to taste' },
          { index: 3, grams: 34, kcal: '300', protein: 0, carbs: 0, fat: 34, saturatedFat: 5 },
          { index: 3, kcal: 999 }, // duplicate index ignored
          { index: 9, kcal: 999 }, // out of range ignored
        ],
        confidence: 'high',
        total: { kcal: 1 }, // model totals are ignored
      },
      text,
      4,
    );
    expect(r.total.kcal).toBe(2044);
    expect(r.perServing.kcal).toBe(511);
    expect(r.perServing.fat).toBe(9.9);
    expect(r.perServing.salt).toBe(1);
    expect(r.perServing.fiber).toBe(3.8);
    expect(r.items[2]).toMatchObject({ unquantified: true, note: 'to taste' });
    expect(r.items).toHaveLength(4);
    expect(r.confidence).toBe('high'); // 1 of 4 unquantified
    const low = repairNutrition({ items: [{ index: 0, kcal: 1 }], confidence: 'high' }, text, 2);
    expect(low.confidence).toBe('low');
    expect(low.items[1]).toMatchObject({ unquantified: true, kcal: null, note: 'not estimated' });
    expect(low.perServing.protein).toBeNull();
  });
  it('calls the model once with the ingredient list', async () => {
    const client = fakeClient([toolResponse('save_nutrition', { items: [{ index: 0, grams: 500, kcal: 1700, protein: 50, carbs: 360, fat: 5, unquantified: false }], confidence: 'medium' })]);
    const r = await estimateNutritionFor(text, 2, { client, model: 'm' });
    expect(client.calls).toHaveLength(1);
    expect(JSON.stringify(client.calls[0])).toContain('Servings: 2');
    expect(r.perServing.kcal).toBe(850);
    expect(r.servings).toBe(2);
  });
  it('rejects an empty ingredient list and treats missing servings as 1', async () => {
    await expect(estimateNutritionFor({ title: 'x', ingredients: [], steps: [] }, 2, { client: fakeClient([]) })).rejects.toThrow();
    const client = fakeClient([toolResponse('save_nutrition', { items: [{ index: 0, kcal: 100, protein: 1, carbs: 1, fat: 1 }] })]);
    expect((await estimateNutritionFor(text, null, { client })).servings).toBe(1);
  });
});
