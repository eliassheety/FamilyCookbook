import { describe, expect, it } from 'vitest';
import { removedRecipeAudio } from '../src/recipes';

describe('removedRecipeAudio', () => {
  it('returns only recipes/{id}/audio/ paths removed between snapshots', () => {
    expect(
      removedRecipeAudio(
        'r1',
        ['recipes/r1/audio/a.webm', 'recipes/r1/audio/b.m4a', 'recipes/other/audio/x.webm', 'recipes/r1/audio/..', 'uploads/u1/d1/audio-0.webm'],
        ['recipes/r1/audio/b.m4a', 'recipes/r1/audio/c.ogg'],
      ),
    ).toEqual(['recipes/r1/audio/a.webm']);
  });

  it('handles missing or non-array fields safely', () => {
    expect(removedRecipeAudio('r1', undefined, undefined)).toEqual([]);
    expect(removedRecipeAudio('r1', ['recipes/r1/audio/a.webm'], undefined)).toEqual(['recipes/r1/audio/a.webm']);
  });
});
