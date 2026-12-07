import {
  addDoc, arrayRemove, arrayUnion, collection, deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc,
} from 'firebase/firestore';
import type { Draft, ImportInput, Lang, Recipe, Suggestion, Visibility } from '@shared/types';
import { AI_CALL_TIMEOUT, call, db, uploadStorageBlob } from '../firebase';
import { ImageDecodeError, PdfTooLargeError, compressImage, passThroughUpload } from '../lib/image';
import { DISPLAY_JPEG_QUALITY, DISPLAY_MAX_EDGE, IMPORT_JPEG_QUALITY, IMPORT_MAX_EDGE, MAX_IMPORT_PDF_BYTES } from '../config';

export type EditableRecipe = Pick<
  Recipe,
  'originalLanguage' | 'text' | 'servings' | 'prepMinutes' | 'cookMinutes' | 'totalMinutes' | 'labels' | 'removedLabels' | 'manualLabels' | 'source' | 'flags' | 'nutrition'
>;

async function uploadJpeg(path: string, blob: Blob) {
  await uploadStorageBlob(path, blob, { contentType: blob.type || 'image/jpeg', cacheControl: 'public, max-age=31536000' });
  return path;
}

/** Import flow step 1 (docs/ARCHITECTURE.md): upload photos, PDFs or audio clips, then create the draft. Returns the draft id. */
export async function createDraft(opts: {
  uid: string;
  via: Draft['via'];
  input: Omit<ImportInput, 'imagePaths' | 'audioPaths' | 'pdfPaths'>;
  files: Blob[];
  pdfFiles?: Blob[];
  audioFiles?: Blob[];
  /** "Erst mal nur für mich": the edit screen starts with visibility private. */
  visibility?: Visibility;
  onProgress?: (n: number, total: number) => void;
}): Promise<string> {
  const draftRef = doc(collection(db, 'drafts'));
  const imagePaths: string[] = [];
  const pdfPaths: string[] = [];
  const audioPaths: string[] = [];
  const totalUploads = opts.files.length + (opts.pdfFiles?.length ?? 0) + (opts.audioFiles?.length ?? 0);
  let done = 0;

  for (let i = 0; i < opts.files.length; i++) {
    opts.onProgress?.(++done, totalUploads);
    const file = opts.files[i];
    const jpeg = await compressImage(file, IMPORT_MAX_EDGE, IMPORT_JPEG_QUALITY);
    if (jpeg) imagePaths.push(await uploadJpeg(`uploads/${opts.uid}/${draftRef.id}/${i}.jpg`, jpeg));
    else {
      // HEIC the browser can't decode: upload as HEIC (correct name + type); the server converts it.
      const pass = passThroughUpload(file);
      if (!pass) throw new ImageDecodeError((file as File).name ?? `#${i + 1}`);
      const path = `uploads/${opts.uid}/${draftRef.id}/${i}.${pass.ext}`;
      await uploadStorageBlob(path, pass.blob, { contentType: pass.contentType });
      imagePaths.push(path);
    }
  }

  if (opts.pdfFiles?.length) {
    for (let i = 0; i < opts.pdfFiles.length; i++) {
      opts.onProgress?.(++done, totalUploads);
      const blob = opts.pdfFiles[i];
      const name = (blob as File).name ?? `PDF #${i + 1}`;
      if (blob.size > MAX_IMPORT_PDF_BYTES) throw new PdfTooLargeError(name);
      const path = `uploads/${opts.uid}/${draftRef.id}/pdf-${i}.pdf`;
      await uploadStorageBlob(path, blob, { contentType: 'application/pdf' });
      pdfPaths.push(path);
    }
  }

  if (opts.audioFiles?.length) {
    const { normalizeUploadAudioType, MAX_VOICE_BYTES } = await import('../lib/voice');
    for (let i = 0; i < opts.audioFiles.length; i++) {
      opts.onProgress?.(++done, totalUploads);
      const blob = opts.audioFiles[i];
      if (blob.size > MAX_VOICE_BYTES) throw new Error('Audio clip is over 20 MB.');
      const info = normalizeUploadAudioType(blob);
      if (!info) throw new Error('Unsupported audio format.');
      const path = `uploads/${opts.uid}/${draftRef.id}/audio-${i}.${info.ext}`;
      await uploadStorageBlob(path, blob, { contentType: info.contentType });
      audioPaths.push(path);
    }
  }

  const input: ImportInput = {
    ...opts.input,
    ...(imagePaths.length ? { imagePaths } : {}),
    ...(pdfPaths.length ? { pdfPaths } : {}),
    ...(audioPaths.length ? { audioPaths } : {}),
  };
  // Strip undefined properties cleanly for Firestore setDoc.
  for (const k of Object.keys(input) as (keyof ImportInput)[]) {
    if (input[k] === undefined) delete input[k];
  }
  await setDoc(draftRef, {
    ownerUid: opts.uid,
    status: 'processing',
    via: opts.via,
    input,
    ...(opts.visibility === 'private' ? { visibility: 'private' } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return draftRef.id;
}

export async function setDraftStatus(id: string, status: 'saved' | 'discarded', keepAudio?: boolean) {
  await updateDoc(doc(db, 'drafts', id), {
    status,
    ...(keepAudio !== undefined ? { keepAudio } : {}),
    updatedAt: serverTimestamp(),
  });
}

/** Uploads a voice recording directly into a recipe's audio folder (author/admin only). */
export async function uploadRecipeAudio(recipeId: string, blob: Blob): Promise<string> {
  const { normalizeUploadAudioType, MAX_VOICE_BYTES } = await import('../lib/voice');
  if (blob.size > MAX_VOICE_BYTES) throw new Error('Audio clip is over 20 MB.');
  const info = normalizeUploadAudioType(blob);
  if (!info) throw new Error('Unsupported audio format.');
  const suffix = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 12) : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `recipes/${recipeId}/audio/${suffix}.${info.ext}`;
  await uploadStorageBlob(path, blob, { contentType: info.contentType, cacheControl: 'private, max-age=31536000' });
  return path;
}

/**
 * Creates a recipe. For imported drafts the recipe id = draft id, so onRecipeCreated can find
 * the draft (result.imageUrl, uploads) — see report.
 */
export async function createRecipe(opts: {
  id?: string;
  /** Draft the recipe comes from (recipe id = draftId, or `${draftId}-${n}` for the n-th recipe of a multi-recipe draft). */
  draftId?: string;
  data: EditableRecipe;
  uid: string;
  name: string;
  originalImages: string[];
  originalAudio?: string[];
  visibility?: Visibility;
}): Promise<string> {
  const draftId = opts.draftId ?? opts.id;
  const r = opts.id ? doc(db, 'recipes', opts.id) : doc(collection(db, 'recipes'));
  const recipe: Omit<Recipe, 'createdAt' | 'updatedAt' | 'version'> & Record<string, unknown> = {
    ...opts.data,
    addedBy: opts.uid,
    addedByName: opts.name,
    mainImage: null,
    originalImages: opts.originalImages,
    ...(opts.originalAudio?.length ? { originalAudio: opts.originalAudio } : {}),
    cookedCount: 0,
    commentCount: 0,
    deletedAt: null,
    deletedBy: null,
    visibility: opts.visibility ?? 'family',
    // version is initialised by onRecipeCreated; draftId lets it find the draft's image + uploads
    ...(draftId ? { draftId } : {}),
  };
  if (recipe.nutrition == null) delete recipe.nutrition;
  await setDoc(r, { ...recipe, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  return r.id;
}

/** Which translations (de/en/ar except the original's own language) are still empty. */
export function missingTranslations(r: Pick<Recipe, 'text' | 'originalLanguage'>): Lang[] {
  return (['de', 'en', 'ar'] as Lang[]).filter((l) => l !== r.originalLanguage && !r.text[l]?.title?.trim());
}

/**
 * Manual recipes (no draft → no AI pipeline): translate the original after saving and fill in
 * text.de/en/ar that are still empty (never overwrites a translation the user wrote).
 * Also behind "Translate now" on the recipe page. Returns the languages added.
 * Flow: this → callable translateRecipe (functions/src/translate.ts) → translateRecipeText (functions/src/ai/translate.ts).
 */
export async function autoTranslateRecipe(id: string, data: Pick<Recipe, 'text' | 'originalLanguage'>): Promise<Lang[]> {
  const targets = missingTranslations(data);
  if (!targets.length) return [];
  const res = await call('translateRecipe', { text: data.text.original, from: data.originalLanguage }, { timeout: AI_CALL_TIMEOUT });
  const cur = (await getDoc(doc(db, 'recipes', id))).data() as Recipe | undefined;
  if (!cur || cur.deletedAt) return [];
  const upd: Record<string, unknown> = {};
  for (const l of missingTranslations(cur)) if (res[l]?.title) upd[`text.${l}`] = res[l];
  if (Object.keys(upd).length) await updateDoc(doc(db, 'recipes', id), { ...upd, updatedAt: serverTimestamp() });
  return Object.keys(upd).map((k) => k.slice(5) as Lang);
}

/** Shares a private ("try first") recipe with the family. Author, date and everything else stay. */
export async function publishRecipe(id: string) {
  await updateDoc(doc(db, 'recipes', id), { visibility: 'family', publishedAt: serverTimestamp(), updatedAt: serverTimestamp() });
}

export async function updateRecipe(id: string, data: Partial<EditableRecipe> & { mainImage?: string | null; originalAudio?: string[] }) {
  // version is bumped by onRecipeUpdated (rules forbid clients changing it)
  await updateDoc(doc(db, 'recipes', id), { ...data, updatedAt: serverTimestamp() });
}

export async function createSuggestion(s: Omit<Suggestion, 'status' | 'createdAt'>) {
  await addDoc(collection(db, 'suggestions'), { ...s, status: 'open', createdAt: serverTimestamp() });
}

export async function trashRecipe(id: string, uid: string) {
  await updateDoc(doc(db, 'recipes', id), { deletedAt: serverTimestamp(), deletedBy: uid, updatedAt: serverTimestamp() });
}

export async function restoreRecipe(id: string) {
  await updateDoc(doc(db, 'recipes', id), { deletedAt: null, deletedBy: null, updatedAt: serverTimestamp() });
}

export async function setFavorite(uid: string, recipeId: string, on: boolean) {
  const r = doc(db, 'users', uid, 'favorites', recipeId);
  if (on) await setDoc(r, { createdAt: serverTimestamp() });
  else await deleteDoc(r);
}

export async function savePrivateNote(uid: string, recipeId: string, text: string) {
  const r = doc(db, 'users', uid, 'notes', recipeId);
  if (!text.trim()) await deleteDoc(r);
  else await setDoc(r, { text, updatedAt: serverTimestamp() });
}

/** Uploads a compressed photo for comments / main image. */
export async function uploadDisplayPhoto(path: string, file: Blob) {
  const blob = await compressImage(file, DISPLAY_MAX_EDGE, DISPLAY_JPEG_QUALITY);
  // Shown in the app as-is, so it must be a JPEG the browser could make (no HEIC pass-through here).
  if (!blob) throw new ImageDecodeError((file as File).name ?? '');
  return uploadJpeg(path, blob);
}

export async function setCollectionMembership(collectionId: string, recipeId: string, on: boolean) {
  await updateDoc(doc(db, 'collections', collectionId), {
    recipeIds: on ? arrayUnion(recipeId) : arrayRemove(recipeId),
    updatedAt: serverTimestamp(),
  });
}

export async function createCollection(uid: string, name: string, recipeIds: string[] = []) {
  const r = await addDoc(collection(db, 'collections'), { ownerUid: uid, name, recipeIds, sharedWith: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  return r.id;
}

/** Creates a manual label (rules: members may create status 'active' manual labels). */
export async function createManualLabel(id: string, uid: string, category: string, names: Record<string, string>) {
  await setDoc(doc(db, 'labels', id), { category, names, status: 'active', proposedBy: uid, createdAt: serverTimestamp() });
}

export function slugify(s: string): string {
  const base = s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  // Label ids must match ^[a-z0-9][a-z0-9-]{0,47}$ (firestore.rules) → cap at 48 chars.
  const capped = base.slice(0, 48).replace(/-+$/, '');
  return capped || `label-${Date.now().toString(36)}`;
}
