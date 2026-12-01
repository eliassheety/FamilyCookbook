// On-demand recipe translation: edit screen ("Neu übersetzen"), manual recipes after saving and
// the "Translate now" button on the recipe page (web autoTranslateRecipe → this callable → translateRecipeText).
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { ANTHROPIC_API_KEY } from './lib/config';
import { requireMember } from './lib/auth';
import { requireAiQuota } from './lib/aiQuota';
import { aiHttpsError, aiKeyConfigured } from './lib/aiErrors';
import { translateRecipeText } from './ai';
import type { RecipeText, SourceLang } from '@shared/types';

const LANGS: SourceLang[] = ['de', 'en', 'ar', 'ar-Latn', 'other'];

/** Request check (pure, unit-tested): a RecipeText with a title string and ingredient/step arrays. */
export function validTranslateText(t: unknown): t is RecipeText {
  const x = t as RecipeText | undefined;
  return !!x && typeof x === 'object' && typeof x.title === 'string' && Array.isArray(x.ingredients) && Array.isArray(x.steps);
}

export const translateRecipe = onCall({ invoker: 'public', secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 120 }, async (req) => {
  const caller = await requireMember(req);
  const d = (req.data ?? {}) as { text?: RecipeText; from?: SourceLang };
  if (!validTranslateText(d.text)) throw new HttpsError('invalid-argument', 'Invalid text', { reason: 'rejected' });
  if (!d.text.title.trim() && !d.text.ingredients.length && !d.text.steps.length) throw new HttpsError('invalid-argument', 'Nothing to translate', { reason: 'rejected' });
  if (JSON.stringify(d.text).length > 100_000) throw new HttpsError('invalid-argument', 'Text too long', { reason: 'rejected' });
  if (!aiKeyConfigured()) throw aiHttpsError(new Error('ANTHROPIC_API_KEY missing'));
  await requireAiQuota(caller.uid);
  const from = LANGS.includes(d.from as SourceLang) ? (d.from as SourceLang) : 'other';
  try {
    return await translateRecipeText(d.text, from);
  } catch (e) {
    logger.error('translateRecipe failed', { from, error: String(e), status: (e as { status?: number })?.status });
    throw aiHttpsError(e);
  }
});
