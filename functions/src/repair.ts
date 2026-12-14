// On-demand AI recipe cleanup: re-parses an existing messy/unstructured recipe (e.g. raw pasted text
// in description, missing ingredients/steps, wrong language, missing translations) and returns a
// structured ExtractedRecipe for the user to review and save in RecipeEditor (never auto-overwrites).
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import type { ExtractedRecipe, Recipe } from '@shared/types';
import { ANTHROPIC_API_KEY } from './lib/config';
import { db } from './lib/firebase';
import { requireMember, reqDocId } from './lib/auth';
import { requireAiQuota } from './lib/aiQuota';
import { aiHttpsError, aiKeyConfigured } from './lib/aiErrors';
import { isPrivate } from './lib/util';
import { activeLabels } from './drafts';
import { extractRecipe } from './ai';

const REPAIR_NOTE =
  'Clean up and re-structure this existing recipe into a single clean recipe: strip any copied app UI chrome (e.g. "Link a recipe that goes with it", "The screen will stay on while you cook", duplicated ingredient quantities), split raw text into proper ingredients and numbered steps, detect the true originalLanguage, and provide German, English, and Lebanese Arabic versions.';

/** Assemble all existing text of a recipe into plain text for re-extraction (pure, unit-tested). */
export function buildRepairText(r: Pick<Recipe, 'text' | 'servings' | 'prepMinutes' | 'cookMinutes' | 'totalMinutes'>): string {
  const orig = r.text?.original ?? r.text?.de ?? r.text?.en ?? r.text?.ar;
  if (!orig) return '';
  const parts: string[] = [];
  if (orig.title?.trim()) parts.push(orig.title.trim());
  if (orig.description?.trim()) parts.push(orig.description.trim());
  if (r.servings) parts.push(`Servings: ${r.servings}`);
  if (r.prepMinutes) parts.push(`Prep: ${r.prepMinutes} min`);
  if (r.cookMinutes) parts.push(`Cook: ${r.cookMinutes} min`);
  if (r.totalMinutes) parts.push(`Total: ${r.totalMinutes} min`);
  if (orig.ingredients?.length) {
    const lines = orig.ingredients
      .map((i) => {
        const amt = i.amount != null ? (i.amountMax != null ? `${i.amount}-${i.amountMax}` : String(i.amount)) : '';
        const head = [amt, i.unit ?? '', i.name].filter(Boolean).join(' ').trim();
        const extra = i.note ? ` (${i.note})` : '';
        return i.group ? `[${i.group}] ${head}${extra}` : `${head}${extra}`;
      })
      .filter(Boolean);
    if (lines.length) parts.push(`Ingredients:\n${lines.join('\n')}`);
  }
  if (orig.steps?.length) {
    const lines = orig.steps.map((s, idx) => `${idx + 1}. ${s.trim()}`).filter((s) => s.length > 3);
    if (lines.length) parts.push(`Steps:\n${lines.join('\n')}`);
  }
  if (orig.notes?.trim()) parts.push(`Notes:\n${orig.notes.trim()}`);
  return parts.join('\n\n').trim();
}

/** Merge AI-extracted result with existing metadata/labels without clobbering user choices (pure, unit-tested). */
export function mergeRepairedRecipe(
  existing: Pick<Recipe, 'servings' | 'prepMinutes' | 'cookMinutes' | 'totalMinutes' | 'labels' | 'manualLabels' | 'removedLabels'>,
  extracted: ExtractedRecipe,
  activeLabelIds: Set<string>,
): ExtractedRecipe {
  const removed = new Set(existing.removedLabels ?? []);
  const manual = (existing.manualLabels ?? []).filter((id) => activeLabelIds.has(id));
  const aiLabels = (extracted.labels ?? []).filter((id) => activeLabelIds.has(id) && !removed.has(id));
  const prevLabels = (existing.labels ?? []).filter((id) => activeLabelIds.has(id) && !removed.has(id));
  const mergedLabels = [...new Set([...aiLabels, ...manual, ...prevLabels])].slice(0, 15);
  return {
    ...extracted,
    servings: extracted.servings ?? existing.servings ?? null,
    prepMinutes: extracted.prepMinutes ?? existing.prepMinutes ?? null,
    cookMinutes: extracted.cookMinutes ?? existing.cookMinutes ?? null,
    totalMinutes: extracted.totalMinutes ?? existing.totalMinutes ?? null,
    labels: mergedLabels,
  };
}

export const repairRecipe = onCall(
  { invoker: 'public', secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 180, memory: '512MiB' },
  async (req) => {
    const caller = await requireMember(req);
    const recipeId = reqDocId((req.data as { recipeId?: unknown } | undefined)?.recipeId, 'recipeId');
    const snap = await db.doc(`recipes/${recipeId}`).get();
    if (!snap.exists) throw new HttpsError('not-found', 'Recipe not found');
    const recipe = snap.data() as Recipe;
    if (recipe.deletedAt) throw new HttpsError('not-found', 'Recipe not found');

    const canEdit = recipe.addedBy === caller.uid || (caller.member.role === 'admin' && !isPrivate(recipe));
    if (!canEdit) throw new HttpsError('permission-denied', 'Only the recipe author or an admin can tidy up this recipe.');

    const text = buildRepairText(recipe);
    if (text.length < 15) throw new HttpsError('invalid-argument', 'Not enough recipe text to tidy up.', { reason: 'rejected' });
    if (!aiKeyConfigured()) throw aiHttpsError(new Error('ANTHROPIC_API_KEY missing'));
    await requireAiQuota(caller.uid);

    try {
      const labels = await activeLabels();
      const activeIds = new Set(labels.map((l) => l.id));
      const extracted = await extractRecipe(
        {
          text,
          name: recipe.text?.original?.title?.trim() || undefined,
          sourceName: recipe.source?.name?.trim() || undefined,
          note: REPAIR_NOTE,
        },
        {
          labels,
          dialect: 'lebanese',
          loadImage: async () => {
            throw new Error('Image loading is not used for text repair.');
          },
        },
      );
      if (!extracted.isRecipe) {
        throw new HttpsError('invalid-argument', 'Could not extract ingredients or steps from this recipe text.', { reason: 'rejected' });
      }
      const primary = extracted.recipes?.[0] ?? extracted;
      const merged = mergeRepairedRecipe(recipe, primary, activeIds);
      return { ...merged, warnings: extracted.warnings ?? [] };
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      logger.error('repairRecipe failed', { recipeId, error: String(e), status: (e as { status?: number })?.status });
      throw aiHttpsError(e);
    }
  },
);
