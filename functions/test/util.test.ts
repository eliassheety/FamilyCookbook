import { describe, it, expect } from 'vitest';
import {
  generateToken, hashToken, parseBearer, rateLimitStep, normalizeUrl, extractFirstUrl, isPrivateHost,
  titleTokens, jaccard, findDuplicates, validateMentions, detectImageType, splitBase64Images, isBase64,
  cleanString, dateStamp, slugifyLabelId, applyLabelChange, escapeHtml, stableStringify, mapLimit,
  hasNutritionValues, shouldPersistRecipeNutrition,
} from '../src/lib/util';

describe('tokens', () => {
  it('generates 32-byte base64url tokens', () => {
    const t = generateToken();
    expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateToken()).not.toBe(t);
  });
  it('hashes with sha256 hex', () => {
    expect(hashToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('parses bearer header', () => {
    const t = generateToken();
    expect(parseBearer(`Bearer ${t}`)).toBe(t);
    expect(parseBearer(`bearer   ${t} `)).toBe(t);
    expect(parseBearer('Basic abc')).toBeNull();
    expect(parseBearer('Bearer short')).toBeNull();
    expect(parseBearer(undefined)).toBeNull();
  });
  it('rate-limits in fixed windows', () => {
    let s: { windowStart: number; count: number } | undefined;
    for (let i = 0; i < 3; i++) {
      const r = rateLimitStep(s, 1000, 3, 100);
      expect(r.allowed).toBe(true);
      s = r.state;
    }
    expect(rateLimitStep(s, 1050, 3, 100).allowed).toBe(false);
    expect(rateLimitStep(s, 1100, 3, 100)).toEqual({ allowed: true, state: { windowStart: 1100, count: 1 } });
  });
});

describe('urls', () => {
  it('normalizes', () => {
    expect(normalizeUrl('http://www.Chefkoch.de/rezepte/123/x.html?utm_source=a&b=2#top')).toBe('https://chefkoch.de/rezepte/123/x.html?b=2');
    expect(normalizeUrl('https://www.instagram.com/p/ABC/?igsh=xyz')).toBe('https://instagram.com/p/ABC');
    expect(normalizeUrl('https://www.instagram.com/reel/DRgnG6oCLyj/?dmpr=MWV5OWtzejJxbzBjYQ==&ig_rid=123')).toBe('https://instagram.com/reel/DRgnG6oCLyj');
    expect(normalizeUrl('https://example.com/')).toBe('https://example.com');
    expect(normalizeUrl('ftp://x.com')).toBeNull();
    expect(normalizeUrl('not a url')).toBeNull();
  });
  it('extracts first url and keeps remaining text', () => {
    expect(extractFirstUrl('Look at this: https://example.com/a?b=1. Yum!')).toEqual({ url: 'https://example.com/a?b=1', rest: 'Look at this: . Yum!' });
    expect(extractFirstUrl('https://youtu.be/xyz')).toEqual({ url: 'https://youtu.be/xyz', rest: '' });
    expect(extractFirstUrl('no link').url).toBeNull();
  });
  it('blocks private hosts', () => {
    for (const h of ['localhost', '127.0.0.1', '10.1.2.3', '192.168.0.1', '172.20.0.1', '169.254.169.254', 'metadata.google.internal', '::1', 'fd00::1', '::ffff:10.0.0.1', 'intranet'])
      expect(isPrivateHost(h), h).toBe(true);
    for (const h of ['chefkoch.de', '8.8.8.8', '172.32.0.1', '2a00:1450::1', 'chefkoch.de.', '64:ff9b::808:808', '::ffff:808:808']) expect(isPrivateHost(h), h).toBe(false);
  });
  it('normalizes IPv6 / trailing dots before the private check', () => {
    for (const h of [
      'localhost.', 'metadata.google.internal.', '[::1]', '0:0:0:0:0:0:0:1', '::', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '[::ffff:127.0.0.1]',
      '::127.0.0.1', '64:ff9b::7f00:1', '64:ff9b::10.0.0.1', '64:ff9b:1::1', 'FE80::1%eth0', 'fec0::1', 'ff02::1', '2002:7f00:1::', '2001:db8::1', '::ffff:0:a00:1',
      '127.1', '0x7f.0.0.1', '2130706433', '192.0.0.8', '198.18.0.1',
    ])
      expect(isPrivateHost(h), h).toBe(true);
  });
});

describe('duplicates', () => {
  it('tokenizes with diacritics and stopwords removed', () => {
    expect([...titleTokens('Wiener Schnitzel mit Erdäpfelsalat')]).toEqual(['wiener', 'schnitzel', 'erdapfelsalat']);
    expect(titleTokens('كِبّة بالصينية').size).toBe(2);
  });
  it('jaccard', () => {
    expect(jaccard(new Set(['a', 'b']), new Set(['b', 'c']))).toBeCloseTo(1 / 3);
    expect(jaccard(new Set(), new Set(['a']))).toBe(0);
  });
  it('finds same-url and similar-title duplicates', () => {
    const cands = [
      { id: 'r1', titles: ['Omas Apfelstrudel'], url: 'https://chefkoch.de/rezepte/1' },
      { id: 'r2', titles: ['Apfelstrudel wie bei Oma', 'Apple strudel like grandma'], url: null },
      { id: 'r3', titles: ['Hummus'], url: 'https://example.com/hummus' },
    ];
    const hits = findDuplicates(['Hummus Beiruti'], 'http://www.example.com/hummus/?utm_campaign=x', cands);
    expect(hits).toEqual([{ recipeId: 'r3', title: 'Hummus', reason: 'same-url' }]);
    const t = findDuplicates(['Apple Strudel like Grandma'], null, cands);
    expect(t[0]).toEqual({ recipeId: 'r2', title: 'Apfelstrudel wie bei Oma', reason: 'similar-title' });
    expect(findDuplicates(['Linsensuppe'], null, cands)).toEqual([]);
  });
});

describe('mentions', () => {
  it('validates mentions', () => {
    const members = new Set(['a', 'b', 'c']);
    expect(validateMentions(['a', 'b', 'a', 'x', 'author', 5], 'author', members)).toEqual(['a', 'b']);
    expect(validateMentions(['b'], 'b', members)).toEqual([]);
    expect(validateMentions('a', 'z', members)).toEqual([]);
    expect(validateMentions(['a', 'b', 'c'], 'z', members, 2)).toEqual(['a', 'b']);
  });
});

describe('images', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  it('detects types by magic bytes', () => {
    expect(detectImageType(jpeg)?.mediaType).toBe('image/jpeg');
    expect(detectImageType(png)?.ext).toBe('png');
    expect(detectImageType(Buffer.from('0000ftypheic0000'))?.mediaType).toBe('image/heic');
    expect(detectImageType(Buffer.from('hello world, not an image'))).toBeNull();
  });
  it('splits base64 images from array or comma string', () => {
    const a = jpeg.toString('base64');
    const b = png.toString('base64');
    expect(splitBase64Images([a, b])).toEqual([a, b]);
    expect(splitBase64Images(`${a},${b}`)).toEqual([a, b]);
    expect(splitBase64Images(`data:image/jpeg;base64,${a.slice(0, 4)}\n${a.slice(4)}, data:image/png;base64,${b}`)).toEqual([a, b]);
    expect(splitBase64Images('')).toEqual([]);
    expect(splitBase64Images('null')).toEqual([]);
    expect(splitBase64Images(undefined)).toEqual([]);
    expect(isBase64(a)).toBe(true);
    expect(isBase64('ab cd')).toBe(false);
  });
});

describe('misc', () => {
  it('cleanString treats empty/null strings as absent', () => {
    expect(cleanString('', 10)).toBeUndefined();
    expect(cleanString(' null ', 10)).toBeUndefined();
    expect(cleanString(5, 10)).toBeUndefined();
    expect(cleanString(' hi ', 10)).toBe('hi');
    expect(cleanString('abcdef', 3)).toBe('abc');
  });
  it('dateStamp uses Vienna time', () => {
    expect(dateStamp(new Date('2026-03-01T23:30:00Z'))).toBe('2026-03-02');
  });
  it('slugifies label ids', () => {
    expect(slugifyLabelId('Österreichische Küche')).toBe('osterreichische-kuche');
    expect(slugifyLabelId('!!!')).toBeNull();
  });
  it('applies label changes keeping removed/manual bookkeeping', () => {
    expect(applyLabelChange({ labels: ['a', 'b'], removedLabels: ['c'], manualLabels: ['b'] }, ['a', 'c', 'd'])).toEqual({
      labels: ['a', 'c', 'd'], removedLabels: ['b'], manualLabels: ['c', 'd'],
    });
  });
  it('escapes html', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });
  it('stableStringify ignores key order', () => {
    expect(stableStringify({ a: 1, b: { c: [1, { d: 2, e: 3 }] } })).toBe(stableStringify({ b: { c: [1, { e: 3, d: 2 }] }, a: 1 }));
  });
  it('mapLimit preserves order', async () => {
    expect(await mapLimit([3, 1, 2], 2, async (x) => x * 2)).toEqual([6, 2, 4]);
  });
});

describe('nutrition persistence guard', () => {
  const emptyPer = { kcal: null, protein: null, carbs: null, sugar: null, fat: null, saturatedFat: null, fiber: null, salt: null };
  const filledNutrition = { perServing: { ...emptyPer, kcal: 420, protein: 12 }, source: 'manual' as const, updatedAt: new Date() };

  it('detects whether nutrition has any non-null nutrient', () => {
    expect(hasNutritionValues(null)).toBe(false);
    expect(hasNutritionValues(undefined)).toBe(false);
    expect(hasNutritionValues({ perServing: emptyPer })).toBe(false);
    expect(hasNutritionValues(filledNutrition)).toBe(true);
  });

  it('allows any family member to persist missing nutrition on a family recipe without overwriting existing values', () => {
    expect(shouldPersistRecipeNutrition({ visibility: 'family', addedBy: 'author', deletedAt: null, nutrition: null }, 'other-member')).toBe('persist');
    expect(shouldPersistRecipeNutrition({ addedBy: 'author', deletedAt: null, nutrition: null }, 'other-member')).toBe('persist');
    expect(shouldPersistRecipeNutrition({ visibility: 'family', addedBy: 'author', deletedAt: null, nutrition: filledNutrition }, 'other-member')).toBe('already-set');
  });

  it('blocks private recipes belonging to someone else and deleted/missing recipes', () => {
    expect(shouldPersistRecipeNutrition(null, 'other-member')).toBe('not-found');
    expect(shouldPersistRecipeNutrition({ visibility: 'family', addedBy: 'author', deletedAt: new Date(), nutrition: null }, 'other-member')).toBe('not-found');
    expect(shouldPersistRecipeNutrition({ visibility: 'private', addedBy: 'author', deletedAt: null, nutrition: null }, 'other-member')).toBe('not-found');
    expect(shouldPersistRecipeNutrition({ visibility: 'private', addedBy: 'author', deletedAt: null, nutrition: null }, 'author')).toBe('persist');
  });
});
