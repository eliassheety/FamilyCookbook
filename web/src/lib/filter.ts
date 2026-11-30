import type { Recipe } from '@shared/types';
import { matchesQuery, recipeHaystack, tokenize } from './search';

export type RecipeWithId = Recipe & { id: string };

export interface RecipeFilter {
  query: string;
  labels: string[]; // all must match (AND)
  author?: string | null; // uid
  source?: string | null; // normalized source name
  favoritesOnly?: boolean;
  favoriteIds?: Set<string>;
}

export function sourceKey(r: Pick<Recipe, 'source'>): string | null {
  const s = r.source;
  if (s.name?.trim()) return s.name.trim();
  if (s.author?.trim()) return s.author.trim();
  if (s.url) {
    try {
      return new URL(s.url).hostname.replace(/^www\./, '');
    } catch {
      return null;
    }
  }
  return null;
}

const hayCache = new WeakMap<object, string>();
function hay(r: RecipeWithId): string {
  let h = hayCache.get(r);
  if (h == null) {
    h = recipeHaystack(r);
    hayCache.set(r, h);
  }
  return h;
}

export function filterRecipes(recipes: RecipeWithId[], f: RecipeFilter): RecipeWithId[] {
  const tokens = tokenize(f.query);
  return recipes.filter((r) => {
    if (r.deletedAt) return false;
    if (f.labels.length && !f.labels.every((l) => r.labels.includes(l))) return false;
    if (f.author && r.addedBy !== f.author) return false;
    if (f.source && sourceKey(r) !== f.source) return false;
    if (f.favoritesOnly && !f.favoriteIds?.has(r.id)) return false;
    if (tokens.length && !matchesQuery(hay(r), tokens)) return false;
    return true;
  });
}

/** How many of the given recipes would remain if `labelId` were added to the filter. */
export function labelCounts(recipes: RecipeWithId[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of recipes) for (const l of r.labels) m.set(l, (m.get(l) ?? 0) + 1);
  return m;
}
