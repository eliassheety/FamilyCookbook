import { describe, expect, it } from 'vitest';
import { formatAmount, formatIngredientAmount, nutritionTotals, parseAmountInput, scaleAmount } from './scale';
import { normalizeUnit, unitName } from '@shared/units';
import { aiErrorKind } from './aiErrors';

const NN = ' ';

describe('amount input (editor)', () => {
  it('reads decimals, German commas, fractions and ranges', () => {
    expect(parseAmountInput('1.5')).toEqual({ amount: 1.5, amountMax: null });
    expect(parseAmountInput('1,5')).toEqual({ amount: 1.5, amountMax: null });
    expect(parseAmountInput('1 1/2')).toEqual({ amount: 1.5, amountMax: null });
    expect(parseAmountInput('½')).toEqual({ amount: 0.5, amountMax: null });
    expect(parseAmountInput('1½')).toEqual({ amount: 1.5, amountMax: null });
    expect(parseAmountInput('1/4')).toEqual({ amount: 0.25, amountMax: null });
    expect(parseAmountInput('2-3')).toEqual({ amount: 2, amountMax: 3 });
    expect(parseAmountInput('1-1/2')).toEqual({ amount: 1.5, amountMax: null });
    expect(parseAmountInput('1-1/2 - 2')).toEqual({ amount: 1.5, amountMax: 2 });
    expect(parseAmountInput('1/2-3/4')).toEqual({ amount: 0.5, amountMax: 0.75 });
    expect(parseAmountInput('٢ ل ٣')).toEqual({ amount: 2, amountMax: 3 });
    expect(parseAmountInput('٢ لـ٣')).toEqual({ amount: 2, amountMax: 3 });
    expect(parseAmountInput('٢ لـ ٣')).toEqual({ amount: 2, amountMax: 3 });
    expect(parseAmountInput('٢ إلى ٣')).toEqual({ amount: 2, amountMax: 3 });
    expect(parseAmountInput('٢ الى ٣')).toEqual({ amount: 2, amountMax: 3 });
    expect(parseAmountInput('')).toEqual({ amount: null, amountMax: null });
    expect(parseAmountInput('etwas')).toBe('invalid');
    expect(parseAmountInput('-2')).toBe('invalid');
    expect(parseAmountInput('2-')).toBe('invalid');
    expect(parseAmountInput('2--3')).toBe('invalid');
    expect(parseAmountInput('1-2-3')).toBe('invalid');
    expect(parseAmountInput('½1')).toBe('invalid');
    expect(parseAmountInput('1½2')).toBe('invalid');
  });
  it('what the field shows after parsing can be parsed again (round trip in every locale)', () => {
    for (const locale of ['de-AT', 'en-GB', 'ar-LB-u-nu-latn']) {
      for (const [amount, amountMax, unit] of [[1.5, null, 'tbsp'], [1.5, null, 'kg'], [0.25, null, 'tsp'], [2, 3, 'pc'], [1 / 3, null, 'cup'], [1250, null, 'g'], [1.5, 2, null]] as const) {
        const shown = formatIngredientAmount({ amount, amountMax, unit }, 1, locale);
        const back = parseAmountInput(shown);
        expect(back, `${locale} ${shown}`).not.toBe('invalid');
        if (back !== 'invalid') {
          expect(back.amount).toBeCloseTo(amount, 2);
          expect(back.amountMax).toBe(amountMax);
        }
      }
    }
  });
});

describe('amount display per locale', () => {
  it('fractions for count units, decimals for weights', () => {
    expect(formatAmount(1.5, 'tbsp', 'de-AT')).toBe(`1${NN}½`);
    expect(formatAmount(1.5, 'kg', 'de-AT')).toBe('1,5');
    expect(formatAmount(1.5, 'kg', 'en-GB')).toBe('1.5');
    expect(formatAmount(0.75, 'cube', 'de-AT')).toBe('¾');
    expect(formatAmount(2 / 3, null, 'en-GB')).toBe('⅔');
    expect(formatAmount(2, 'pc', 'de-AT')).toBe('2');
    expect(formatAmount(0.2, 'tsp', 'de-AT')).toBe('0,2');
  });
  it('ranges scale both ends', () => {
    expect(formatIngredientAmount({ amount: 2, amountMax: 3, unit: 'pc' }, 1, 'de-AT')).toBe('2–3');
    expect(formatIngredientAmount({ amount: 2, amountMax: 3, unit: 'pc' }, 2, 'de-AT')).toBe('4–6');
    expect(formatIngredientAmount({ amount: 200, amountMax: 250, unit: 'g' }, 0.5, 'de-AT')).toBe('100–125');
    expect(formatIngredientAmount({ amount: null, unit: 'g' }, 2, 'de-AT')).toBe('');
    expect(scaleAmount(1.5, 2)).toBe(3);
  });
});

describe('units', () => {
  it('shows codes in the reader language and normalises typed names', () => {
    expect(unitName('cube', 'de')).toBe('Würfel');
    expect(unitName('tub', 'de')).toBe('Becher');
    expect(unitName('knifetip', 'de')).toBe('Msp.');
    expect(unitName('clove', 'en')).toBe('clove');
    expect(unitName('bunch', 'ar')).toBe('ضمّة');
    expect(normalizeUnit('Würfel')).toBe('cube');
    expect(normalizeUnit('würfel')).toBe('cube');
    expect(normalizeUnit('EL')).toBe('tbsp');
    expect(normalizeUnit('Prise')).toBe('pinch');
    expect(normalizeUnit('Schuss')).toBe('Schuss');
  });
});

describe('nutrition totals', () => {
  it('per serving × servings, nulls stay null', () => {
    const t = nutritionTotals({ kcal: 512, protein: 14.5, carbs: null, sugar: 2.1, fat: 12, saturatedFat: 2, fiber: 3.2, salt: 1.25 }, 3);
    expect(t).toEqual({ kcal: 1536, protein: 43.5, carbs: null, sugar: 6.3, fat: 36, saturatedFat: 6, fiber: 9.6, salt: 3.8 });
  });
});

describe('AI error messages are actionable', () => {
  it('maps callable error codes and reasons', () => {
    expect(aiErrorKind({ code: 'functions/resource-exhausted' })).toBe('quota');
    expect(aiErrorKind({ code: 'functions/failed-precondition', details: { reason: 'no-key' } })).toBe('noKey');
    expect(aiErrorKind({ code: 'functions/unavailable', details: { reason: 'busy' } })).toBe('busy');
    expect(aiErrorKind({ code: 'functions/deadline-exceeded' })).toBe('busy');
    expect(aiErrorKind({ code: 'functions/internal' })).toBe('generic');
    expect(aiErrorKind({ code: 'functions/invalid-argument' })).toBe('rejected');
  });
});
