// Turns a failed AI callable (translateRecipe, estimateNutrition, reprocessDraft) into a message that says what to do.
// Callables send an HttpsError code and, for AI failures, details.reason (functions/src/lib/aiErrors.ts).

type T = (key: string) => string;

export type AiErrorKind = 'quota' | 'noKey' | 'busy' | 'offline' | 'rejected' | 'generic';

export function aiErrorKind(e: unknown): AiErrorKind {
  const err = e as { code?: string; details?: { reason?: string } | null; message?: string } | undefined;
  const code = (err?.code ?? '').replace(/^functions\//, '');
  const reason = err?.details?.reason;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
  if (code === 'resource-exhausted') return 'quota';
  if (reason === 'no-key' || code === 'failed-precondition') return 'noKey';
  if (reason === 'busy' || code === 'unavailable' || code === 'deadline-exceeded') return 'busy';
  if (reason === 'rejected' || code === 'invalid-argument') return 'rejected';
  return 'generic';
}

export function aiErrorMessage(e: unknown, t: T): string {
  return t(`aiError.${aiErrorKind(e)}`);
}
