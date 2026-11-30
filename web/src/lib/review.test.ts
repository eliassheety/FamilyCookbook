import { describe, expect, it } from 'vitest';
import { slugify } from '../data/api';
import { recipeLines } from './suggestionLines';

describe('review fixes', () => {
  it('slugify caps label ids at 48 chars (rules regex) without a trailing dash', () => {
    const id = slugify('Sehr sehr lange Bezeichnung für eine wirklich ausführliche Kategorie');
    expect(id.length).toBeLessThanOrEqual(48);
    expect(id).toMatch(/^[a-z0-9][a-z0-9-]{0,47}$/);
    expect(id.endsWith('-')).toBe(false);
  });
  it('suggestion diff tolerates incomplete proposals', () => {
    expect(recipeLines(undefined, {}, (x) => x)).toEqual([]);
    const lines = recipeLines({ title: 'X', ingredients: 'nope', steps: 5 } as never, { labels: 'x' as never, source: undefined }, (x) => x);
    expect(lines[0]).toBe('# X');
    expect(lines.at(-1)).toBe('↗ ');
  });
});
