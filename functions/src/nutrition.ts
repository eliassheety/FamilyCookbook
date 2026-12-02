// Nutrition estimate for the editor ("Berechnen") and for any member viewing a recipe without nutrition.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { ANTHROPIC_API_KEY } from './lib/config';
import { requireMember, reqDocId } from './lib/auth';
import { requireAiQuota } from './lib/aiQuota';
import { db, FieldValue } from './lib/firebase';
import { hasNutritionValues, shouldPersistRecipeNutrition } from './lib/util';
import { estimateNutritionFor } from './ai';
import type { Callables, NutritionEstimate, Recipe, RecipeText } from '@shared/types';

export const estimateNutrition = onCall({ invoker: 'public', secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 120 }, async (req): Promise<Callables['estimateNutrition']['res']> => {
  const caller = await requireMember(req);
  const d = (req.data ?? {}) as { text?: RecipeText; servings?: unknown; recipeId?: unknown };
  if (!d.text || typeof d.text !== 'object' || !Array.isArray(d.text.ingredients)) throw new HttpsError('invalid-argument', 'Invalid text');
  if (!d.text.ingredients.some((i) => i && typeof i.name === 'string' && i.name.trim())) throw new HttpsError('invalid-argument', 'No ingredients');
  if (JSON.stringify(d.text).length > 60_000) throw new HttpsError('invalid-argument', 'Text too long');
  const servings = typeof d.servings === 'number' && d.servings > 0 && d.servings < 1000 ? d.servings : null;
  const recipeId = d.recipeId !== undefined && d.recipeId !== null && d.recipeId !== '' ? reqDocId(d.recipeId, 'recipeId') : null;

  // Verify the recipe exists and is visible to the caller BEFORE spending AI quota.
  if (recipeId) {
    const snap = await db.doc(`recipes/${recipeId}`).get();
    const cur = snap.exists ? (snap.data() as Recipe) : null;
    if (shouldPersistRecipeNutrition(cur, caller.uid) === 'not-found') {
      throw new HttpsError('not-found', 'Recipe not found');
    }
  }

  const key = process.env.ANTHROPIC_API_KEY ?? '';
  if (!key || key === 'unset') throw new HttpsError('failed-precondition', 'AI key not configured yet — an admin needs to add ANTHROPIC_API_KEY (see docs/SETUP.md).');
  await requireAiQuota(caller.uid);

  let res: NutritionEstimate;
  try {
    res = await estimateNutritionFor({ title: typeof d.text.title === 'string' ? d.text.title : '', ingredients: d.text.ingredients, steps: [] }, servings);
  } catch (e) {
    logger.error('estimateNutrition failed', { error: String(e) });
    throw new HttpsError('unavailable', 'The nutrition estimate failed — please try again in a moment.');
  }

  // Persist on the recipe when requested so everyone in the family sees it without calculating again.
  // Never overwrites existing nutrition (author's manual values or an earlier estimate win).
  if (recipeId && hasNutritionValues({ perServing: res.perServing })) {
    const ref = db.doc(`recipes/${recipeId}`);
    try {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const cur = snap.exists ? (snap.data() as Recipe) : null;
        if (shouldPersistRecipeNutrition(cur, caller.uid) !== 'persist') return;
        tx.update(ref, {
          nutrition: {
            perServing: res.perServing,
            source: 'ai',
            servings: res.servings,
            confidence: res.confidence,
            updatedAt: FieldValue.serverTimestamp(),
          },
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: 'system',
        });
      });
    } catch (e) {
      // Non-fatal: still return the freshly calculated estimate to the caller.
      logger.warn('Failed to persist estimated nutrition on recipe', { recipeId, error: String(e) });
    }
  }

  return res;
});
