import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { normalizeImage, perImageBudget, isHeifFamily } from '../../src/lib/aiImage';
import { NotAnImageError } from '../../src/lib/images';
import { isAllowedDraftImagePath } from '../../src/drafts';
import { extractRecipe } from '../../src/ai/extract';
import { callModel, jsonCandidates, parseJsonFromText, requireToolInput, toolInput } from '../../src/ai/client';
import { detectImageType } from '../../src/lib/util';
import type { ExtractContext } from '../../src/ai/types';
import { fakeClient, toolResponse } from './fakeClient';

const noise = async (w: number, h: number, fmt: 'png' | 'jpeg' | 'webp' | 'gif' = 'png') => {
  const raw = Buffer.alloc(w * h * 3);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 2654435761) >>> 24; // high-entropy content → big files
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).toFormat(fmt).toBuffer();
};
const isJpeg = (b: Buffer) => b[0] === 0xff && b[1] === 0xd8;

describe('server-side photo normalisation (before Claude)', () => {
  it('PNG/WebP/GIF → JPEG, long edge ≤ 1600 px', async () => {
    for (const fmt of ['png', 'webp', 'gif'] as const) {
      const out = await normalizeImage(await noise(2400, 1200, fmt));
      expect(isJpeg(out.data)).toBe(true);
      const meta = await sharp(out.data).metadata();
      expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(1600);
    }
  });
  it('rotates per EXIF orientation', async () => {
    const src = await sharp(await noise(400, 200, 'jpeg')).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const meta = await sharp((await normalizeImage(src)).data).metadata();
    expect([meta.width, meta.height]).toEqual([200, 400]);
  });
  it('a big photo is shrunk to the budget, never dropped', async () => {
    const big = await noise(3000, 3000, 'png'); // incompressible noise: several MB
    const out = await normalizeImage(big, { maxB64: 400_000 });
    expect(Math.ceil(out.data.length / 3) * 4).toBeLessThanOrEqual(400_000);
  });
  it('HEIC goes through libheif when sharp cannot read it (directly raw RGBA → JPEG)', async () => {
    const fakeHeic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(32)]);
    expect(isHeifFamily(fakeHeic)).toBe(true);
    expect(detectImageType(fakeHeic)?.mediaType).toBe('image/heic');
    let called = 0;
    const out = await normalizeImage(fakeHeic, {
      decodeHeic: async () => (called++, { width: 40, height: 20, data: new Uint8ClampedArray(40 * 20 * 4).fill(200) }),
    });
    expect(called).toBe(1);
    expect(isJpeg(out.data)).toBe(true);
    const meta = await sharp(out.data).metadata();
    expect([meta.width, meta.height]).toEqual([40, 20]);
  });
  it('corrupt or oversized HEIC throws NotAnImageError', async () => {
    const fakeHeic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(32)]);
    await expect(normalizeImage(fakeHeic, { decodeHeic: async () => { throw new Error('corrupt heic'); } })).rejects.toBeInstanceOf(NotAnImageError);
    await expect(normalizeImage(fakeHeic, { decodeHeic: async () => ({ width: 10000, height: 10000, data: new Uint8ClampedArray(4) }) })).rejects.toBeInstanceOf(NotAnImageError);
    await expect(normalizeImage(fakeHeic, { decodeHeic: async () => ({ width: 40, height: 20, data: new Uint8ClampedArray(10) }) })).rejects.toBeInstanceOf(NotAnImageError);
  });
  it('garbage is an error (not silently skipped)', async () => {
    await expect(normalizeImage(Buffer.from('not an image at all'))).rejects.toBeInstanceOf(NotAnImageError);
  });
  it('10 photos stay well below the request limit together', () => {
    expect(perImageBudget(10) * 10).toBeLessThanOrEqual(20_000_000);
    expect(perImageBudget(1)).toBe(3_500_000);
  });
  it('AVIF is recognised', () => {
    expect(detectImageType(Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypavif'), Buffer.alloc(8)]))?.mediaType).toBe('image/avif');
  });
});

describe('draft image path allowlist (IDOR guard)', () => {
  it('allows only uploads/{ownerUid}/{draftId}/{file}', () => {
    expect(isAllowedDraftImagePath('alice', 'uploads/alice/d1/0.jpg')).toBe(true);
    expect(isAllowedDraftImagePath('alice', 'uploads/alice/d1/1.heic')).toBe(true);
    expect(isAllowedDraftImagePath('bob', 'recipes/priv/original/0.jpg')).toBe(false);
    expect(isAllowedDraftImagePath('bob', 'uploads/alice/d1/0.jpg')).toBe(false);
    expect(isAllowedDraftImagePath('bob', 'uploads/bob/../alice/0.jpg')).toBe(false);
    expect(isAllowedDraftImagePath('bob', 'uploads/bob/d1/..')).toBe(false);
    expect(isAllowedDraftImagePath('bob', 'uploads/bob/d1/sub/0.jpg')).toBe(false);
    expect(isAllowedDraftImagePath('', 'uploads//d1/0.jpg')).toBe(false);
  });
});

function ctx(client: ReturnType<typeof fakeClient>, extra: Partial<ExtractContext> = {}): ExtractContext {
  return {
    labels: [], dialect: 'lebanese', client, model: 'm', sleep: async () => undefined,
    loadImage: async () => ({ data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]), mediaType: 'image/jpeg' }),
    ...extra,
  };
}
const good = { isRecipe: true, recipes: [{ originalLanguage: 'de', text: { original: { title: 'Brot', ingredients: [{ amount: 1, unit: 'kg', name: 'Mehl' }], steps: ['Backen'] } }, servings: 1, labels: [], flags: [] }] };

describe('extractRecipe with photos', () => {
  it('every photo goes through prepareImage with a shared budget', async () => {
    const budgets: number[] = [];
    const client = fakeClient([toolResponse('save_recipe', good)]);
    await extractRecipe(
      { imagePaths: ['uploads/u/d/0.heic', 'uploads/u/d/1.jpg'] },
      ctx(client, { prepareImage: async (_d, b) => (budgets.push(b), { data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]), mediaType: 'image/jpeg' }) }),
    );
    expect(budgets).toHaveLength(2);
    const blocks = (client.calls[0] as { messages: { content: { type: string }[] }[] }).messages[0].content.filter((b) => b.type === 'image');
    expect(blocks).toHaveLength(2);
  });
  it('when no photo can be read the draft fails (retry), it is not "no recipe"', async () => {
    const client = fakeClient([toolResponse('save_recipe', good)]);
    await expect(extractRecipe({ imagePaths: ['a', 'b'] }, ctx(client, { loadImage: async () => Promise.reject(new Error('gone')) }))).rejects.toThrow(/None of the photos/);
    expect(client.calls).toHaveLength(0);
  });
  it('a missing tool call is an error, not isRecipe:false', async () => {
    const client = fakeClient([{ content: [{ type: 'text', text: 'Here is your recipe: Brot …' }], stop_reason: 'end_turn' }]);
    await expect(extractRecipe({ imagePaths: ['a'] }, ctx(client))).rejects.toThrow(/without the expected result/);
  });
  it('JSON in a fenced block of a text answer is accepted', async () => {
    const client = fakeClient([{ content: [{ type: 'text', text: 'Sure:\n```json\n' + JSON.stringify(good) + '\n```\nEnjoy {not json}' }], stop_reason: 'end_turn' }]);
    const r = await extractRecipe({ imagePaths: ['a'] }, ctx(client));
    expect(r.isRecipe).toBe(true);
    expect(r.text.original.title).toBe('Brot');
  });
});

describe('model text → JSON', () => {
  it('prefers fenced blocks, then balanced braces (string-aware), not a greedy regex', () => {
    expect(parseJsonFromText('a {"x": 1} b {"y": 2}')).toEqual({ x: 1 });
    expect(parseJsonFromText('{broken} then {"ok": "a } in a string", "n": {"m": 1}}')).toEqual({ ok: 'a } in a string', n: { m: 1 } });
    expect(parseJsonFromText('```json\n{"f": 1}\n``` and {"g": 2}')).toEqual({ f: 1 });
    expect(parseJsonFromText('no json here')).toBeUndefined();
    expect(jsonCandidates('{"a":"\\"}"}')).toEqual(['{"a":"\\"}"}']);
  });
  it('requireToolInput throws without tool use or JSON', () => {
    const res = { content: [{ type: 'text', text: 'nope' }], stop_reason: 'max_tokens' };
    expect(toolInput(res, 't')).toBeUndefined();
    expect(() => requireToolInput(res, 't')).toThrow(/max_tokens/);
  });
  it('any 400 about tool_choice falls back to auto', async () => {
    let n = 0;
    const client = {
      messages: {
        create: async (p: Record<string, unknown>) => {
          n++;
          if ((p.tool_choice as { type: string }).type === 'tool') throw Object.assign(new Error('400 tool_choice: forcing tool use is not compatible with extended thinking'), { status: 400 });
          return { content: [{ type: 'tool_use', name: 'save', input: {} }], stop_reason: 'tool_use' };
        },
      },
    };
    await callModel(client as never, { model: 'model-y', tools: [{ name: 'save' }], tool_choice: { type: 'tool', name: 'save' }, messages: [{ role: 'user', content: 'x' }] }, { sleep: async () => {} }, 'extract');
    expect(n).toBe(2);
  });
});
