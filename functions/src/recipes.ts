// Recipe lifecycle: photo moves on create, version history on update.
import { onDocumentCreated, onDocumentUpdatedWithAuthContext } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { db, bucket, FieldValue } from './lib/firebase';
import { safeFetch } from './lib/fetch';
import { detectImageType, stableStringify } from './lib/util';
import type { Draft, Recipe } from '@shared/types';

const MAIN_IMAGE_MAX = 5 * 1024 * 1024;

/** Fields whose change alone never creates a version (counters/bookkeeping). */
export const SYSTEM_FIELDS = ['commentCount', 'cookedCount', 'version', 'updatedAt', 'updatedBy'];
const TRASH_FIELDS = ['deletedAt', 'deletedBy'];

function extOf(path: string): string {
  const m = /\.([a-z0-9]{2,5})$/i.exec(path);
  return m ? m[1].toLowerCase() : 'jpg';
}

async function copyFile(from: string, to: string): Promise<boolean> {
  try {
    await bucket().file(from).copy(bucket().file(to));
    return true;
  } catch (e) {
    logger.warn('Storage copy failed', { from, to, error: String(e) });
    return false;
  }
}

export const onRecipeCreated = onDocumentCreated({ document: 'recipes/{recipeId}', memory: '512MiB', timeoutSeconds: 120 }, async (event) => {
  const snap = event.data;
  if (!snap) return;
  const id = event.params.recipeId;
  const r = snap.data() as Recipe & { draftId?: string };
  const uploadsPrefix = `uploads/${r.addedBy}/`;
  const originalPrefix = `recipes/${id}/original/`;
  const upd: Record<string, unknown> = {};

  // Original photos: copy the author's uploads into the recipe folder (kept forever). Foreign paths are dropped.
  const originals: string[] = [];
  for (const [i, p] of (Array.isArray(r.originalImages) ? r.originalImages : []).entries()) {
    if (typeof p !== 'string' || p.includes('..')) continue;
    if (p.startsWith(originalPrefix)) originals.push(p);
    else if (p.startsWith(uploadsPrefix)) {
      const to = `${originalPrefix}${i}.${extOf(p)}`;
      if (await copyFile(p, to)) originals.push(to);
    }
  }
  upd.originalImages = originals;

  // Main image.
  let main: string | null = typeof r.mainImage === 'string' ? r.mainImage : null;
  if (main && main.startsWith(uploadsPrefix) && !main.includes('..')) {
    const to = `recipes/${id}/main.${extOf(main)}`;
    main = (await copyFile(main, to)) ? to : null;
  } else if (main && !(main.startsWith(`recipes/${id}/`) || main.startsWith(`comments/${id}/`))) {
    main = null;
  }
  if (!main && typeof r.draftId === 'string' && r.draftId && !r.draftId.includes('/')) {
    const d = await db.doc(`drafts/${r.draftId}`).get();
    const draft = d.data() as Draft | undefined;
    const imageUrl = draft?.ownerUid === r.addedBy ? draft.result?.imageUrl : null;
    if (imageUrl) {
      try {
        const res = await safeFetch(imageUrl, { maxBytes: MAIN_IMAGE_MAX, accept: 'image/*' });
        const type = detectImageType(res.body);
        if (type && type.mediaType !== 'image/gif') {
          const to = `recipes/${id}/main.${type.ext === 'jpg' ? 'jpg' : type.ext}`;
          await bucket().file(to).save(res.body, { contentType: type.mediaType, resumable: false });
          main = to;
        }
      } catch (e) {
        logger.warn('Main image download failed', { recipeId: id, error: String(e) });
      }
    }
  }
  upd.mainImage = main;

  // Apply in a transaction: image fields only if the author has not changed them meanwhile
  // (e.g. uploaded a main photo while we were copying), counters only if not yet initialised.
  await db.runTransaction(async (tx) => {
    const cur = await tx.get(snap.ref);
    if (!cur.exists) return;
    const c = cur.data() as Recipe & Record<string, unknown>;
    const write: Record<string, unknown> = { updatedBy: 'system' };
    if (stableStringify(c.mainImage ?? null) === stableStringify(r.mainImage ?? null)) write.mainImage = upd.mainImage;
    if (stableStringify(c.originalImages ?? null) === stableStringify(r.originalImages ?? null)) write.originalImages = upd.originalImages;
    if (typeof c.commentCount !== 'number') write.commentCount = 0;
    if (typeof c.cookedCount !== 'number') write.cookedCount = 0;
    if (c.version == null) write.version = 1;
    for (const k of ['labels', 'removedLabels', 'manualLabels', 'flags'] as const) if (!Array.isArray(c[k])) write[k] = [];
    if (c.deletedAt === undefined) write.deletedAt = null;
    tx.update(snap.ref, write);
  });
});

function changedKeys(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => stableStringify(a[k] ?? null) !== stableStringify(b[k] ?? null));
}

export const onRecipeUpdated = onDocumentUpdatedWithAuthContext('recipes/{recipeId}', async (event) => {
  const before = event.data?.before;
  const after = event.data?.after;
  if (!before || !after) return;
  const b = before.data() as Recipe & Record<string, unknown>;
  const a = after.data() as Recipe & Record<string, unknown>;
  if (b.version == null) return; // the onRecipeCreated init write
  const changed = changedKeys(b, a).filter((k) => !SYSTEM_FIELDS.includes(k));
  if (!changed.length) return;
  if (changed.every((k) => TRASH_FIELDS.includes(k))) return; // trash / restore

  const changedBy =
    (event.authType === 'service_account' || event.authType === 'system' ? (a.updatedBy as string | undefined) : event.authId) ??
    (a.updatedBy as string | undefined) ??
    'system';
  const batch = db.batch();
  batch.create(after.ref.collection('versions').doc(), { snapshot: b, changedBy, createdAt: FieldValue.serverTimestamp() });
  batch.update(after.ref, { version: FieldValue.increment(1) });
  await batch.commit();
});
