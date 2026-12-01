// Weekly JSON backup, daily trash purge, stuck-draft sweep.
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import { db, bucket, FieldValue, Timestamp } from './lib/firebase';
import { dateStamp } from './lib/util';
import type { DocumentReference, CollectionReference } from 'firebase-admin/firestore';

const KEEP_BACKUPS = 12;
const TRASH_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;

/** Converts Firestore values into plain JSON (Timestamps → {__ts: ISO}, refs → {__ref: path}). */
export function toJson(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Timestamp) return { __ts: v.toDate().toISOString() };
  if (Array.isArray(v)) return v.map(toJson);
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { __bytes: Buffer.from(v).toString('base64') };
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof (o as { path?: unknown }).path === 'string' && typeof (o as { firestore?: unknown }).firestore === 'object') return { __ref: (o as unknown as DocumentReference).path };
    if (typeof o.latitude === 'number' && typeof o.longitude === 'number' && Object.keys(o).length <= 2) return { __geo: [o.latitude, o.longitude] };
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, toJson(x)]));
  }
  return v;
}

type DumpDoc = { id: string; data: unknown; sub?: Record<string, DumpDoc[]> };

async function dumpCollection(col: CollectionReference): Promise<DumpDoc[]> {
  const out: DumpDoc[] = [];
  const refs = await col.listDocuments(); // includes docs that only have subcollections
  for (let i = 0; i < refs.length; i += 300) {
    const chunk = refs.slice(i, i + 300);
    const snaps = await db.getAll(...chunk);
    for (const s of snaps) {
      const entry: DumpDoc = { id: s.id, data: s.exists ? toJson(s.data()) : null };
      const subs = await s.ref.listCollections();
      if (subs.length) {
        entry.sub = {};
        for (const sc of subs) entry.sub[sc.id] = await dumpCollection(sc);
      }
      out.push(entry);
    }
  }
  return out;
}

export const weeklyBackup = onSchedule(
  { schedule: 'every sunday 03:00', timeZone: 'Europe/Vienna', memory: '1GiB', timeoutSeconds: 540 },
  async () => {
    const dump: Record<string, unknown> = { exportedAt: new Date().toISOString(), collections: {} };
    const cols = dump.collections as Record<string, DumpDoc[]>;
    for (const c of await db.listCollections()) {
      if (c.id === 'importRateLimits' || c.id === 'aiUsage') continue;
      cols[c.id] = await dumpCollection(c);
    }
    const name = `backups/${dateStamp(new Date())}.json`;
    await bucket().file(name).save(JSON.stringify(dump), { contentType: 'application/json', resumable: false });
    const [files] = await bucket().getFiles({ prefix: 'backups/' });
    const old = files.map((f) => f.name).filter((n) => /^backups\/\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().slice(0, -KEEP_BACKUPS);
    await Promise.all(old.map((n) => bucket().file(n).delete().catch(() => undefined)));
    logger.info('Backup written', { name, deleted: old.length });
  },
);

export const purgeTrash = onSchedule(
  { schedule: 'every day 04:00', timeZone: 'Europe/Vienna', memory: '512MiB', timeoutSeconds: 540 },
  async () => {
    const cutoff = Timestamp.fromMillis(Date.now() - TRASH_DAYS * DAY);
    const recipes = await db.collection('recipes').where('deletedAt', '<', cutoff).limit(200).get();
    for (const r of recipes.docs) {
      const id = r.id;
      await bucket().deleteFiles({ prefix: `recipes/${id}/` }).catch(() => undefined);
      await bucket().deleteFiles({ prefix: `comments/${id}/` }).catch(() => undefined);
      await db.recursiveDelete(r.ref); // recipe + versions + comments
      const sugg = await db.collection('suggestions').where('recipeId', '==', id).get();
      await Promise.all(sugg.docs.map((s) => s.ref.delete()));
    }
    // Old finished drafts and their uploaded photos (recipes keep their own copies).
    const drafts = await db
      .collection('drafts')
      .where('status', 'in', ['saved', 'discarded', 'failed'])
      .where('updatedAt', '<', cutoff)
      .limit(300)
      .get();
    for (const d of drafts.docs) {
      const owner = d.get('ownerUid');
      if (typeof owner === 'string' && owner) await bucket().deleteFiles({ prefix: `uploads/${owner}/${d.id}/` }).catch(() => undefined);
      await d.ref.delete();
    }
    // Self-healing: recipes without visibility (created by old clients / before the field existed) → family.
    const fixed = await backfillVisibility().catch((e) => (logger.warn('Visibility backfill failed', { error: String(e) }), 0));
    // Old per-user AI usage counters.
    const usage = await db.collection('aiUsage').where('updatedAt', '<', Timestamp.fromMillis(Date.now() - 7 * DAY)).limit(500).get();
    await Promise.all(usage.docs.map((u) => u.ref.delete()));
    logger.info('Trash purged', { recipes: recipes.size, drafts: drafts.size, aiUsage: usage.size, visibilityFixed: fixed });
  },
);

export const STUCK_DRAFT_MS = 10 * 60 * 1000;
export const STUCK_DRAFT_MESSAGE = 'Processing was interrupted — please try again, or enter the recipe manually.';

/** Drafts still 'processing' after 10 min (function crashed / timed out) → 'failed', so the user can retry. */
export const sweepStuckDrafts = onSchedule(
  { schedule: 'every 15 minutes', timeZone: 'Europe/Vienna', memory: '256MiB', timeoutSeconds: 120 },
  async () => {
    const cutoff = Timestamp.fromMillis(Date.now() - STUCK_DRAFT_MS);
    const stuck = await db.collection('drafts').where('status', '==', 'processing').where('updatedAt', '<', cutoff).limit(200).get();
    let n = 0;
    for (const d of stuck.docs) {
      await db
        .runTransaction(async (tx) => {
          const cur = await tx.get(d.ref);
          const upd = cur.get('updatedAt') as Timestamp | undefined;
          if (!cur.exists || cur.get('status') !== 'processing' || (upd && upd.toMillis() >= cutoff.toMillis())) return;
          tx.update(d.ref, { status: 'failed', error: STUCK_DRAFT_MESSAGE, updatedAt: FieldValue.serverTimestamp() });
          n++;
        })
        .catch((e) => logger.warn('Stuck draft sweep failed', { draftId: d.id, error: String(e) }));
    }
    if (n) logger.info('Stuck drafts marked failed', { count: n });
  },
);

/** Sets visibility: 'family' on recipes that have no valid visibility (idempotent; see scripts/backfill-visibility.mjs). */
export async function backfillVisibility(): Promise<number> {
  const snap = await db.collection('recipes').select('visibility').get();
  const todo = snap.docs.filter((d) => d.get('visibility') !== 'family' && d.get('visibility') !== 'private');
  if (!todo.length) return 0;
  const writer = db.bulkWriter();
  let updated = 0;
  writer.onWriteError((err) => {
    if (err.failedAttempts < 3) return true;
    logger.warn('Visibility backfill write failed', { path: err.documentRef.path, error: err.message });
    return false;
  });
  const writes = todo.map((d) =>
    writer
      .update(d.ref, { visibility: 'family', updatedBy: 'system' })
      .then(() => {
        updated++;
      })
      .catch(() => undefined),
  );
  await writer.close();
  await Promise.all(writes);
  return updated;
}
