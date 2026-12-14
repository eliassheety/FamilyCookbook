import { describe, expect, it } from 'vitest';
import type { ExtractedRecipe } from '@shared/types';
import type { RecipeDoc } from '../data/types';
import { applyRepairedToEditable, looksUnstructured } from './repair';

describe('looksUnstructured', () => {
  it('flags a recipe whose text was dumped into description with no ingredients or steps', () => {
    expect(
      looksUnstructured({
        text: {
          original: {
            title: 'Double chocolate chips muffins',
            description: 'Soft chocolate muffins. Ingredients 3 cups self raising flour 3/4 cup sugar 2 tbsp cocoa powder 3 eggs 1 1/2 cup milk 1/2 cup oil',
            ingredients: [],
            steps: [],
          },
        },
      }),
    ).toBe(true);
  });

  it('returns false for a normal structured recipe with ingredients and steps', () => {
    expect(
      looksUnstructured({
        text: {
          original: {
            title: 'Topfenpalatschinken',
            description: 'A very long nostalgic description about Oma Hilde baking these every Sunday afternoon in Wachau with fresh apricots.',
            ingredients: [{ amount: 250, unit: 'g', name: 'Topfen' }],
            steps: ['Mix and bake.'],
          },
        },
      }),
    ).toBe(false);
  });

  it('returns false when description/notes are short', () => {
    expect(
      looksUnstructured({
        text: {
          original: { title: 'Draft idea', description: 'Needs ingredients', ingredients: [], steps: [] },
        },
      }),
    ).toBe(false);
  });
});

describe('applyRepairedToEditable', () => {
  it('applies repaired text, language, and labels while keeping source, nutrition, and manualLabels', () => {
    const base = {
      id: 'r1',
      originalLanguage: 'other',
      text: { original: { title: 'Muffins', description: 'raw dump', ingredients: [], steps: [] } },
      servings: 12,
      prepMinutes: null,
      cookMinutes: 25,
      totalMinutes: null,
      labels: [],
      removedLabels: ['vegan'],
      manualLabels: ['birthday'],
      source: { type: 'text', name: 'Aunt' },
      addedBy: 'u1',
      addedByName: 'Aunt',
      mainImage: null,
      originalImages: ['recipes/r1/original/0.jpg'],
      flags: [],
      cookedCount: 0,
      commentCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
      version: 1,
    } as RecipeDoc;

    const repaired: ExtractedRecipe = {
      originalLanguage: 'en',
      text: {
        original: { title: 'Double chocolate chips muffins', ingredients: [{ amount: 3, unit: 'cup', name: 'flour' }], steps: ['Bake at 180 °C.'] },
        de: { title: 'Schoko-Muffins', ingredients: [{ amount: 375, unit: 'g', name: 'Mehl' }], steps: ['Bei 180 °C backen.'] },
        en: { title: 'Double chocolate chips muffins', ingredients: [{ amount: 375, unit: 'g', name: 'flour' }], steps: ['Bake at 180 °C.'] },
      },
      servings: null,
      prepMinutes: 15,
      cookMinutes: null,
      totalMinutes: 40,
      labels: ['sweets', 'oven'],
      flags: [],
    };

    const editable = applyRepairedToEditable(base, repaired);
    expect(editable.originalLanguage).toBe('en');
    expect(editable.text.de?.title).toBe('Schoko-Muffins');
    expect(editable.servings).toBe(12);
    expect(editable.prepMinutes).toBe(15);
    expect(editable.cookMinutes).toBe(25);
    expect(editable.totalMinutes).toBe(40);
    expect(editable.labels).toEqual(['sweets', 'oven']);
    expect(editable.source).toEqual({ type: 'text', name: 'Aunt' });
    expect(editable.removedLabels).toEqual(['vegan']);
    expect(editable.manualLabels).toEqual(['birthday']);
  });
});
