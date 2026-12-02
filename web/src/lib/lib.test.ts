import { describe, expect, it } from 'vitest';
import { normalizeForSearch, recipeHaystack, matchesQuery, tokenize } from './search';
import { scaleAmount, formatAmount, servingsFactor } from './scale';
import { filterRecipes, type RecipeWithId } from './filter';
import { extractMentions, findMentionQuery, insertMention, splitMentions } from './mentions';
import { getTextField, setTextField, replaceInField } from './fieldPath';
import { diffLines } from './diff';
import type { RecipeText } from '@shared/types';

describe('search normalization', () => {
  it('folds German diacritics and ß', () => {
    expect(normalizeForSearch('Grießnockerl Käse')).toBe('griessnockerl kase');
  });
  it('strips Arabic tashkeel and tatweel', () => {
    expect(normalizeForSearch('كِبّـــة')).toBe('كبه');
  });
  it('unifies alef, yeh and teh marbuta variants', () => {
    expect(normalizeForSearch('أرز')).toBe(normalizeForSearch('ارز'));
    expect(normalizeForSearch('حلوى')).toBe('حلوي');
    expect(normalizeForSearch('تبولة')).toBe(normalizeForSearch('تبوله'));
  });
  it('matches across translations', () => {
    const r = {
      text: {
        original: { title: 'تبولة', ingredients: [{ amount: 1, unit: null, name: 'بقدونس' }], steps: [] },
        de: { title: 'Taboulé', ingredients: [{ amount: 1, unit: null, name: 'Petersilie' }], steps: [] },
      },
    };
    const h = recipeHaystack(r);
    expect(matchesQuery(h, tokenize('tabou'))).toBe(true);
    expect(matchesQuery(h, tokenize('PETERSILIE'))).toBe(true);
    expect(matchesQuery(h, tokenize('تبولِه'))).toBe(true);
    expect(matchesQuery(h, tokenize('Knödel'))).toBe(false);
  });
});

describe('servings scaling', () => {
  it('computes factor safely', () => {
    expect(servingsFactor(4, 8)).toBe(2);
    expect(servingsFactor(null, 8)).toBe(1);
  });
  it('rounds to sensible kitchen amounts', () => {
    expect(scaleAmount(250, 1.5)).toBe(375);
    expect(scaleAmount(333, 2)).toBe(665);
    expect(scaleAmount(12.4, 1)).toBe(12.4); // unscaled amounts are shown as stored
    expect(scaleAmount(4 / 3, 1)).toBe(1.333);
    expect(scaleAmount(4 / 3, 2)).toBe(2.667); // thirds stay thirds
    expect(scaleAmount(1, 0.5)).toBe(0.5);
    expect(scaleAmount(3, 0.5)).toBe(1.5);
    expect(scaleAmount(null, 2)).toBeNull();
  });
  it('formats fractions for spoons but not grams', () => {
    expect(formatAmount(0.5, 'tsp', 'de')).toBe('½');
    expect(formatAmount(1.75, 'cup', 'en')).toBe('1\u202f¾');
    expect(formatAmount(0.5, 'kg', 'de')).toBe('0,5');
  });
});

describe('label filtering', () => {
  const base = {
    originalLanguage: 'de', removedLabels: [], manualLabels: [], source: { type: 'manual' }, addedBy: 'u1', addedByName: 'A',
    originalImages: [], flags: [], cookedCount: 0, commentCount: 0, createdAt: new Date(), updatedAt: new Date(), version: 1,
  } as const;
  const mk = (id: string, labels: string[], extra: Partial<RecipeWithId> = {}): RecipeWithId =>
    ({ ...base, id, labels, text: { original: { title: id, ingredients: [], steps: [] } }, ...extra }) as RecipeWithId;
  const all = [
    mk('Sachertorte', ['sweets', 'austrian']),
    mk('Apfelstrudel', ['sweets', 'austrian', 'airfryer']),
    mk('Maamoul', ['sweets', 'lebanese'], { addedBy: 'u2' }),
    mk('Gelöscht', ['sweets'], { deletedAt: new Date() }),
  ];
  it('combines labels with AND', () => {
    expect(filterRecipes(all, { query: '', labels: ['sweets', 'austrian', 'airfryer'] }).map((r) => r.id)).toEqual(['Apfelstrudel']);
  });
  it('hides deleted and filters by author and favorites', () => {
    expect(filterRecipes(all, { query: '', labels: ['sweets'] })).toHaveLength(3);
    expect(filterRecipes(all, { query: '', labels: [], author: 'u2' }).map((r) => r.id)).toEqual(['Maamoul']);
    expect(filterRecipes(all, { query: '', labels: [], favoritesOnly: true, favoriteIds: new Set(['Sachertorte']) })).toHaveLength(1);
  });
  it('combines search and labels', () => {
    expect(filterRecipes(all, { query: 'strudel', labels: ['austrian'] })).toHaveLength(1);
  });
});

describe('mentions', () => {
  const people = [
    { uid: 'a', name: 'Oma' },
    { uid: 'b', name: 'Oma Hilde' },
    { uid: 'c', name: 'سارة' },
  ];
  it('detects an @query at the caret', () => {
    expect(findMentionQuery('Hallo @Om', 9)).toEqual({ start: 6, query: 'Om' });
    expect(findMentionQuery('mail a@b.de', 11)).toBeNull();
  });
  it('inserts a mention', () => {
    expect(insertMention('Hi @Om!', 3, 6, 'Oma Hilde')).toEqual({ text: 'Hi @Oma Hilde !', caret: 14 });
  });
  it('extracts uids, preferring the longest name', () => {
    expect(extractMentions('Danke @Oma Hilde!', people)).toEqual(['b']);
    expect(extractMentions('@Oma und @سارة', people).sort()).toEqual(['a', 'c']);
    expect(extractMentions('@Omama', people)).toEqual([]);
  });
  it('splits text for rendering', () => {
    expect(splitMentions('hi @Oma!', ['Oma'])).toEqual([
      { text: 'hi ', mention: false },
      { text: '@Oma', mention: true },
      { text: '!', mention: false },
    ]);
  });
});

describe('field paths', () => {
  const t: RecipeText = { title: 'Kibbe', ingredients: [{ amount: 1, unit: 'kase', name: 'burghul' }], steps: ['a', 'b'] };
  it('reads and writes nested fields immutably', () => {
    expect(getTextField(t, 'ingredients[0].name')).toBe('burghul');
    const next = setTextField(t, 'steps[1]', 'c');
    expect(next.steps).toEqual(['a', 'c']);
    expect(t.steps).toEqual(['a', 'b']);
    expect(replaceInField(t, 'ingredients[0].name', 'burghul', 'bulgur').ingredients[0].name).toBe('bulgur');
    expect(replaceInField(t, 'ingredients[0].amount', '1', '1/2').ingredients[0].amount).toBe(0.5);
    expect(replaceInField(t, 'ingredients[0].amount', '1', '2-3').ingredients[0]).toMatchObject({ amount: 2, amountMax: 3 });
    expect(replaceInField(t, 'ingredients[0].unit', 'kase', 'EL').ingredients[0].unit).toBe('tbsp');
    expect(setTextField(t, 'nope[3]', 'x')).toBe(t);
  });
});

describe('flag repair and remapping', async () => {
  const { repairFlags, remapFlagsOnMove, remapFlagsOnRemove } = await import('@shared/flags');
  const recipe: RecipeText = {
    title: 'Nusstorte',
    ingredients: [
      { amount: 10, unit: 'dkg', name: 'Nüsse' },
      { amount: 10, unit: 'dkg', name: 'Zucker' },
      { amount: 1, unit: 'pc', name: 'Dotter' },
      { amount: 5, unit: 'dkg', name: 'Zucker' },
    ],
    steps: ['Alles mischen', 'Backen'],
  };

  it('relocates mismatched flags to the nearest matching ingredient', () => {
    const out = repairFlags(
      [
        { field: 'ingredients[2].name', text: 'Nüsse', reason: 'kind unclear' },
        { field: 'ingredients[2].name', text: 'Zucker', reason: 'brown or white' }, // closer to [1] or [3], distance 1 → [1]
        { field: 'ingredients[4].name', text: 'Zucker', reason: 'frosting sugar' }, // closer to [3]
      ],
      recipe,
    );
    expect(out.map((f) => f.field)).toEqual(['ingredients[0].name', 'ingredients[1].name', 'ingredients[3].name']);
  });

  it('keeps flags aligned when moving or removing rows', () => {
    const flags = [
      { field: 'ingredients[0].name', text: 'Nüsse', reason: 'r' },
      { field: 'ingredients[2].amount', text: '1', reason: 'r' },
      { field: 'steps[1]', text: 'Backen', reason: 'r' },
    ];
    expect(remapFlagsOnMove(flags, 'ingredients', 0, 1).map((f) => f.field)).toEqual([
      'ingredients[1].name',
      'ingredients[2].amount',
      'steps[1]',
    ]);
    expect(remapFlagsOnRemove(flags, 'ingredients', 0).map((f) => f.field)).toEqual([
      'ingredients[1].amount',
      'steps[1]',
    ]);
  });
});

describe('recipe language selection', async () => {
  const { availableRecipeLangs, pickRecipeLang } = await import('./recipeText');
  const txt = (title: string): RecipeText => ({ title, ingredients: [], steps: [] });

  it('lists all available languages in DE/EN/AR order and honours explicit overrides', () => {
    const r = {
      originalLanguage: 'de' as const,
      text: { original: txt('Topfenpalatschinken'), en: txt('Curd crepes'), ar: txt('كريب بالجبنة') },
    };
    expect(availableRecipeLangs(r)).toEqual(['de', 'en', 'ar']);
    expect(pickRecipeLang(r, 'de', null)).toMatchObject({ choice: 'de', isOriginal: true, textLang: 'de' });
    expect(pickRecipeLang(r, 'de', 'ar')).toMatchObject({ choice: 'ar', isOriginal: false, textLang: 'ar', text: { title: 'كريب بالجبنة' } });
    expect(pickRecipeLang(r, 'en', 'de')).toMatchObject({ choice: 'de', isOriginal: true, textLang: 'de', text: { title: 'Topfenpalatschinken' } });
  });

  it('includes an explicit Original choice for Arabizi or other-language recipes', () => {
    const r = {
      originalLanguage: 'ar-Latn' as const,
      text: { original: txt('Mjadra'), de: txt('Linsenreis'), en: txt('Lentil rice'), ar: txt('مجدرة') },
    };
    expect(availableRecipeLangs(r)).toEqual(['original', 'de', 'en', 'ar']);
    expect(pickRecipeLang(r, 'de', null)).toMatchObject({ choice: 'de', isOriginal: false, textLang: 'de' });
    expect(pickRecipeLang(r, 'de', 'original')).toMatchObject({ choice: 'original', isOriginal: true, textLang: 'ar-Latn' });
  });
});

describe('pwa auto-reload safety', async () => {
  const { isSafeToAutoReload } = await import('./pwaUpdate');
  it('allows reload on browsing screens and defers while editing or typing', () => {
    expect(isSafeToAutoReload('/', 'BODY')).toBe(true);
    expect(isSafeToAutoReload('/r/topfenpalatschinken', null)).toBe(true);
    expect(isSafeToAutoReload('/drafts', 'BODY')).toBe(true);
    expect(isSafeToAutoReload('/r/topfenpalatschinken/edit', 'BODY')).toBe(false);
    expect(isSafeToAutoReload('/drafts/abc123', 'BODY')).toBe(false);
    expect(isSafeToAutoReload('/import', 'BODY')).toBe(false);
    expect(isSafeToAutoReload('/new', 'BODY')).toBe(false);
    expect(isSafeToAutoReload('/', 'INPUT')).toBe(false);
    expect(isSafeToAutoReload('/r/x', 'TEXTAREA')).toBe(false);
  });
});

describe('platform detection for install guide', async () => {
  const { detectPlatform } = await import('./install');
  it('detects iOS Safari, iOS non-Safari, iPadOS desktop UA, Android, and Desktop', () => {
    expect(detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', 5)).toEqual({
      os: 'ios',
      isSafari: true,
      isInApp: false,
    });
    expect(detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1', 5)).toEqual({
      os: 'ios',
      isSafari: false,
      isInApp: false,
    });
    expect(detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Instagram 350.0', 5)).toEqual({
      os: 'ios',
      isSafari: false,
      isInApp: true,
    });
    // iPadOS requesting desktop site
    expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', 5)).toEqual({
      os: 'ios',
      isSafari: true,
      isInApp: false,
    });
    expect(detectPlatform('Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36', 5)).toEqual({
      os: 'android',
      isSafari: false,
      isInApp: false,
    });
    expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 0)).toEqual({
      os: 'desktop',
      isSafari: false,
      isInApp: false,
    });
  });
});

describe('diff', () => {
  it('marks additions and removals', () => {
    expect(diffLines(['a', 'b', 'c'], ['a', 'c', 'd'])).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'del', text: 'b' },
      { kind: 'same', text: 'c' },
      { kind: 'add', text: 'd' },
    ]);
  });
});

describe('privateRecipesOf', async () => {
  const { privateRecipesOf } = await import('./privateCookbook');
  it('keeps only live private recipes owned by the user, newest first', () => {
    const items = [
      { id: 'old-priv', visibility: 'private' as const, addedBy: 'u1', deletedAt: null, createdAt: new Date('2026-01-01') },
      { id: 'new-priv', visibility: 'private' as const, addedBy: 'u1', deletedAt: null, createdAt: new Date('2026-06-01') },
      { id: 'trashed', visibility: 'private' as const, addedBy: 'u1', deletedAt: new Date('2026-06-02'), createdAt: new Date('2026-06-02') },
      { id: 'family', visibility: 'family' as const, addedBy: 'u1', deletedAt: null, createdAt: new Date('2026-07-01') },
      { id: 'legacy', visibility: undefined, addedBy: 'u1', deletedAt: null, createdAt: new Date('2026-07-02') },
      { id: 'other-user', visibility: 'private' as const, addedBy: 'u2', deletedAt: null, createdAt: new Date('2026-08-01') },
    ];
    expect(privateRecipesOf(items, 'u1').map((r) => r.id)).toEqual(['new-priv', 'old-priv']);
    expect(privateRecipesOf(items, 'u3')).toEqual([]);
  });
});

describe('voice helpers', async () => {
  const { formatDuration, normalizeUploadAudioType, speechLocaleFor } = await import('./voice');
  it('formats durations as MM:SS and picks Lebanese/Austrian/US speech locales', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(75)).toBe('01:15');
    expect(formatDuration(605)).toBe('10:05');
    expect(speechLocaleFor('ar')).toBe('ar-LB');
    expect(speechLocaleFor('de')).toBe('de-AT');
    expect(speechLocaleFor('en')).toBe('en-US');
  });

  it('normalises recorded blobs and WhatsApp voice notes for storage.rules', () => {
    expect(normalizeUploadAudioType(new Blob([], { type: 'audio/webm;codecs=opus' }))).toEqual({ contentType: 'audio/webm', ext: 'webm' });
    expect(normalizeUploadAudioType(new Blob([], { type: 'audio/mp4; codecs=mp4a.40.2' }))).toEqual({ contentType: 'audio/mp4', ext: 'm4a' });
    expect(normalizeUploadAudioType(new Blob([], { type: 'audio/opus' }))).toEqual({ contentType: 'audio/ogg', ext: 'ogg' });
    expect(normalizeUploadAudioType(new Blob([], { type: '' }), 'PTT-20261202-WA0001.opus')).toEqual({ contentType: 'audio/ogg', ext: 'ogg' });
    expect(normalizeUploadAudioType(new Blob([], { type: 'text/plain' }), 'notes.txt')).toBeNull();
  });
});

