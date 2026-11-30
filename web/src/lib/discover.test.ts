import { describe, expect, it } from 'vitest';
import {
  daysAgo,
  easterSunday,
  facetCounts,
  isUnseen,
  keyLabels,
  matchLabels,
  newRecipes,
  oftenCooked,
  relatedLabels,
  seasonalLabelIds,
  suggestQuickFilters,
  timeOfDayLabelIds,
} from './discover';
import { addSeen, parseSeen } from './seen';
import { countLines } from './useLineClamp';
import { DEFAULT_LABELS } from '@shared/labels.seed';

const labels = DEFAULT_LABELS.map((l) => ({ ...l, status: 'active' as const }));
const labelById = new Map(labels.map((l) => [l.id, l]));
const NOW = new Date(2026, 10, 30, 18, 0); // Mon 30 Nov 2026, 18:00
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000);

function r(id: string, labelIds: string[], days = 30, extra: Partial<{ addedBy: string; cookedCount: number; deletedAt: Date | null }> = {}) {
  return { id, labels: labelIds, createdAt: ago(days), addedBy: 'oma', cookedCount: 0, deletedAt: null, ...extra };
}

const book = [
  r('kipferl', ['cookies', 'sweets', 'austrian', 'christmas'], 2, { cookedCount: 3 }),
  r('tabbouleh', ['salad', 'lebanese', 'vegan', 'vegetarian', 'quick'], 5, { cookedCount: 5, addedBy: 'sara' }),
  r('schnitzel', ['main-course', 'austrian', 'meat', 'kids-favourite'], 40, { cookedCount: 7 }),
  r('adas', ['soup', 'lebanese', 'ramadan', 'winter', 'vegan'], 90, { cookedCount: 4 }),
  r('lebkuchen', ['cookies', 'christmas', 'german'], 20),
  r('chicken', ['main-course', 'chicken', 'quick', 'weekday'], 3, { addedBy: 'me' }),
  r('trashed', ['christmas'], 1, { deletedAt: new Date() }),
];

describe('what is new', () => {
  it('lists the last 14 days, newest first, without trashed recipes', () => {
    expect(newRecipes(book, NOW).map((x) => x.id)).toEqual(['kipferl', 'chicken', 'tabbouleh']);
  });
  it('treats own and opened recipes as seen', () => {
    const seen = new Set(['tabbouleh']);
    expect(isUnseen(book[0], seen, 'me', NOW)).toBe(true);
    expect(isUnseen(book[1], seen, 'me', NOW)).toBe(false); // opened
    expect(isUnseen(book[5], seen, 'me', NOW)).toBe(false); // own
    expect(isUnseen(book[2], seen, 'me', NOW)).toBe(false); // too old
  });
  it('counts calendar days', () => {
    expect(daysAgo(new Date(2026, 10, 30, 1), NOW)).toBe(0);
    expect(daysAgo(new Date(2026, 10, 29, 23), NOW)).toBe(1);
    expect(daysAgo({ seconds: ago(5).getTime() / 1000, nanoseconds: 0 }, NOW)).toBe(5);
  });
  it('ranks often cooked dishes', () => {
    expect(oftenCooked(book).map((x) => x.id)).toEqual(['schnitzel', 'tabbouleh', 'adas', 'kipferl']);
  });
});

describe('seen list', () => {
  it('parses defensively', () => {
    expect(parseSeen(null)).toEqual([]);
    expect(parseSeen('nope')).toEqual([]);
    expect(parseSeen('["a",1,"b"]')).toEqual(['a', 'b']);
  });
  it('moves re-opened ids to the end and caps the size', () => {
    expect(addSeen(['a', 'b', 'c'], 'a')).toEqual(['b', 'c', 'a']);
    expect(addSeen(['a', 'b', 'c'], 'd', 3)).toEqual(['b', 'c', 'd']);
  });
});

describe('season & occasion', () => {
  it('computes Easter Sunday', () => {
    expect(easterSunday(2026).toDateString()).toBe(new Date(2026, 3, 5).toDateString());
    expect(easterSunday(2027).toDateString()).toBe(new Date(2027, 2, 28).toDateString());
  });
  it('knows Advent and winter', () => {
    const s = seasonalLabelIds(new Date(2026, 11, 10));
    expect(s.slice(0, 1)).toEqual(['christmas']);
    expect(s).toContain('winter');
    expect(seasonalLabelIds(new Date(2026, 10, 1))).not.toContain('christmas');
  });
  it('detects Ramadan and Eid from the Hijri calendar', () => {
    expect(seasonalLabelIds(new Date(2026, 2, 1))).toContain('ramadan'); // Ramadan 1447 ≈ 18 Feb – 19 Mar 2026
    expect(seasonalLabelIds(new Date(2026, 2, 1))[0]).toBe('ramadan');
    expect(seasonalLabelIds(new Date(2026, 2, 20))).toContain('eid');
    expect(seasonalLabelIds(new Date(2026, 6, 1))).not.toContain('ramadan');
  });
  it('knows Easter and summer', () => {
    expect(seasonalLabelIds(new Date(2026, 2, 25))).toContain('easter');
    expect(seasonalLabelIds(new Date(2026, 6, 15))).toEqual(expect.arrayContaining(['summer', 'grill']));
  });
  it('maps time of day', () => {
    expect(timeOfDayLabelIds(new Date(2026, 10, 30, 7))).toEqual(['breakfast']);
    expect(timeOfDayLabelIds(new Date(2026, 10, 30, 18))).toEqual(['weekday', 'quick']); // Monday evening
    expect(timeOfDayLabelIds(new Date(2026, 10, 28, 18))).toContain('elaborate'); // Saturday
  });
});

describe('label suggestions', () => {
  const live = book.filter((x) => !x.deletedAt);
  it('puts context first, then popular labels, never zero-result ones', () => {
    const s = suggestQuickFilters({ results: live, labelById, now: NOW, max: 5 });
    expect(s[0]).toMatchObject({ id: 'christmas', reason: 'season', count: 2 });
    expect(s.find((x) => x.reason === 'time')?.id).toBe('weekday');
    expect(s.every((x) => x.count > 0)).toBe(true);
    expect(s).toHaveLength(5);
  });
  it('skips active labels and ones every result has', () => {
    const only = live.filter((x) => x.labels.includes('cookies'));
    const s = suggestQuickFilters({ results: only, labelById, now: NOW, active: ['cookies'] });
    expect(s.map((x) => x.id)).not.toContain('cookies');
    expect(s.map((x) => x.id)).not.toContain('christmas'); // both cookie recipes are Christmas → doesn't narrow
  });
  it('suggests co-occurring labels with live counts (faceting)', () => {
    const lebanese = live.filter((x) => x.labels.includes('lebanese'));
    const rel = relatedLabels(lebanese, labelById, ['lebanese']);
    expect(rel.map((x) => x.id)).not.toContain('vegan'); // both have it
    expect(rel.find((x) => x.id === 'soup')).toMatchObject({ count: 1 });
    expect(rel.map((x) => x.id)).not.toContain('austrian'); // would give 0
  });
  it('suggests nothing that would not narrow a one-recipe cookbook', () => {
    expect(suggestQuickFilters({ results: [live[0]], labelById, now: NOW })).toEqual([]);
  });
  it('counts each label once per recipe', () => {
    expect(facetCounts([{ labels: ['a', 'a', 'b'] }]).get('a')).toBe(1);
  });
  it('matches label names in all three languages', () => {
    const counts = facetCounts(live);
    expect(matchLabels('leban', labels, counts)[0].id).toBe('lebanese');
    expect(matchLabels('libanes', labels, counts)[0].id).toBe('lebanese');
    expect(matchLabels('لبناني', labels, counts)[0].id).toBe('lebanese');
    expect(matchLabels('weihn', labels, counts)[0].id).toBe('christmas');
    expect(matchLabels('suss', labels, counts)[0].id).toBe('sweets'); // Süßes without umlauts
    expect(matchLabels('k', labels, counts)).toEqual([]); // too short
    expect(matchLabels('airfryer', labels, counts)).toEqual([]); // no recipe has it
    expect(matchLabels('leban', labels, counts, ['lebanese'])).toEqual([]);
  });
});

describe('cards', () => {
  it('picks cuisine, then a meaningful diet/effort hint', () => {
    expect(keyLabels(['salad', 'lebanese', 'vegan', 'vegetarian', 'quick'], labelById)).toEqual(['lebanese', 'vegan']);
    expect(keyLabels(['main-course', 'austrian', 'meat', 'kids-favourite'], labelById)).toEqual(['austrian', 'main-course']);
    expect(keyLabels(['cookies', 'christmas'], labelById)).toEqual(['cookies', 'christmas']);
    expect(keyLabels(['unknown'], labelById)).toEqual([]);
  });
});

describe('line clamp', () => {
  it('groups items of one wrapped row despite small vertical offsets', () => {
    expect(countLines([0, 1, 0, 58, 57, 116])).toBe(3);
    expect(countLines([0, 2, 1])).toBe(1);
    expect(countLines([])).toBe(0);
  });
});
