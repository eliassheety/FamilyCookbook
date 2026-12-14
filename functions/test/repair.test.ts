import { describe, expect, it } from 'vitest';
import type { ExtractedRecipe } from '@shared/types';
import { buildRepairText, mergeRepairedRecipe } from '../src/repair';

describe('buildRepairText', () => {
  it('assembles pasted description text when ingredients and steps are empty', () => {
    const txt = buildRepairText({
      text: {
        original: {
          title: 'Double chocolate chips muffins',
          description: '10 ingredients · 8 steps Ingredients 3 cups self raising flour 3/4 cup sugar',
          ingredients: [],
          steps: [],
        },
      },
      servings: 12,
      prepMinutes: null,
      cookMinutes: 25,
      totalMinutes: null,
    });
    expect(txt).toContain('Double chocolate chips muffins');
    expect(txt).toContain('3 cups self raising flour');
    expect(txt).toContain('Servings: 12');
    expect(txt).toContain('Cook: 25 min');
  });

  it('formats existing ingredients, groups, ranges, steps, and notes', () => {
    const txt = buildRepairText({
      text: {
        original: {
          title: 'Pancakes',
          ingredients: [
            { amount: 2, amountMax: 3, unit: 'pc', name: 'eggs', group: 'Batter', note: 'room temp' },
            { amount: 250, unit: 'g', name: 'flour' },
          ],
          steps: ['Mix well', 'Fry in pan'],
          notes: 'Serve warm',
        },
      },
      servings: null,
      prepMinutes: null,
      cookMinutes: null,
      totalMinutes: null,
    });
    expect(txt).toContain('[Batter] 2-3 pc eggs (room temp)');
    expect(txt).toContain('250 g flour');
    expect(txt).toContain('1. Mix well');
    expect(txt).toContain('Notes:\nServe warm');
  });
});

describe('mergeRepairedRecipe', () => {
  const extracted: ExtractedRecipe = {
    originalLanguage: 'en',
    text: {
      original: { title: 'Muffins', ingredients: [{ amount: 3, unit: 'cup', name: 'flour' }], steps: ['Bake'] },
      de: { title: 'Muffins', ingredients: [{ amount: 375, unit: 'g', name: 'Mehl' }], steps: ['Backen'] },
      en: { title: 'Muffins', ingredients: [{ amount: 375, unit: 'g', name: 'flour' }], steps: ['Bake'] },
    },
    servings: null,
    prepMinutes: 15,
    cookMinutes: null,
    totalMinutes: null,
    labels: ['sweets', 'oven', 'blocked'],
    flags: [],
  };

  it('preserves existing servings/times when AI returns null and respects removedLabels/manualLabels', () => {
    const merged = mergeRepairedRecipe(
      {
        servings: 12,
        prepMinutes: null,
        cookMinutes: 25,
        totalMinutes: 40,
        labels: ['kids-favourite'],
        manualLabels: ['birthday'],
        removedLabels: ['blocked'],
      },
      extracted,
      new Set(['sweets', 'oven', 'blocked', 'kids-favourite', 'birthday']),
    );
    expect(merged.servings).toBe(12);
    expect(merged.prepMinutes).toBe(15);
    expect(merged.cookMinutes).toBe(25);
    expect(merged.totalMinutes).toBe(40);
    expect(merged.labels).toEqual(['sweets', 'oven', 'birthday', 'kids-favourite']);
    expect(merged.labels).not.toContain('blocked');
  });
});
