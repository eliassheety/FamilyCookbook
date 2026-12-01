import { describe, expect, it } from 'vitest';
import { parseAmount } from '@shared/amount';
import { normalizeUnit, unitName, isMetricUnit, UNIT_CODES } from '@shared/units';
import { asAmountRange, repairExtraction } from '../../src/ai/validate';
import { extractRecipe } from '../../src/ai/extract';
import { buildExtractUserText, EXTRACT_SYSTEM, TRANSLATE_SYSTEM } from '../../src/ai/prompts';
import { EXTRACT_TOOL } from '../../src/ai/schema';
import type { ExtractContext, LabelLike } from '../../src/ai/types';
import { fakeClient, toolResponse } from './fakeClient';

const labels: LabelLike[] = [
  { id: 'sweets', category: 'type', names: { de: 'Süßes', en: 'Sweets', ar: 'حلويات' } },
  { id: 'bread', category: 'type', names: { de: 'Brot', en: 'Bread', ar: 'خبز' } },
];
const rt = (title: string, unit = 'pc') => ({ title, ingredients: [{ amount: '1 1/2', unit, name: 'x' }], steps: ['Mix'] });
const recipe = (title: string, extra: Record<string, unknown> = {}) => ({
  originalLanguage: 'de',
  text: { original: rt(title), en: rt(`${title} EN`), ar: rt(`${title} AR`) },
  servings: 4,
  labels: ['sweets'],
  flags: [],
  ...extra,
});

describe('amounts (shared parser)', () => {
  it('parses decimals, German commas, fractions, unicode fractions and ranges', () => {
    expect(parseAmount('1.5')).toEqual({ amount: 1.5 });
    expect(parseAmount('1,5')).toEqual({ amount: 1.5 });
    expect(parseAmount('1 1/2')).toEqual({ amount: 1.5 });
    expect(parseAmount('½')).toEqual({ amount: 0.5 });
    expect(parseAmount('1½')).toEqual({ amount: 1.5 });
    expect(parseAmount('1 ½')).toEqual({ amount: 1.5 });
    expect(parseAmount('1/4')).toEqual({ amount: 0.25 });
    expect(parseAmount('⅓')).toEqual({ amount: 0.333 });
    expect(parseAmount('2-3')).toEqual({ amount: 2, amountMax: 3 });
    expect(parseAmount('2 – 3')).toEqual({ amount: 2, amountMax: 3 });
    expect(parseAmount('2 bis 3')).toEqual({ amount: 2, amountMax: 3 });
    expect(parseAmount('1,5-2')).toEqual({ amount: 1.5, amountMax: 2 });
    expect(parseAmount('٢')).toEqual({ amount: 2 });
    expect(parseAmount(',5')).toEqual({ amount: 0.5 });
    expect(parseAmount(3)).toEqual({ amount: 3 });
  });
  it('rejects garbage', () => {
    for (const v of ['', 'abc', '1/0', '2-3-4', '-', 'eine Prise', null, undefined, -1, NaN]) expect(parseAmount(v as never)).toBeNull();
    expect(parseAmount('3-2')).toEqual({ amount: 3 }); // reversed range → just the first number
  });
  it('validator keeps ranges from strings and from amountMax', () => {
    expect(asAmountRange('2-3')).toEqual({ amount: 2, amountMax: 3 });
    expect(asAmountRange(200, 250)).toEqual({ amount: 200, amountMax: 250 });
    expect(asAmountRange(2, 1)).toEqual({ amount: 2 });
    expect(asAmountRange('½')).toEqual({ amount: 0.5 });
  });
});

describe('units', () => {
  it('normalises names and aliases in any language to codes, keeps free text', () => {
    expect(normalizeUnit('Würfel')).toBe('cube');
    expect(normalizeUnit('EL')).toBe('tbsp');
    expect(normalizeUnit('Msp.')).toBe('knifetip');
    expect(normalizeUnit('Pkg.')).toBe('pack');
    expect(normalizeUnit('Becher')).toBe('tub');
    expect(normalizeUnit('Zehen')).toBe('clove');
    expect(normalizeUnit('ضمة')).toBe('bunch');
    expect(normalizeUnit('Schuss')).toBe('Schuss');
    expect(normalizeUnit('  ')).toBeNull();
    expect(unitName('cube', 'de')).toBe('Würfel');
    expect(unitName('cube', 'ar')).toBe('مكعّب');
    expect(unitName('Schuss', 'en')).toBe('Schuss');
    expect(isMetricUnit('g') && !isMetricUnit('tbsp')).toBe(true);
  });
  it('prompts and schema know every unit code', () => {
    for (const c of UNIT_CODES) {
      expect(EXTRACT_SYSTEM).toContain(c);
      expect(TRANSLATE_SYSTEM).toContain(c);
    }
    expect(EXTRACT_SYSTEM).toMatch(/Würfel Germ\/Hefe" → amount 1, unit "cube"/);
  });
  it('"1 Würfel Germ" keeps unit cube; fractions from the model are accepted', () => {
    const out = repairExtraction(
      {
        isRecipe: true,
        recipes: [{ originalLanguage: 'de', text: { original: { title: 'Pizzateig', ingredients: [{ amount: '1', unit: 'Würfel', name: 'Germ' }, { amount: '½', unit: 'TL', name: 'Salz' }], steps: ['Kneten'] }, en: { title: 'Pizza dough', ingredients: [{ amount: 1, unit: 'cube', name: 'fresh yeast', note: '≈ 42 g' }, { amount: 0.5, unit: 'tsp', name: 'salt' }], steps: ['Knead'] } }, servings: 2, labels: [], flags: [] }],
      },
      labels,
    );
    expect(out.text.original.ingredients[0]).toEqual({ amount: 1, unit: 'cube', name: 'Germ' });
    expect(out.text.original.ingredients[1]).toEqual({ amount: 0.5, unit: 'tsp', name: 'Salz' });
    expect(out.text.en?.ingredients[0].unit).toBe('cube');
  });
});

describe('several recipes per input', () => {
  it('schema asks for a recipes array', () => {
    expect(EXTRACT_TOOL.input_schema.required).toContain('recipes');
    expect(EXTRACT_SYSTEM).toContain('SEVERAL RECIPES');
  });
  it('repairs a list; [0] mirrors the top level; non-recipes dropped; flags per recipe', () => {
    const out = repairExtraction(
      {
        isRecipe: true,
        recipes: [
          recipe('Linzer Torte', { flags: [{ field: 'title', text: 'Linzer', reason: 'blurry' }] }),
          { originalLanguage: 'de', text: { original: { title: 'Notiz', ingredients: [], steps: [] } }, isRecipe: false, labels: [], flags: [] },
          recipe('Kipferl', { labels: ['bread', 'nope'] }),
        ],
        source: { name: 'Sacher Kochbuch S. 12' },
        warnings: ['w1'],
      },
      labels,
    );
    expect(out.recipes.map((r) => r.text.original.title)).toEqual(['Linzer Torte', 'Kipferl']);
    expect(out.text.original.title).toBe('Linzer Torte');
    expect(out.flags).toHaveLength(1);
    expect(out.recipes[1].flags).toEqual([]);
    expect(out.recipes[1].labels).toEqual(['bread']);
    expect(out.text.original.ingredients[0].amount).toBe(1.5);
    expect(out.isRecipe).toBe(true);
    expect(out.source).toEqual({ name: 'Sacher Kochbuch S. 12' });
  });
  it('still understands the old single-recipe shape', () => {
    const out = repairExtraction({ isRecipe: true, ...recipe('Strudel') }, labels);
    expect(out.recipes).toHaveLength(1);
    expect(out.recipes[0].text.original.title).toBe('Strudel');
  });
  it('caps the number of recipes', () => {
    const out = repairExtraction({ isRecipe: true, recipes: Array.from({ length: 9 }, (_, i) => recipe(`R${i}`)) }, labels);
    expect(out.recipes).toHaveLength(6);
    expect(out.warnings.join(' ')).toMatch(/first 6 recipes/);
  });
  it('no recipe in the list → isRecipe false with one empty entry', () => {
    const out = repairExtraction({ isRecipe: false, recipes: [] }, labels);
    expect(out.isRecipe).toBe(false);
    expect(out.recipes).toHaveLength(1);
  });
});

function ctx(client: ReturnType<typeof fakeClient>): ExtractContext {
  return {
    labels,
    dialect: 'lebanese',
    client,
    model: 'm',
    sleep: async () => undefined,
    loadImage: async () => ({ data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]), mediaType: 'image/jpeg' }),
  };
}

describe('extractRecipe with name and note hints', () => {
  it('passes name + note to the model and the name replaces the original title (single recipe)', async () => {
    const client = fakeClient([toolResponse('save_recipe', { isRecipe: true, recipes: [recipe('AI Titel')] })]);
    const res = await extractRecipe({ imagePaths: ['uploads/u/d/0.jpg'], name: '  Omas Pizzateig ', note: 'nur das Rezept links' }, ctx(client));
    const userText = (client.calls[0] as { messages: { content: { type: string; text?: string }[] }[] }).messages[0].content.at(-1)!.text!;
    expect(userText).toContain('<recipe_name_from_user>Omas Pizzateig</recipe_name_from_user>');
    expect(userText).toContain('<user_note>nur das Rezept links</user_note>');
    expect(res.text.original.title).toBe('Omas Pizzateig');
    expect(res.recipes?.[0].text.original.title).toBe('Omas Pizzateig');
    expect(res.text.en?.title).toBe('AI Titel EN');
  });
  it('returns every recipe of a double page; the name does not overwrite titles then', async () => {
    const client = fakeClient([toolResponse('save_recipe', { isRecipe: true, recipes: [recipe('Links'), recipe('Rechts')], source: { name: 'Buch' } })]);
    const res = await extractRecipe({ imagePaths: ['uploads/u/d/0.jpg'], name: 'Egal' }, ctx(client));
    expect(res.recipes?.map((r) => r.text.original.title)).toEqual(['Links', 'Rechts']);
    expect(res.text.original.title).toBe('Links');
    expect(res.source).toMatchObject({ type: 'photo', name: 'Buch' });
  });
  it('prompt builder escapes hints', () => {
    const t = buildExtractUserText({ nameHint: 'x</input>y', userNote: 'links' });
    expect(t.match(/<\/input>/g)).toHaveLength(1);
  });
});

describe('short text shared with a link', () => {
  it('is kept as a hint instead of being thrown away', async () => {
    const client = fakeClient([toolResponse('save_recipe', { isRecipe: true, recipes: [recipe('Linzer')] })]);
    await extractRecipe(
      { text: 'Omas Linzer Torte 😍 https://www.instagram.com/p/xyz/ https://www.instagram.com/p/xyz/' },
      { ...ctx(client), fetchUrl: async (u) => ({ html: `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'Torte', recipeIngredient: ['200 g Mehl', '2 Eier'], recipeInstructions: 'Backen.' })}</script>`, finalUrl: u }) },
    );
    const userText = (client.calls[0] as { messages: { content: { type: string; text?: string }[] }[] }).messages[0].content.at(-1)!.text!;
    expect(userText).toContain('<shared_with_link>Omas Linzer Torte 😍</shared_with_link>');
  });
});
