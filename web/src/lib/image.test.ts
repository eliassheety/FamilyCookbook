import { describe, expect, it } from 'vitest';
import { cardImagePath } from './image';

describe('cardImagePath', () => {
  it('prefers the thumbnail made from the current main image', () => {
    expect(cardImagePath({ mainImage: 'recipes/r/main.jpg', thumbImage: 'recipes/r/thumb.jpg', thumbFor: 'recipes/r/main.jpg' })).toBe('recipes/r/thumb.jpg');
  });
  it('falls back to mainImage when there is no thumb yet or it is outdated', () => {
    expect(cardImagePath({ mainImage: 'recipes/r/main.jpg' })).toBe('recipes/r/main.jpg');
    expect(cardImagePath({ mainImage: 'recipes/r/main.jpg', thumbImage: null, thumbFor: 'recipes/r/main.jpg' })).toBe('recipes/r/main.jpg');
    expect(cardImagePath({ mainImage: 'comments/r/c/0.jpg', thumbImage: 'recipes/r/thumb.jpg', thumbFor: 'recipes/r/main.jpg' })).toBe('comments/r/c/0.jpg');
  });
  it('null without a main image (illustration), even if a stale thumb is still set', () => {
    expect(cardImagePath({ mainImage: null, thumbImage: 'recipes/r/thumb.jpg', thumbFor: 'recipes/r/main.jpg' })).toBeNull();
    expect(cardImagePath({})).toBeNull();
  });
});
