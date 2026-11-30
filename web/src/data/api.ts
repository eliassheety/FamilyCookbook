import {
  addDoc, arrayRemove, arrayUnion, collection, deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc,
} from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';
import type { Draft, ImportInput, Lang, Recipe, Suggestion } from '@shared/types';
import { AI_CALL_TIMEOUT, call, db, storage } from '../firebase';
import { compressImage } from '../lib/image';
import { DISPLAY_JPEG_QUALITY, DISPLAY_MAX_EDGE, IMPORT_JPEG_QUALITY, IMPORT_MAX_EDGE } from '../config';

export type EditableRecipe = Pick<
  Recipe,
  'originalLanguage' | 'text' | 'servings' | 'prepMinutes' | 'cookMinutes' | 'totalMinutes' | 'labels' | 'removedLabels' | 'manualLabels' | 'source' | 'flags'
>;

async function uploadJpeg(path: string, blob: Blob) {
  await uploadBytes(ref(storage, path), blob, { contentType: blob.type || 'image/jpeg', cacheControl: 'public, max-age=31536000' });
  return path;
}

/** Import flow step 1 (docs/ARCHITECTURE.md): upload photos, then create the draft. Returns the draft id. */
export async function createDraft(opts: {
  uid: string;
  via: Draft['via'];
  input: Omit<ImportInput, 'imagePaths'>;
  files: Blob[];
  onProgress?: (n: number, total: number) => void;
}): Promise<string> {
  const draftRef = doc(collection(db, 'drafts'));
  const imagePaths: string[] = [];
  for (let i = 0; i < opts.files.length; i++) {
    opts.onProgress?.(i + 1, opts.files.length);
    const blob = await compressImage(opts.files[i], IMPORT_MAX_EDGE, IMPORT_JPEG_QUALITY);
    imagePaths.push(await uploadJpeg(`uploads/${opts.uid}/${draftRef.id}/${i}.jpg`, blob));
  }
  const input: ImportInput = { ...opts.input, imagePaths: imagePaths.length ? imagePaths : undefined };
  await setDoc(draftRef, {
    ownerUid: opts.uid,
    status: 'processing',
    via: opts.via,
    input,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return draftRef.id;
}

export async function setDraftStatus(id: string, status: 'saved' | 'discarded') {
  await updateDoc(doc(db, 'drafts', id), { status, updatedAt: serverTimestamp() });
}

/**
 * Creates a recipe. For imported drafts the recipe id = draft id, so onRecipeCreated can find
 * the draft (result.imageUrl, uploads) — see report.
 */
export async function createRecipe(opts: { id?: string; data: EditableRecipe; uid: string; name: string; originalImages: string[] }): Promise<string> {
  const r = opts.id ? doc(db, 'recipes', opts.id) : doc(collection(db, 'recipes'));
  const recipe: Omit<Recipe, 'createdAt' | 'updatedAt' | 'version'> & Record<string, unknown> = {
    ...opts.data,
    addedBy: opts.uid,
    addedByName: opts.name,
    mainImage: null,
    originalImages: opts.originalImages,
    cookedCount: 0,
    commentCount: 0,
    deletedAt: null,
    deletedBy: null,
    // version is initialised by onRecipeCreated; draftId lets it find the draft's image + uploads
    ...(opts.id ? { draftId: opts.id } : {}),
  };
  await setDoc(r, { ...recipe, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  return r.id;
}

/**
 * Manual recipes (no draft → no AI pipeline): translate the original after saving and fill in
 * text.de/en/ar that are still empty (never overwrites a translation the user wrote).
 */
export async function autoTranslateRecipe(id: string, data: EditableRecipe): Promise<void> {
  const targets = (['de', 'en', 'ar'] as Lang[]).filter((l) => l !== data.originalLanguage);
  const isEmpty = (t: Recipe['text'][Lang] | undefined) => !t?.title?.trim();
  if (!targets.some((l) => isEmpty(data.text[l]))) return;
  const res = await call('translateRecipe', { text: data.text.original, from: data.originalLanguage }, { timeout: AI_CALL_TIMEOUT });
  const cur = (await getDoc(doc(db, 'recipes', id))).data() as Recipe | undefined;
  if (!cur || cur.deletedAt) return;
  const upd: Record<string, unknown> = {};
  for (const l of targets) if (isEmpty(cur.text?.[l]) && res[l]?.title) upd[`text.${l}`] = res[l];
  if (Object.keys(upd).length) await updateDoc(doc(db, 'recipes', id), { ...upd, updatedAt: serverTimestamp() });
}

export async function updateRecipe(id: string, data: Partial<EditableRecipe> & { mainImage?: string | null }) {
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
