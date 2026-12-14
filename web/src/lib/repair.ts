import type { ExtractedRecipe, Recipe } from '@shared/types';
import type { EditableRecipe } from '../data/api';
import type { RecipeDoc } from '../data/types';

/**
 * Heuristic for recipes that look unstructured (e.g. raw recipe text pasted into the
 * description or notes field, leaving ingredients or steps empty).
 */
export function looksUnstructured(r: Pick<Recipe, 'text'>): boolean {
  const orig = r.text?.original;
  if (!orig) return false;
  const ingCount = orig.ingredients?.filter((i) => i.name.trim()).length ?? 0;
  const stepCount = orig.steps?.filter((s) => s.trim()).length ?? 0;
  if (ingCount > 0 && stepCount > 0) return false;
  const descLen = orig.description?.trim().length ?? 0;
  const notesLen = orig.notes?.trim().length ?? 0;
  return descLen >= 80 || notesLen >= 80;
}

/** Merge an AI-repaired ExtractedRecipe into an EditableRecipe for review in RecipeEditor. */
export function applyRepairedToEditable(recipe: RecipeDoc, repaired: ExtractedRecipe): EditableRecipe {
  return {
    originalLanguage: repaired.originalLanguage,
    text: structuredClone(repaired.text),
    servings: repaired.servings ?? recipe.servings ?? null,
    prepMinutes: repaired.prepMinutes ?? recipe.prepMinutes ?? null,
    cookMinutes: repaired.cookMinutes ?? recipe.cookMinutes ?? null,
    totalMinutes: repaired.totalMinutes ?? recipe.totalMinutes ?? null,
    labels: repaired.labels?.length ? repaired.labels : (recipe.labels ?? []),
    removedLabels: recipe.removedLabels ?? [],
    manualLabels: recipe.manualLabels ?? [],
    source: { ...recipe.source },
    flags: repaired.flags ?? [],
    nutrition: recipe.nutrition ?? null,
  };
}
