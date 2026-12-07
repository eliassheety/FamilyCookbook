// Draft processing: onDraftCreated trigger + reprocessDraft callable + immediate voice audio cleanup.
import { onDocumentCreated, onDocumentDeleted, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { ANTHROPIC_API_KEY, GEMINI_API_KEY } from './lib/config';
import { db, bucket, FieldValue } from './lib/firebase';
import { requireMember, reqDocId } from './lib/auth';
import { fetchHtml } from './lib/fetch';
import { findDuplicates, isVisibleTo, slugifyLabelId, withDeadline, LABEL_ID_RE, type DupCandidate } from './lib/util';
import { AI_LIMIT_MESSAGE, consumeAiQuota, requireAiQuota } from './lib/aiQuota';
import { extractRecipe, MAX_AUDIO_BYTES, MAX_PDF_BYTES } from './ai';
import { normalizeImage } from './lib/aiImage';
import type { DocumentReference } from 'firebase-admin/firestore';
import type { Draft, ExtractionResult, Label, LabelCategory, Recipe } from '@shared/types';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024; // originals are shrunk server-side (lib/aiImage) before the AI sees them
/** Overall pipeline deadline — below the 300 s function timeout so the catch can still mark the draft failed. */
export const PIPELINE_DEADLINE_MS = 240_000;
export const TIMEOUT_MESSAGE = 'Processing took too long — please try again, or enter the recipe manually.';
const CATEGORIES: LabelCategory[] = ['type', 'cuisine', 'method', 'diet', 'occasion', 'effort', 'ingredient', 'other'];

/** True only for a safe path inside the user's own import uploads (`uploads/{ownerUid}/{draftId}/{file}`). */
export function isAllowedDraftImagePath(ownerUid: string, path: string): boolean {
  if (!ownerUid || typeof path !== 'string' || !path || path.length > 500) return false;
  const seg = path.split('/');
  return seg.length === 4 && seg[0] === 'uploads' && seg[1] === ownerUid && seg[2].length > 0 && seg[2] !== '..' && seg[3].length > 0 && seg[3] !== '..';
}

/** Loads an image for the AI — only from the draft owner's own uploads. */
export async function loadImageFor(ownerUid: string, path: string): Promise<{ data: Buffer; mediaType: string }> {
  if (!isAllowedDraftImagePath(ownerUid, path)) {
    throw new Error(`Image path not allowed: ${path}`);
  }
  const file = bucket().file(path);
  const [meta] = await file.getMetadata();
  if (Number(meta.size ?? 0) > MAX_IMAGE_BYTES) throw new Error('Image too large');
  const [data] = await file.download();
  return { data, mediaType: (meta.contentType as string) || 'image/jpeg' };
}

/** Loads a PDF document for the AI — only from the draft owner's own uploads. */
export async function loadPdfFor(ownerUid: string, path: string): Promise<{ data: Buffer; mediaType: string }> {
  if (!isAllowedDraftImagePath(ownerUid, path)) {
    throw new Error(`PDF path not allowed: ${path}`);
  }
  const file = bucket().file(path);
  const [meta] = await file.getMetadata();
  if (Number(meta.size ?? 0) > MAX_PDF_BYTES) throw new Error('PDF is over 15 MB');
  const [data] = await file.download();
  return { data, mediaType: (meta.contentType as string) || 'application/pdf' };
}

/** Loads an audio recording for transcription — only from the draft owner's own uploads. */
export async function loadAudioFor(ownerUid: string, path: string): Promise<{ data: Buffer; mediaType: string }> {
  if (!isAllowedDraftImagePath(ownerUid, path)) {
    throw new Error(`Audio path not allowed: ${path}`);
  }
  const file = bucket().file(path);
  const [meta] = await file.getMetadata();
  if (Number(meta.size ?? 0) > MAX_AUDIO_BYTES) throw new Error('Audio clip too large');
  const [data] = await file.download();
  return { data, mediaType: (meta.contentType as string) || 'audio/webm' };
}

export async function activeLabels(): Promise<(Label & { id: string })[]> {
  const snap = await db.collection('labels').where('status', '==', 'active').get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Label) }));
}

/** All non-deleted recipes the draft owner may see (family + own private) as duplicate candidates (family-sized dataset). */
export async function duplicateCandidates(ownerUid: string): Promise<DupCandidate[]> {
  const snap = await db
    .collection('recipes')
    .select('text.original.title', 'text.de.title', 'text.en.title', 'text.ar.title', 'source.url', 'deletedAt', 'visibility', 'addedBy')
    .get();
  return snap.docs
    .filter((d) => !d.get('deletedAt'))
    .filter((d) => isVisibleTo({ visibility: d.get('visibility'), addedBy: d.get('addedBy') }, ownerUid))
    .map((d) => ({
      id: d.id,
      titles: ['original', 'de', 'en', 'ar'].map((k) => d.get(`text.${k}.title`) as string | undefined).filter((t): t is string => !!t),
      url: d.get('source.url') as string | undefined,
    }));
}

async function writeProposedLabels(result: ExtractionResult): Promise<void> {
  for (const pl of result.proposedLabels ?? []) {
    const id = LABEL_ID_RE.test(pl.id) ? pl.id : slugifyLabelId(pl.id || pl.names?.en || '');
    if (!id || !pl.names?.de || !pl.names?.en || !pl.names?.ar) continue;
    const ref = db.doc(`labels/${id}`);
    try {
      await ref.create({
        category: CATEGORIES.includes(pl.category) ? pl.category : 'other',
        names: { de: String(pl.names.de).slice(0, 60), en: String(pl.names.en).slice(0, 60), ar: String(pl.names.ar).slice(0, 60) },
        status: 'proposed',
        proposedBy: 'ai',
        createdAt: FieldValue.serverTimestamp(),
      });
    } catch {
      /* already exists (active or proposed) → skip */
    }
  }
}

export async function processDraft(draftId: string, opts: { quotaConsumed?: boolean } = {}): Promise<void> {
  const ref = db.doc(`drafts/${draftId}`);
  const snap = await ref.get();
  if (!snap.exists) return;
  const draft = snap.data() as Draft;
  if (draft.status !== 'processing') return;

  try {
    const key = process.env.ANTHROPIC_API_KEY ?? '';
    if (!key || key === 'unset') {
      throw new Error('AI key not configured yet — an admin needs to add ANTHROPIC_API_KEY (see docs/SETUP.md). You can still enter the recipe manually.');
    }
    if (!opts.quotaConsumed && !(await consumeAiQuota(draft.ownerUid))) throw new Error(AI_LIMIT_MESSAGE);
    await withDeadline(runPipeline(ref, draft), PIPELINE_DEADLINE_MS, TIMEOUT_MESSAGE);
  } catch (e) {
    logger.error('Draft processing failed', { draftId, error: String(e) });
    await db
      .runTransaction(async (tx) => {
        const cur = await tx.get(ref);
        if (!cur.exists || cur.get('status') !== 'processing') return; // discarded / finished meanwhile
        tx.update(ref, { status: 'failed', error: String((e as Error)?.message ?? e).slice(0, 500), updatedAt: FieldValue.serverTimestamp() });
      })
      .catch(() => undefined);
  }
}

async function runPipeline(ref: DocumentReference, draft: Draft): Promise<void> {
  const labels = await activeLabels();
  const result = await extractRecipe(draft.input ?? {}, {
    labels,
    dialect: 'lebanese',
    loadImage: (path: string) => loadImageFor(draft.ownerUid, path),
    loadPdf: (path: string) => loadPdfFor(draft.ownerUid, path),
    loadAudio: (path: string) => loadAudioFor(draft.ownerUid, path),
    prepareImage: (data: Buffer, maxB64: number) => normalizeImage(data, { maxB64 }),
    fetchUrl: fetchHtml,
  });
  // Only keep label ids that are actually active.
  const activeIds = new Set(labels.map((l) => l.id));
  result.labels = (result.labels ?? []).filter((l) => activeIds.has(l));

  for (const r of result.recipes ?? []) r.labels = (r.labels ?? []).filter((l) => activeIds.has(l));

  const texts = (result.recipes?.length ? result.recipes : [result]).map((r) => r.text ?? ({} as Recipe['text']));
  const titles = texts.flatMap((t) => [t.original?.title, t.de?.title, t.en?.title, t.ar?.title]).filter((x): x is string => !!x);
  const possibleDuplicates = findDuplicates(titles, result.source?.url ?? draft.input?.url, await duplicateCandidates(draft.ownerUid));

  if (draft.visibility !== 'private') await writeProposedLabels(result);

  await db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    if (!cur.exists || cur.get('status') !== 'processing') return; // discarded meanwhile
    tx.update(ref, {
      result: JSON.parse(JSON.stringify(result)), // strip undefined
      possibleDuplicates,
      status: 'ready',
      error: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

export const onDraftCreated = onDocumentCreated(
  { document: 'drafts/{draftId}', secrets: [ANTHROPIC_API_KEY, GEMINI_API_KEY], memory: '1GiB', timeoutSeconds: 300 },
  async (event) => {
    await processDraft(event.params.draftId);
  },
);

/** Deletes uploaded temporary draft files (voice clips or PDFs) belonging to a draft's owner. */
export async function deleteDraftAudio(
  ownerUid: string,
  paths: unknown,
  removeFile: (path: string) => Promise<void> = async (p) => {
    await bucket().file(p).delete({ ignoreNotFound: true });
  },
): Promise<number> {
  if (!ownerUid || !Array.isArray(paths) || !paths.length) return 0;
  let removed = 0;
  for (const p of paths) {
    if (typeof p !== 'string' || !isAllowedDraftImagePath(ownerUid, p)) continue;
    try {
      await removeFile(p);
      removed++;
    } catch (e) {
      logger.warn('Draft upload cleanup failed', { path: p, error: String(e) });
    }
  }
  return removed;
}

/** Delete temporary draft PDFs (and voice uploads unless kept on the recipe) once a draft is saved or discarded. */
export const onDraftUpdated = onDocumentUpdated({ document: 'drafts/{draftId}', memory: '256MiB', timeoutSeconds: 60 }, async (event) => {
  const before = event.data?.before.data() as Draft | undefined;
  const after = event.data?.after.data() as Draft | undefined;
  if (!after || before?.status === after.status) return;
  if (after.status !== 'saved' && after.status !== 'discarded') return;
  const toDelete: unknown[] = [
    ...(Array.isArray(after.input?.pdfPaths) ? after.input.pdfPaths : []),
    ...(!(after.status === 'saved' && after.keepAudio) && Array.isArray(after.input?.audioPaths) ? after.input.audioPaths : []),
  ];
  const removed = await deleteDraftAudio(after.ownerUid, toDelete);
  if (removed) logger.info('Deleted temporary uploads for finished draft', { draftId: event.params.draftId, status: after.status, removed });
});

export const onDraftDeleted = onDocumentDeleted({ document: 'drafts/{draftId}', memory: '256MiB', timeoutSeconds: 60 }, async (event) => {
  const before = event.data?.data() as Draft | undefined;
  if (!before) return;
  const toDelete: unknown[] = [
    ...(Array.isArray(before.input?.pdfPaths) ? before.input.pdfPaths : []),
    ...(Array.isArray(before.input?.audioPaths) ? before.input.audioPaths : []),
  ];
  const removed = await deleteDraftAudio(before.ownerUid, toDelete);
  if (removed) logger.info('Deleted temporary uploads for deleted draft', { draftId: event.params.draftId, removed });
});

export const reprocessDraft = onCall(
  { invoker: 'public', secrets: [ANTHROPIC_API_KEY, GEMINI_API_KEY], memory: '1GiB', timeoutSeconds: 300 },
  async (req) => {
    const caller = await requireMember(req);
    const draftId = reqDocId((req.data as { draftId?: unknown })?.draftId, 'draftId');
    const ref = db.doc(`drafts/${draftId}`);
    const snap = await ref.get();
    if (!snap.exists || snap.get('ownerUid') !== caller.uid) throw new HttpsError('not-found', 'Draft not found');
    if (snap.get('status') === 'saved') throw new HttpsError('failed-precondition', 'Draft already saved');
    await requireAiQuota(caller.uid);
    await ref.update({ status: 'processing', error: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
    await processDraft(draftId, { quotaConsumed: true });
    return { ok: true };
  },
);
