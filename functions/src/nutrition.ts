// Nutrition estimate for the editor ("Berechnen").
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { ANTHROPIC_API_KEY } from './lib/config';
import { requireMember } from './lib/auth';
import { requireAiQuota } from './lib/aiQuota';
import { estimateNutritionFor } from './ai';
import type { Callables, RecipeText } from '@shared/types';

export const estimateNutrition = onCall({ invoker: 'public', secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 120 }, async (req): Promise<Callables['estimateNutrition']['res']> => {
  const caller = await requireMember(req);
  const d = (req.data ?? {}) as { text?: RecipeText; servings?: unknown };
  if (!d.text || typeof d.text !== 'object' || !Array.isArray(d.text.ingredients)) throw new HttpsError('invalid-argument', 'Invalid text');
  if (!d.text.ingredients.some((i) => i && typeof i.name === 'string' && i.name.trim())) throw new HttpsError('invalid-argument', 'No ingredients');
  if (JSON.stringify(d.text).length > 60_000) throw new HttpsError('invalid-argument', 'Text too long');
  const servings = typeof d.servings === 'number' && d.servings > 0 && d.servings < 1000 ? d.servings : null;
  const key = process.env.ANTHROPIC_API_KEY ?? '';
  if (!key || key === 'unset') throw new HttpsError('failed-precondition', 'AI key not configured yet — an admin needs to add ANTHROPIC_API_KEY (see docs/SETUP.md).');
  await requireAiQuota(caller.uid);
  try {
    return await estimateNutritionFor({ title: typeof d.text.title === 'string' ? d.text.title : '', ingredients: d.text.ingredients, steps: [] }, servings);
  } catch (e) {
    logger.error('estimateNutrition failed', { error: String(e) });
    throw new HttpsError('unavailable', 'The nutrition estimate failed — please try again in a moment.');
  }
});
