import { describe, expect, it } from 'vitest';
import { DEFAULT_LABELS } from '@shared/labels.seed';
import { DEFAULT_DISH, DISHES, DISH_TONE, dishFor, dishFromTitle } from './dish';
import { DEFS, DISH_ART } from '../components/dishArt';

const d = (labels: string[], title?: string) => dishFor(labels, title).dish;

describe('painted dishes for photo-less recipes', () => {
  it('prefers the dish type', () => {
    expect(dishFor(['main-course', 'soup', 'lebanese'])).toEqual({ dish: 'soup', tone: 'saffron' });
    expect(d(['sweets', 'cookies', 'christmas'])).toBe('kipferl');
    expect(d(['dessert', 'austrian'])).toBe('cake');
    expect(d(['salad', 'vegan'])).toBe('salad');
    expect(d(['mezze'])).toBe('hummus');
    expect(d(['sauce-dip'])).toBe('hummus');
    expect(d(['starter'])).toBe('hummus');
    expect(d(['bread-baking', 'breakfast'])).toBe('breakfast');
    expect(d(['bread-baking'])).toBe('bread');
    expect(d(['drink'])).toBe('tea');
  });

  it('refines by cuisine', () => {
    expect(d(['breakfast', 'bread-baking', 'lebanese', 'oven'])).toBe('manakish');
    expect(d(['sweets', 'middle-eastern'])).toBe('baklava');
    expect(d(['main-course', 'austrian', 'meat', 'kids-favourite'])).toBe('schnitzel');
    expect(d(['main-course', 'lebanese', 'minced-meat'])).toBe('skewers');
  });

  it('then the title, then method, then diet / main ingredient', () => {
    expect(d(['sweets', 'christmas'], 'Vanillekipferl')).toBe('kipferl');
    expect(d(['main-course'], 'Linsensuppe')).toBe('soup');
    expect(d(['main-course', 'lebanese', 'meat'], 'كبة بالصينية')).toBe('skewers');
    expect(d(['main-course', 'bbq', 'fish'])).toBe('skewers');
    expect(d(['main-course', 'fish'])).toBe('fish');
    expect(d(['main-course', 'chicken', 'airfryer'])).toBe('chicken');
    expect(d(['main-course', 'lebanese', 'vegan', 'lentils', 'rice'])).toBe('rice');
    expect(d(['main-course', 'pasta'])).toBe('pasta');
  });

  it('never lets the title override an explicit type label', () => {
    expect(d(['soup'], 'Hühnersuppe mit Nudeln')).toBe('soup');
    expect(d(['salad'], 'Nudelsalat')).toBe('salad');
    expect(d(['mezze'], 'Tabbouleh')).toBe('hummus');
  });

  it('defaults to the steaming pot', () => {
    expect(dishFor([])).toEqual({ dish: 'stew', tone: 'saffron' });
    expect(d(['main-course', 'austrian', 'one-pot', 'potatoes'], 'Erdäpfelgulasch')).toBe('stew');
    expect(d(['side-dish'], 'Omas Beilage')).toBe(DEFAULT_DISH);
  });

  it('maps every seed label and covers all type labels', () => {
    for (const l of DEFAULT_LABELS) expect(DISHES).toContain(d([l.id]));
    const typeIds = DEFAULT_LABELS.filter((l) => l.category === 'type' && !['main-course', 'side-dish'].includes(l.id)).map((l) => l.id);
    for (const id of typeIds) expect(d([id])).not.toBe(DEFAULT_DISH);
  });
});

describe('title keywords', () => {
  it.each([
    ['Hummus mit Tahini', 'hummus'],
    ['حمّص بطحينة', 'hummus'],
    ['Wiener Schnitzel', 'schnitzel'],
    ['Vanillekipferl', 'kipferl'],
    ['Rote Linsensuppe', 'soup'],
    ['شوربة عدس', 'soup'],
    ['Kartoffelsalat', 'salad'],
    ['Marmorkuchen', 'cake'],
    ['Omas Gugelhupf', 'cake'],
    ['منقوشة زعتر', 'manakish'],
    ['مناقيش', 'manakish'],
    ['فتّوش', 'salad'],
    ['تبّولة', 'salad'],
    ['الكبة', 'skewers'],
    ['كبة نية', 'skewers'],
    ['Reisfleisch', 'rice'],
    ['Pfefferminz-Tee', 'tea'],
    ['Backhendl', 'schnitzel'],
  ] as const)('%s → %s', (title, dish) => expect(dishFromTitle(title)).toBe(dish));

  it('ignores look-alikes inside other words', () => {
    expect(dishFromTitle('Preiselbeeren-Kompott')).toBeNull(); // "reis"
    expect(dishFromTitle('Steak mit Butter')).toBeNull(); // "tea"
    expect(dishFromTitle('')).toBeNull();
    expect(dishFromTitle(undefined)).toBeNull();
  });
});

describe('dish art', () => {
  it('has a drawing and a tone for every dish, with per-instance ids only', () => {
    for (const dish of DISHES) {
      expect(DISH_ART[dish]).toMatch(/^</);
      expect(DISH_TONE[dish]).toBeTruthy();
      const ids = [...(DEFS + DISH_ART[dish]).matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
      for (const id of ids) expect(id.startsWith('§')).toBe(true);
      expect(DISH_ART[dish]).not.toMatch(/NaN|undefined/);
    }
  });
});
