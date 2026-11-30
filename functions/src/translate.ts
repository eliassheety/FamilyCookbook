// On-demand recipe translation for the edit screen.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { ANTHROPIC_API_KEY } from './lib/config';
import { requireMember } from './lib/auth';
import { requireAiQuota } from './lib/aiQuota';
import { translateRecipeText } from './ai';
import type { RecipeText, SourceLang } from '@shared/types';

const LANGS: SourceLang[] = ['de', 'en', 'ar', 'ar-Latn', 'other'];

export const translateRecipe = onCall({ invoker: "public", secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 120 }, async (req) => {
  const caller = await requireMember(req);
  const d = (req.data ?? {}) as { text?: RecipeText; from?: SourceLang };
  if (!d.text || typeof d.text !== 'object' || typeof d.text.title !== 'string' || !Array.isArray(d.text.ingredients) || !Array.isArray(d.text.steps)) {
    throw new HttpsError('invalid-argument', 'Invalid text');
  }
  if (JSON.stringify(d.text).length > 100_000) throw new HttpsError('invalid-argument', 'Text too long');
  await requireAiQuota(caller.uid);
  const from = LANGS.includes(d.from as SourceLang) ? (d.from as SourceLang) : 'other';
  return translateRecipeText(d.text, from);
});
