import type { Recipe } from '@shared/types';
import { tsMs } from './discover';

/** Reserved virtual cookbook ID containing every non-deleted private recipe owned by the signed-in user. */
export const PRIVATE_COLLECTION_ID = 'private';

/** All live recipes only visible to `uid`, sorted newest-first. */
export function privateRecipesOf<T extends Pick<Recipe, 'visibility' | 'addedBy' | 'deletedAt' | 'createdAt'>>(recipes: T[], uid: string): T[] {
  return recipes
    .filter((r) => !r.deletedAt && r.visibility === 'private' && r.addedBy === uid)
    .sort((a, b) => tsMs(b.createdAt) - tsMs(a.createdAt));
}
