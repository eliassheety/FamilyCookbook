// Per-user daily AI usage counter: aiUsage/{uid}_{YYYY-MM-DD} (Vienna date). Functions-only collection.
import { HttpsError } from 'firebase-functions/v2/https';
import { db, FieldValue } from './firebase';
import { aiUsageDocId } from './util';

export const AI_DAILY_LIMIT = 60;
export const AI_LIMIT_MESSAGE =
  'Daily AI limit reached (60 imports/translations per day) — please try again tomorrow or enter the recipe manually.';

/** Counts one AI call for `uid`. Returns false (and counts nothing) when today's limit is used up. */
export async function consumeAiQuota(uid: string, now = new Date()): Promise<boolean> {
  const ref = db.doc(`aiUsage/${aiUsageDocId(uid, now)}`);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const count = Number(s.get('count') ?? 0);
    if (count >= AI_DAILY_LIMIT) return false;
    tx.set(ref, { uid, count: count + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return true;
  });
}

/** For callables: throws resource-exhausted when the limit is reached. */
export async function requireAiQuota(uid: string): Promise<void> {
  if (!(await consumeAiQuota(uid))) throw new HttpsError('resource-exhausted', AI_LIMIT_MESSAGE);
}
