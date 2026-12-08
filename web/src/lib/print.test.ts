import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ingredient } from '@shared/types';
import { formatPrintTitle, groupIngredients, printWithTitle } from './print';

describe('formatPrintTitle', () => {
  it('combines recipe title and app name cleanly', () => {
    expect(formatPrintTitle('Topfenpalatschinken', 'Familienkochbuch')).toBe('Topfenpalatschinken — Familienkochbuch');
  });

  it('preserves Arabic script and strips path-unsafe characters', () => {
    expect(formatPrintTitle('ورق عنب / محشي: "البيت"', 'كتاب طبخ العيلة')).toBe('ورق عنب محشي البيت — كتاب طبخ العيلة');
  });

  it('falls back to app name when subject is blank', () => {
    expect(formatPrintTitle('   ', 'Family Cookbook')).toBe('Family Cookbook');
  });

  it('avoids duplicating when subject matches app name', () => {
    expect(formatPrintTitle('Family Cookbook', 'Family Cookbook')).toBe('Family Cookbook');
  });
});

describe('groupIngredients', () => {
  it('preserves group order of first appearance and original indices', () => {
    const ings: Ingredient[] = [
      { amount: 250, unit: 'g', name: 'Mehl', group: 'Teig' },
      { amount: 2, unit: 'pc', name: 'Eier', group: 'Teig' },
      { amount: 500, unit: 'g', name: 'Topfen', group: 'Fülle' },
      { amount: 1, unit: 'pinch', name: 'Salz', group: 'Teig' },
    ];
    const groups = groupIngredients(ings);
    expect(groups.map((g) => g.name)).toEqual(['Teig', 'Fülle']);
    expect(groups[0].items.map(([, i]) => i)).toEqual([0, 1, 3]);
    expect(groups[1].items.map(([, i]) => i)).toEqual([2]);
  });

  it('handles ungrouped ingredients in a single group', () => {
    const ings: Ingredient[] = [
      { amount: 1, unit: 'cup', name: 'Rice' },
      { amount: 2, unit: 'cup', name: 'Water' },
    ];
    const groups = groupIngredients(ings);
    expect(groups).toHaveLength(1);
    expect(groups[0].name).toBeUndefined();
    expect(groups[0].items).toHaveLength(2);
  });
});

describe('printWithTitle', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('sets document.title before window.print and restores it on afterprint', () => {
    const listeners = new Map<string, () => void>();
    const fakeDoc = { title: 'Family Cookbook' };
    let titleDuringPrint = '';
    const fakeWin = {
      addEventListener: vi.fn((ev: string, fn: () => void) => listeners.set(ev, fn)),
      removeEventListener: vi.fn((ev: string) => listeners.delete(ev)),
      print: vi.fn(() => {
        titleDuringPrint = fakeDoc.title;
      }),
    };
    vi.stubGlobal('document', fakeDoc);
    vi.stubGlobal('window', fakeWin);

    printWithTitle('Kaiserschmarrn', 'Familienkochbuch');

    expect(titleDuringPrint).toBe('Kaiserschmarrn — Familienkochbuch');
    expect(fakeWin.print).toHaveBeenCalledTimes(1);
    expect(fakeDoc.title).toBe('Kaiserschmarrn — Familienkochbuch');

    listeners.get('afterprint')?.();
    expect(fakeDoc.title).toBe('Family Cookbook');
  });

  it('restores original title cleanly across back-to-back calls even without afterprint', () => {
    vi.useFakeTimers();
    const fakeDoc = { title: 'Base Title' };
    const fakeWin = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      print: vi.fn(),
    };
    vi.stubGlobal('document', fakeDoc);
    vi.stubGlobal('window', fakeWin);

    printWithTitle('Recipe A', 'App');
    expect(fakeDoc.title).toBe('Recipe A — App');

    printWithTitle('Recipe B', 'App');
    expect(fakeDoc.title).toBe('Recipe B — App');

    vi.advanceTimersByTime(60_000);
    expect(fakeDoc.title).toBe('Base Title');
  });
});
