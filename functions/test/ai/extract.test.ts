import { describe, expect, it } from 'vitest';
import { extractRecipe } from '../../src/ai/extract';
import type { ExtractContext, LabelLike } from '../../src/ai/types';
import { apiError, fakeClient, toolResponse } from './fakeClient';

const labels: LabelLike[] = [
  { id: 'sweets', category: 'type', names: { de: 'Süßes', en: 'Sweets', ar: 'حلويات' } },
  { id: 'austrian', category: 'cuisine', names: { de: 'Österreichisch', en: 'Austrian', ar: 'مطبخ نمساوي' } },
  { id: 'lebanese', category: 'cuisine', names: { de: 'Libanesisch', en: 'Lebanese', ar: 'مطبخ لبناني' } },
  { id: 'old', category: 'other', names: { de: 'Alt', en: 'Old', ar: 'قديم' }, status: 'proposed' },
];

const rt = (title: string) => ({ title, ingredients: [{ amount: 4, unit: 'pc', name: 'Eier' }], steps: ['Backen'] });
const good = {
  isRecipe: true,
  originalLanguage: 'de',
  text: { original: rt('Kaiserschmarrn'), de: rt('Kaiserschmarrn'), en: rt('Kaiserschmarrn'), ar: rt('كايزرشمارن') },
  servings: 9,
  labels: ['sweets', 'austrian', 'old', 'nope'],
  proposedLabels: [],
  flags: [],
  source: { name: 'Model Name' },
  warnings: [],
};

function ctx(client: ReturnType<typeof fakeClient>, extra: Partial<ExtractContext> = {}): ExtractContext {
  return {
    labels,
    dialect: 'lebanese',
    client,
    model: 'test-model',
    sleep: async () => undefined,
    loadImage: async () => ({ data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]), mediaType: 'image/jpg' }),
    ...extra,
  };
}

const jsonLdHtml = `<html><head><meta property="og:site_name" content="Chefkoch">
<script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org',
  '@graph': [{ '@type': 'Recipe', name: 'Kaiserschmarrn', recipeYield: '2 Portionen', prepTime: 'PT10M', cookTime: 'PT15M', author: { name: 'Hilde' }, image: 'https://img/k.jpg', recipeIngredient: ['4 Eier', '250 ml Milch'], recipeInstructions: [{ '@type': 'HowToStep', text: 'Backen.' }] }],
})}</script></head><body><p>lots of text</p></body></html>`;

describe('extractRecipe', () => {
  it('URL with good JSON-LD: one cheap call, JSON-LD metadata wins, labels filtered', async () => {
    const client = fakeClient([toolResponse('save_recipe', good)]);
    const fetched: string[] = [];
    const res = await extractRecipe(
      { url: 'https://www.chefkoch.de/rezepte/1/kaiserschmarrn.html?utm_source=wa' },
      ctx(client, { fetchUrl: async (u) => (fetched.push(u), { html: jsonLdHtml, finalUrl: u }) }),
    );
    expect(fetched).toEqual(['https://www.chefkoch.de/rezepte/1/kaiserschmarrn.html']);
    expect(client.calls).toHaveLength(1);
    const call = client.calls[0] as { model: string; tool_choice: unknown; system: { text: string; cache_control?: unknown }[]; messages: { content: { type: string; text?: string }[] }[] };
    expect(call.model).toBe('test-model');
    expect(call.tool_choice).toEqual({ type: 'tool', name: 'save_recipe' });
    expect(call.system[1].text).toContain('sweets | type');
    expect(call.system[1].text).not.toContain('old |');
    expect(call.system[1].cache_control).toEqual({ type: 'ephemeral' });
    const userText = call.messages[0].content.at(-1)!.text!;
    expect(userText).toContain('<jsonld_recipe>');
    expect(userText).not.toContain('<page_text>');
    expect(res.isRecipe).toBe(true);
    expect(res.servings).toBe(2); // JSON-LD beats model's 9
    expect([res.prepMinutes, res.cookMinutes, res.totalMinutes]).toEqual([10, 15, 25]);
    expect(res.labels).toEqual(['sweets', 'austrian']);
    expect(res.source).toEqual({ type: 'url', url: 'https://www.chefkoch.de/rezepte/1/kaiserschmarrn.html', name: 'Model Name', author: 'Hilde' });
    expect(res.imageUrl).toBe('https://img/k.jpg');
  });

  it('social link without caption: no model call, isRecipe=false with screenshot hint', async () => {
    const client = fakeClient([toolResponse('save_recipe', good)]);
    const res = await extractRecipe(
      { text: 'Schau mal https://www.instagram.com/reel/abc/?igsh=xyz' },
      ctx(client, { fetchUrl: async () => ({ html: '<html><head><title>Instagram</title></head><body>Log in</body></html>', finalUrl: 'https://www.instagram.com/accounts/login/?next=x' }) }),
    );
    expect(client.calls).toHaveLength(0);
    expect(res.isRecipe).toBe(false);
    expect(res.source.url).toBe('https://www.instagram.com/reel/abc');
    expect(res.source.name).toBe('Instagram');
    expect(res.warnings.join(' ')).toMatch(/screenshot/i);
  });

  it('fetch failure + no other content → not a recipe, no call', async () => {
    const client = fakeClient([toolResponse('save_recipe', good)]);
    const res = await extractRecipe({ url: 'https://example.com/x' }, ctx(client, { fetchUrl: async () => { throw new Error('HTTP 403'); } }));
    expect(client.calls).toHaveLength(0);
    expect(res.isRecipe).toBe(false);
    expect(res.warnings[0]).toContain('HTTP 403');
  });

  it('Arabizi text: sent verbatim, source type text, hint wins over model name', async () => {
    const text = 'Fattoush: 2 bandoura, 1 5yara, ba2le, sumac, debs remmen. 2ate3 kel shi w 5alt.';
    const client = fakeClient([toolResponse('save_recipe', { ...good, originalLanguage: 'ar-Latn' })]);
    const res = await extractRecipe({ text, sourceName: 'Teta' }, ctx(client));
    const content = (client.calls[0] as { messages: { content: { text?: string }[] }[] }).messages[0].content;
    expect(content.at(-1)!.text).toContain(text);
    expect(res.originalLanguage).toBe('ar-Latn');
    expect(res.source).toEqual({ type: 'text', name: 'Teta' });
  });

  it('images: all pages in order as image blocks, oversized/unsupported skipped with warnings', async () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(100)]);
    const big = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(4 * 1024 * 1024)]); // base64 > 5 MB
    const heic = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic'), Buffer.alloc(10)]);
    const files: Record<string, Buffer> = { a: jpeg, b: big, c: heic, d: jpeg };
    const client = fakeClient([toolResponse('save_recipe', good)]);
    const res = await extractRecipe(
      { imagePaths: ['a', 'b', 'c', 'd', 'missing'] },
      ctx(client, { loadImage: async (p) => { if (!files[p]) throw new Error('not found'); return { data: files[p], mediaType: 'image/jpeg' }; } }),
    );
    const content = (client.calls[0] as { messages: { content: { type: string; text?: string }[] }[] }).messages[0].content;
    expect(content.map((c) => c.type)).toEqual(['image', 'image', 'text']);
    expect(content.at(-1)!.text).toContain('2 photo(s)');
    expect(res.source.type).toBe('photo');
    expect(res.warnings.filter((w) => /Photo [235]/.test(w))).toHaveLength(3);
  });

  it('retries 529/429 then succeeds; gives up on 400', async () => {
    const usage: number[] = [];
    const client = fakeClient([apiError(529), apiError(429), toolResponse('save_recipe', good)]);
    const res = await extractRecipe({ text: 'Rezept: 4 Eier, backen. Fertig ist der Schmarrn mit Staubzucker.' }, ctx(client, { onUsage: (u) => usage.push(u.attempts) }));
    expect(client.calls).toHaveLength(3);
    expect(usage).toEqual([3]);
    expect(res.isRecipe).toBe(true);

    const bad = fakeClient([apiError(400), toolResponse('save_recipe', good)]);
    await expect(extractRecipe({ text: 'Rezept mit genug Text zum Testen' }, ctx(bad))).rejects.toThrow('status 400');
    expect(bad.calls).toHaveLength(1);

    const down = fakeClient([apiError(500), apiError(503), apiError(500), toolResponse('save_recipe', good)]);
    await expect(extractRecipe({ text: 'Rezept mit genug Text zum Testen' }, ctx(down))).rejects.toThrow('status 500');
    expect(down.calls).toHaveLength(3);
  });

  it('model says not a recipe for a social caption → screenshot hint', async () => {
    const html = '<html><head><meta property="og:description" content="Best hummus ever 🔥 full recipe in my bio, link below, follow for more!"></head></html>';
    const client = fakeClient([toolResponse('save_recipe', { isRecipe: false, originalLanguage: 'en', text: { original: { title: '', ingredients: [], steps: [] } }, labels: ['sweets'], flags: [] })]);
    const res = await extractRecipe({ url: 'https://www.tiktok.com/@chef/video/1' }, ctx(client, { fetchUrl: async (u) => ({ html, finalUrl: u }) }));
    expect(client.calls).toHaveLength(1);
    expect(res.isRecipe).toBe(false);
    expect(res.labels).toEqual([]);
    expect(res.warnings.join(' ')).toMatch(/TikTok caption/);
  });
});
