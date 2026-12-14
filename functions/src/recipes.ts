// Recipe lifecycle: photo moves on create, version history on update, card thumbnails.
import { randomUUID } from 'node:crypto';
import { onDocumentCreated, onDocumentUpdatedWithAuthContext } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { db, bucket, FieldValue } from './lib/firebase';
import { safeFetch } from './lib/fetch';
import { IMPORT_ORIGINAL, normalizeImage } from './lib/aiImage';
import { detectImageType, hasNutritionValues, stableStringify } from './lib/util';
import {
  MAIN_IMAGE, THUMB_IMAGE, THUMB_SOURCE_MAX_BYTES, NotAnImageError,
  defaultMainImageFromOriginals, isThumbSource, mainPathFor, resizeToJpeg, thumbAction, thumbPathFor,
} from './lib/images';
import type { Draft, Recipe } from '@shared/types';

/** Web photos are downscaled before storing, so a larger download is fine. */
const MAIN_IMAGE_MAX = 15 * 1024 * 1024;

/** Fields whose change alone never creates a version (counters/bookkeeping). */
// visibility/publishedAt: sharing a private recipe (or the visibility backfill) is not a content change.
export const SYSTEM_FIELDS = ['commentCount', 'cookedCount', 'version', 'updatedAt', 'updatedBy', 'thumbImage', 'thumbFor', 'visibility', 'publishedAt'];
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

/** HEIC/AVIF upload → JPEG original; if conversion fails the file is kept as it is. Returns the stored path. */
async function convertToJpeg(from: string, to: string): Promise<string | null> {
  try {
    const [buf] = await bucket().file(from).download();
    const { data } = await normalizeImage(buf, { base: IMPORT_ORIGINAL, maxB64: 20_000_000 });
    await bucket().file(to).save(data, { contentType: 'image/jpeg', resumable: false });
    return to;
  } catch (e) {
    logger.warn('Original photo conversion failed', { from, error: String(e) });
    const keep = to.replace(/\.jpg$/, `.${extOf(from)}`);
    return (await copyFile(from, keep)) ? keep : null;
  }
}

const AUDIO_EXT_RE = /^(webm|m4a|mp4|mp3|ogg|oga|opus|wav|aac|flac|3gp|3gpp)$/;

/** Computes recipes/{id}/audio/ paths removed between two snapshots (for cleanup on edit). */
export function removedRecipeAudio(recipeId: string, before: unknown, after: unknown): string[] {
  const prefix = `recipes/${recipeId}/audio/`;
  const prev = Array.isArray(before) ? before.filter((p): p is string => typeof p === 'string' && p.startsWith(prefix) && !p.includes('..')) : [];
  const next = new Set(Array.isArray(after) ? after.filter((p): p is string => typeof p === 'string') : []);
  return prev.filter((p) => !next.has(p));
}

export const onRecipeCreated = onDocumentCreated({ document: 'recipes/{recipeId}', memory: '1GiB', timeoutSeconds: 120 }, async (event) => {
  const snap = event.data;
  if (!snap) return;
  const id = event.params.recipeId;
  const r = snap.data() as Recipe & { draftId?: string };
  const uploadsPrefix = `uploads/${r.addedBy}/`;
  const originalPrefix = `recipes/${id}/original/`;
  const audioPrefix = `recipes/${id}/audio/`;
  const upd: Record<string, unknown> = {};

  // Original photos: copy the author's uploads into the recipe folder (kept forever). Foreign paths are dropped.
  const originals: string[] = [];
  for (const [i, p] of (Array.isArray(r.originalImages) ? r.originalImages : []).entries()) {
    if (typeof p !== 'string' || p.includes('..')) continue;
    if (p.startsWith(originalPrefix)) originals.push(p);
    else if (p.startsWith(uploadsPrefix)) {
      if (/^(heic|heif|avif)$/.test(extOf(p))) {
        // Browsers (except Safari) can't show HEIC/AVIF: keep the original as a full-quality JPEG instead.
        const stored = await convertToJpeg(p, `${originalPrefix}${i}.jpg`);
        if (stored) originals.push(stored);
        continue;
      }
      const to = `${originalPrefix}${i}.${extOf(p)}`;
      if (await copyFile(p, to)) originals.push(to);
    }
  }
  upd.originalImages = originals;

  // Preserved voice recordings: copy author's audio uploads into recipes/{id}/audio/ (kept with the recipe).
  const keptAudio: string[] = [];
  const copiedAudioUploads: string[] = [];
  for (const [i, p] of (Array.isArray(r.originalAudio) ? r.originalAudio.slice(0, 5) : []).entries()) {
    if (typeof p !== 'string' || p.includes('..')) continue;
    if (p.startsWith(audioPrefix)) keptAudio.push(p);
    else if (p.startsWith(uploadsPrefix)) {
      const ext = extOf(p);
      if (!AUDIO_EXT_RE.test(ext)) continue;
      const to = `${audioPrefix}audio-${i}.${ext}`;
      if (await copyFile(p, to)) {
        keptAudio.push(to);
        copiedAudioUploads.push(p);
      }
    }
  }
  if (Array.isArray(r.originalAudio) || keptAudio.length > 0) upd.originalAudio = keptAudio;

  // Fetch draft once if needed for main image fallback or single-recipe audio upload cleanup.
  let draftData: Draft | undefined;
  if (typeof r.draftId === 'string' && r.draftId && !r.draftId.includes('/')) {
    const d = await db.doc(`drafts/${r.draftId}`).get();
    draftData = d.data() as Draft | undefined;
  }

  // Main image.
  let main: string | null = typeof r.mainImage === 'string' ? r.mainImage : null;
  if (main && main.startsWith(uploadsPrefix) && !main.includes('..')) {
    const to = `recipes/${id}/main.${extOf(main)}`;
    main = (await copyFile(main, to)) ? to : null;
  } else if (main && !(main.startsWith(`recipes/${id}/`) || main.startsWith(`comments/${id}/`))) {
    main = null;
  }
  if (!main && draftData?.ownerUid === r.addedBy && draftData.result?.imageUrl) {
    try {
      const res = await safeFetch(draftData.result.imageUrl, { maxBytes: MAIN_IMAGE_MAX, accept: 'image/*' });
      // Never store web photos at full size: decode, auto-rotate, fit 1600 px, JPEG ~82, no metadata.
      if (!detectImageType(res.body)) throw new NotAnImageError('Unknown image signature');
      const { data } = await resizeToJpeg(res.body, MAIN_IMAGE);
      const to = mainPathFor(id);
      await bucket().file(to).save(data, { contentType: 'image/jpeg', resumable: false });
      main = to;
    } catch (e) {
      logger.warn(e instanceof NotAnImageError ? 'Main image is not a usable image' : 'Main image download failed', {
        recipeId: id,
        error: String(e),
      });
    }
  }
  // When a user attaches a photo alongside a PDF, link, pasted text, or voice note, that photo is
  // typically a picture of the finished dish (not a handwritten notebook page) — use it as the card image.
  if (!main && draftData?.ownerUid === r.addedBy) {
    main = defaultMainImageFromOriginals(originals, draftData.input);
  }
  upd.mainImage = main;

  // Apply in a transaction: media fields only if the author has not changed them meanwhile
  // (e.g. uploaded a main photo or audio clip while we were copying), counters only if not yet initialised.
  await db.runTransaction(async (tx) => {
    const cur = await tx.get(snap.ref);
    if (!cur.exists) return;
    const c = cur.data() as Recipe & Record<string, unknown>;
    const write: Record<string, unknown> = { updatedBy: 'system' };
    if (stableStringify(c.mainImage ?? null) === stableStringify(r.mainImage ?? null)) write.mainImage = upd.mainImage;
    if (stableStringify(c.originalImages ?? null) === stableStringify(r.originalImages ?? null)) write.originalImages = upd.originalImages;
    if ('originalAudio' in upd && stableStringify(c.originalAudio ?? null) === stableStringify(r.originalAudio ?? null)) {
      write.originalAudio = upd.originalAudio;
    }
    if (typeof c.commentCount !== 'number') write.commentCount = 0;
    if (typeof c.cookedCount !== 'number') write.cookedCount = 0;
    if (c.version == null) write.version = 1;
    for (const k of ['labels', 'removedLabels', 'manualLabels', 'flags'] as const) if (!Array.isArray(c[k])) write[k] = [];
    if (c.deletedAt === undefined) write.deletedAt = null;
    // Older clients don't send visibility; list queries need the field (where visibility == 'family').
    if (c.visibility !== 'private' && c.visibility !== 'family') write.visibility = 'family';
    tx.update(snap.ref, write);
  });

  // For single-recipe drafts, remove the temporary draft upload copies now that recipes/{id}/audio/ holds them.
  const isMultiDraft = (draftData?.result?.recipes?.length ?? 0) > 1;
  if (copiedAudioUploads.length && !isMultiDraft) {
    await Promise.all(
      copiedAudioUploads.map((p) =>
        bucket()
          .file(p)
          .delete({ ignoreNotFound: true })
          .catch((e) => logger.warn('Temp voice upload cleanup failed', { recipeId: id, path: p, error: String(e) })),
      ),
    );
  }

  // Card thumbnail for whatever mainImage ended up being (also if the author changed it meanwhile).
  await syncThumb(id).catch((e) => logger.warn('Thumbnail sync failed', { recipeId: id, error: String(e) }));
});

// ───────────── Thumbnails (recipes/{id}/thumb.jpg) ─────────────

function isNotFound(e: unknown): boolean {
  return (e as { code?: unknown })?.code === 404;
}

/**
 * Writes thumbImage/thumbFor only if mainImage still equals `main` (stale-thumb guard).
 * Returns false if mainImage changed meanwhile (or the recipe is gone). Skips no-op writes.
 */
async function commitThumb(recipeId: string, main: string | null, fields: { thumbImage: string | null; thumbFor: string | null }): Promise<boolean> {
  const ref = db.doc(`recipes/${recipeId}`);
  return db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    if (!cur.exists) return false;
    const curMain = (cur.get('mainImage') as string | null | undefined) || null;
    if (curMain !== main) return false;
    if ((cur.get('thumbImage') ?? null) === fields.thumbImage && (cur.get('thumbFor') ?? null) === fields.thumbFor) return true;
    tx.update(ref, { ...fields, updatedBy: 'system' });
    return true;
  });
}

/**
 * Brings thumbImage/thumbFor in line with the recipe's current mainImage: generates thumb.jpg
 * (600 px, JPEG ~78), or clears the fields and deletes thumb.jpg when mainImage is gone.
 * `force` regenerates even if thumbFor already matches (source overwritten under the same path).
 * If mainImage changes while we work, the run repeats (bounded) for the new value, because our
 * write of thumb.jpg may have overwritten a newer run's file.
 */
export async function syncThumb(recipeId: string, force = false, attempt = 0): Promise<void> {
  if (attempt > 2) {
    logger.warn('Thumbnail sync gave up (mainImage keeps changing)', { recipeId });
    return;
  }
  const ref = db.doc(`recipes/${recipeId}`);
  const snap = await ref.get();
  if (!snap.exists) return;
  const r = snap.data() as Recipe;
  const action = thumbAction(recipeId, r, force);
  if (action === 'none') return;
  const main = typeof r.mainImage === 'string' && r.mainImage ? r.mainImage : null;
  const thumbPath = thumbPathFor(recipeId);

  if (action === 'clear') {
    if (!(await commitThumb(recipeId, main, { thumbImage: null, thumbFor: null }))) return syncThumb(recipeId, false, attempt + 1);
    await bucket()
      .file(thumbPath)
      .delete({ ignoreNotFound: true })
      .catch((e) => logger.warn('Thumbnail delete failed', { recipeId, error: String(e) }));
    // A new main image may have been thumbed between our commit and the delete.
    const now = await ref.get();
    if (now.exists && now.get('thumbImage')) return syncThumb(recipeId, true, attempt + 1);
    return;
  }

  // main is a valid source here (thumbAction checked it).
  const src = main as string;
  let fields: { thumbImage: string | null; thumbFor: string };
  try {
    const [meta] = await bucket().file(src).getMetadata();
    if (Number(meta.size ?? 0) > THUMB_SOURCE_MAX_BYTES) throw new NotAnImageError(`Source too large (${meta.size} bytes)`);
    // Read exactly the generation we record, so a later overwrite of the source is detectable.
    const [buf] = await bucket().file(src, { generation: meta.generation }).download();
    const { data } = await resizeToJpeg(buf, THUMB_IMAGE);
    await bucket()
      .file(thumbPath)
      .save(data, {
        resumable: false,
        contentType: 'image/jpeg',
        metadata: {
          // New token per write → new download URL, so the long cache can never show an old thumb.
          cacheControl: 'private, max-age=31536000',
          metadata: { firebaseStorageDownloadTokens: randomUUID(), sourcePath: src, sourceGeneration: String(meta.generation ?? '') },
        },
      });
    fields = { thumbImage: thumbPath, thumbFor: src };
  } catch (e) {
    if (!(e instanceof NotAnImageError) && !isNotFound(e)) throw e; // transient: retried by the next update (self-healing)
    // Unusable or missing source: remember we tried (thumbFor) so updates don't retry forever; cards use mainImage.
    logger.warn('No thumbnail for mainImage', { recipeId, mainImage: src, error: String(e) });
    fields = { thumbImage: null, thumbFor: src };
  }
  if (!(await commitThumb(recipeId, src, fields))) return syncThumb(recipeId, true, attempt + 1);
}

/** True if thumb.jpg was made from an older version of the (same-path) source file, or is missing. */
async function thumbOutdated(recipeId: string, main: string): Promise<boolean> {
  let srcGen: string;
  try {
    const [m] = await bucket().file(main).getMetadata();
    srcGen = String(m.generation ?? '');
  } catch (e) {
    if (isNotFound(e)) return false; // nothing to make a thumb from
    throw e;
  }
  try {
    const [t] = await bucket().file(thumbPathFor(recipeId)).getMetadata();
    return t.metadata?.sourcePath !== main || String(t.metadata?.sourceGeneration ?? '') !== srcGen;
  } catch (e) {
    if (isNotFound(e)) return true;
    throw e;
  }
}

function changedKeys(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => stableStringify(a[k] ?? null) !== stableStringify(b[k] ?? null));
}

export const onRecipeUpdated = onDocumentUpdatedWithAuthContext({ document: 'recipes/{recipeId}', memory: '512MiB', timeoutSeconds: 120 }, async (event) => {
  const before = event.data?.before;
  const after = event.data?.after;
  if (!before || !after) return;
  const b = before.data() as Recipe & Record<string, unknown>;
  const a = after.data() as Recipe & Record<string, unknown>;
  if (b.version == null) return; // the onRecipeCreated init write (onRecipeCreated also makes the thumbnail)
  const id = event.params.recipeId;
  const allChanged = changedKeys(b, a);
  const serverWrite = event.authType === 'service_account' || event.authType === 'system';

  // Thumbnail: mainImage set/changed/cleared, or self-healing for any recipe whose thumbFor !== mainImage.
  // Our own thumb writes leave thumbFor === mainImage, so they end here (no loop).
  // A client re-uploading main.jpg keeps the same path but touches updatedAt → compare source generations.
  const thumbWork = async () => {
    // Our own version bump re-triggers us; the run that bumped it already handles the thumbnail.
    if (allChanged.length === 1 && allChanged[0] === 'version') return;
    if (thumbAction(id, a) !== 'none') return syncThumb(id);
    if (!serverWrite && allChanged.includes('updatedAt') && isThumbSource(id, a.mainImage) && a.thumbFor === a.mainImage && (await thumbOutdated(id, a.mainImage))) {
      return syncThumb(id, true);
    }
  };

  const audioCleanup = async () => {
    const removed = removedRecipeAudio(id, b.originalAudio, a.originalAudio);
    if (!removed.length) return;
    await Promise.all(
      removed.map((p) =>
        bucket()
          .file(p)
          .delete({ ignoreNotFound: true })
          .catch((e) => logger.warn('Removed recipe audio cleanup failed', { recipeId: id, path: p, error: String(e) })),
      ),
    );
  };

  const changed = allChanged.filter((k) => !SYSTEM_FIELDS.includes(k));
  const nutritionBackfill = serverWrite && changed.length === 1 && changed[0] === 'nutrition' && !hasNutritionValues(b.nutrition);
  if (!changed.length || nutritionBackfill || changed.every((k) => TRASH_FIELDS.includes(k))) {
    await thumbWork().catch((e) => logger.warn('Thumbnail sync failed', { recipeId: id, error: String(e) }));
    await audioCleanup();
    return; // bookkeeping only, AI nutrition backfill, or trash / restore → no version
  }

  const changedBy =
    (event.authType === 'service_account' || event.authType === 'system' ? (a.updatedBy as string | undefined) : event.authId) ??
    (a.updatedBy as string | undefined) ??
    'system';
  const batch = db.batch();
  batch.create(after.ref.collection('versions').doc(), { snapshot: b, changedBy, createdAt: FieldValue.serverTimestamp() });
  batch.update(after.ref, { version: FieldValue.increment(1) });
  await batch.commit();
  await thumbWork().catch((e) => logger.warn('Thumbnail sync failed', { recipeId: id, error: String(e) }));
  await audioCleanup();
});
