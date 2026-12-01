// Label seeding + admin approval of AI-proposed labels (with backfill).
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { ANTHROPIC_API_KEY } from './lib/config';
import { db, FieldValue } from './lib/firebase';
import { requireAdmin, reqBool, reqDocId } from './lib/auth';
import { isPrivate, mapLimit } from './lib/util';
import { assignLabels } from './ai';
import { DEFAULT_LABELS } from '@shared/labels.seed';
import type { Label, Recipe } from '@shared/types';

const BACKFILL_CAP = 500;

export async function seedDefaultLabelsIfEmpty(): Promise<number> {
  const any = await db.collection('labels').limit(1).get();
  if (!any.empty) return 0;
  const writer = db.bulkWriter();
  for (const l of DEFAULT_LABELS) {
    writer.set(db.doc(`labels/${l.id}`), {
      category: l.category, names: l.names, status: 'active', createdAt: FieldValue.serverTimestamp(),
    });
  }
  await writer.close();
  logger.info('Seeded default labels', { count: DEFAULT_LABELS.length });
  return DEFAULT_LABELS.length;
}

export const decideLabel = onCall(
  { invoker: 'public', secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 540, memory: '512MiB' },
  async (req) => {
    await requireAdmin(req);
    const d = (req.data ?? {}) as { labelId?: unknown; approve?: unknown };
    const labelId = reqDocId(d.labelId, 'labelId');
    const approve = reqBool(d.approve, 'approve');
    const ref = db.doc(`labels/${labelId}`);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpsError('not-found', 'Label not found');
    const label = { id: labelId, ...(snap.data() as Label) };

    if (!approve) {
      if (label.status !== 'proposed') throw new HttpsError('failed-precondition', 'Only proposed labels can be rejected');
      await ref.delete();
      return { ok: true };
    }
    if (label.status !== 'active') await ref.update({ status: 'active' });
    label.status = 'active';

    // Backfill over non-deleted family recipes that don't have it and never had it removed (never touch private recipes).
    const recipes = await db.collection('recipes').select('text', 'source', 'labels', 'removedLabels', 'deletedAt', 'visibility').get();
    const candidates = recipes.docs
      .filter((r) => !r.get('deletedAt'))
      .filter((r) => !isPrivate({ visibility: r.get('visibility') }))
      .filter((r) => !((r.get('labels') as string[] | undefined) ?? []).includes(labelId))
      .filter((r) => !((r.get('removedLabels') as string[] | undefined) ?? []).includes(labelId))
      .slice(0, BACKFILL_CAP);

    let backfilled = 0;
    const writer = db.bulkWriter();
    await mapLimit(candidates, 5, async (r) => {
      try {
        const ids = await assignLabels({ text: r.get('text') as Recipe['text'], source: r.get('source') as Recipe['source'] }, [label]);
        if (ids.includes(labelId)) {
          backfilled++;
          writer.update(r.ref, { labels: FieldValue.arrayUnion(labelId), updatedBy: 'system' });
        }
      } catch (e) {
        logger.warn('assignLabels failed', { recipeId: r.id, error: String(e) });
      }
    });
    await writer.close();
    return { ok: true, backfilled };
  },
);
