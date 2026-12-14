import { describe, expect, it } from 'vitest';
import { shouldSkipCommentTranslation, translateComment, translateRecipeText, translationTargets } from '../../src/ai/translate';
import { assignLabels } from '../../src/ai/labels';
import type { LabelLike } from '../../src/ai/types';
import { fakeClient, toolResponse } from './fakeClient';

const rt = (title: string) => ({ title, ingredients: [{ amount: 1, unit: 'cup', name: 'flour' }], steps: ['Mix'] });

describe('comment translation skip logic', () => {
  it('skips emoji-only, mention-only and very short text', () => {
    for (const t of ['', '   ', '👍', '😍😍🔥', '❤️ @Mama', 'ok', '!!', '👨‍👩‍👧 100%', 'https://x.com/a 😋']) expect(shouldSkipCommentTranslation(t)).toBe(true);
    for (const t of ['lecker!', 'Yum 😋', 'ktir tayyib', 'زاكي كتير', 'Made it with less sugar']) expect(shouldSkipCommentTranslation(t)).toBe(false);
  });
  it('does not call the model for skipped comments', async () => {
    const client = fakeClient([toolResponse('save_comment_translation', {})]);
    expect(await translateComment('😋😋', { client })).toEqual({ language: 'other', translations: {} });
    expect(await translateComment('👍 يم', { client })).toEqual({ language: 'ar', translations: {} });
    expect(client.calls).toHaveLength(0);
  });
  it('uses the fast model and drops the source language from translations', async () => {
    const client = fakeClient([toolResponse('save_comment_translation', { language: 'ar-Latn', translations: { de: 'Sehr lecker', en: 'Very tasty', ar: 'كتير طيب' } })]);
    const r = await translateComment('ktir tayyib yislamo', { client, modelFast: 'fast-x' });
    expect((client.calls[0] as { model: string }).model).toBe('fast-x');
    expect(r).toEqual({ language: 'ar-Latn', translations: { de: 'Sehr lecker', en: 'Very tasty', ar: 'كتير طيب' } });
    const c2 = fakeClient([toolResponse('save_comment_translation', { language: 'de', translations: { de: 'Lecker', en: 'Tasty', ar: 'طيب' } })]);
    expect((await translateComment('Lecker, danke!', { client: c2 })).translations).toEqual({ en: 'Tasty', ar: 'طيب' });
  });
});

describe('translateRecipeText', () => {
  it('targets by source language', () => {
    expect(translationTargets('de')).toEqual(['en', 'ar']);
    expect(translationTargets('ar')).toEqual(['de', 'en']);
    expect(translationTargets('ar-Latn')).toEqual(['de', 'en', 'ar']);
  });
  it('returns the original as its own language version', async () => {
    const client = fakeClient([toolResponse('save_translations', { de: rt('Kuchen'), ar: rt('كيك'), en: rt('ignored?') })]);
    const r = await translateRecipeText(rt('Cake'), 'en', { client, model: 'm' });
    const call = client.calls[0] as { tools: { input_schema: { required: string[] } }[] };
    expect(call.tools[0].input_schema.required).toEqual(['de', 'ar']);
    expect(r.en.title).toBe('Cake');
    expect(r.de.title).toBe('Kuchen');
    expect(r.ar?.title).toBe('كيك');
  });
  it('throws on incomplete output and drops ar for Arabic originals', async () => {
    await expect(translateRecipeText(rt('x'), 'ar', { client: fakeClient([toolResponse('save_translations', { de: rt('x') })]) })).rejects.toThrow(/incomplete/);
    const r = await translateRecipeText(rt('مجدرة'), 'ar', { client: fakeClient([toolResponse('save_translations', { de: rt('Mjadra'), en: rt('Mjadra'), ar: rt('z') })]) });
    expect(r.ar).toBeUndefined();
  });
});

describe('assignLabels', () => {
  const labels: LabelLike[] = [
    { id: 'quick', category: 'effort', names: { de: 'Schnell', en: 'Quick', ar: 'سريع' } },
    { id: 'vegan', category: 'diet', names: { de: 'Vegan', en: 'Vegan', ar: 'نباتي صرف' }, status: 'active' },
    { id: 'pending', category: 'other', names: { de: 'P', en: 'P', ar: 'P' }, status: 'proposed' },
  ];
  it('filters to active label ids', async () => {
    const client = fakeClient([toolResponse('set_labels', { labels: ['quick', 'pending', 'made-up', 'quick'] })]);
    const ids = await assignLabels({ text: { original: rt('Salad') }, source: { type: 'manual' } }, labels, { client });
    expect(ids).toEqual(['quick']);
    expect((client.calls[0] as { max_tokens: number }).max_tokens).toBeLessThanOrEqual(500);
  });
  it('no labels → no call', async () => {
    const client = fakeClient([toolResponse('set_labels', { labels: [] })]);
    expect(await assignLabels({ text: { original: rt('x') }, source: { type: 'manual' } }, [], { client })).toEqual([]);
    expect(client.calls).toHaveLength(0);
  });
});

describe('translateRecipeText robustness (manual pizza dough)', () => {
  const dough = { title: 'Pizzateig', ingredients: [{ amount: 500, unit: 'g', name: 'Mehl' }, { amount: 1, unit: 'cube', name: 'Germ' }, { amount: 1.5, amountMax: 2, unit: 'tsp', name: 'Salz' }], steps: ['Alles verkneten', 'Gehen lassen'] };
  it('retries once when the model answers without complete tool output, keeps ranges and unit codes', async () => {
    const client = fakeClient([
      { content: [{ type: 'text', text: 'Sure! Here is the translation…' }], stop_reason: 'end_turn' },
      toolResponse('save_translations', { en: { ...dough, title: 'Pizza dough', ingredients: dough.ingredients.map((i) => ({ ...i, name: `${i.name}-en` })) }, ar: { ...dough, title: 'عجينة بيتزا' } }),
    ]);
    const r = await translateRecipeText(dough, 'de', { client, model: 'm' });
    expect(client.calls).toHaveLength(2);
    expect(r.de).toEqual(dough);
    expect(r.en.title).toBe('Pizza dough');
    expect(r.en.ingredients[2]).toMatchObject({ amount: 1.5, amountMax: 2, unit: 'tsp' });
    expect(r.en.ingredients[1].unit).toBe('cube');
    expect(r.ar?.title).toBe('عجينة بيتزا');
  });
  it('gives up after two incomplete answers with a clear error', async () => {
    const client = fakeClient([{ content: [{ type: 'text', text: 'no' }], stop_reason: 'end_turn' }]);
    await expect(translateRecipeText(dough, 'de', { client, model: 'm' })).rejects.toThrow(/incomplete/);
    expect(client.calls).toHaveLength(2);
  });
  it('allocates generous tokens for 3-language long descriptions and bumps to 16k on retry', async () => {
    const longDesc = 'Soft chocolate muffins packed with chocolate chips. '.repeat(40);
    const longRecipe = { title: 'Double chocolate chips muffins', description: longDesc, ingredients: [], steps: [] };
    const client = fakeClient([
      { content: [{ type: 'text', text: '{truncated' }], stop_reason: 'max_tokens' },
      toolResponse('save_translations', {
        de: { ...longRecipe, title: 'Schoko-Muffins' },
        en: longRecipe,
        ar: { ...longRecipe, title: 'مافن بالشوكولا' },
      }),
    ]);
    const r = await translateRecipeText(longRecipe, 'other', { client, model: 'm' });
    expect(client.calls).toHaveLength(2);
    expect((client.calls[0] as { max_tokens: number }).max_tokens).toBeGreaterThanOrEqual(6000);
    expect((client.calls[1] as { max_tokens: number }).max_tokens).toBe(16_000);
    expect(r.de.title).toBe('Schoko-Muffins');
    expect(r.ar?.title).toBe('مافن بالشوكولا');
  });
});
