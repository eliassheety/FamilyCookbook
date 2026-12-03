// Private recipes ("try first"), several recipes per draft, nutrition, import hints.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  addDoc, arrayUnion, collection, deleteDoc, deleteField, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, type Firestore,
} from 'firebase/firestore';
import { ref, uploadBytes, getBytes, deleteObject, type FirebaseStorage } from 'firebase/storage';

let env: RulesTestEnvironment;
const as = (uid: string, email: string) => env.authenticatedContext(uid, { email, email_verified: true }).firestore() as unknown as Firestore;
const alice = () => as('alice', 'alice@fam.at');
const bob = () => as('bob', 'bob@fam.at');
const admin = () => as('admin', 'admin@fam.at');
const st = (uid: string, email: string) => env.authenticatedContext(uid, { email, email_verified: true }).storage() as unknown as FirebaseStorage;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const img = { contentType: 'image/jpeg' };

// Exactly what web/src/data/api.ts createRecipe() writes.
const clientRecipe = (uid: string, visibility: 'family' | 'private' = 'family', draftId?: string) => ({
  originalLanguage: 'de',
  text: { original: { title: 'Pizzateig', description: '', ingredients: [{ amount: 1.5, amountMax: 2, unit: 'cube', name: 'Germ' }], steps: ['x'], notes: '' } },
  servings: 4, prepMinutes: null, cookMinutes: null, totalMinutes: null,
  labels: [], removedLabels: [], manualLabels: [], source: { type: 'manual' }, flags: [],
  addedBy: uid, addedByName: uid, mainImage: null, originalImages: [], cookedCount: 0, commentCount: 0,
  deletedAt: null, deletedBy: null, visibility, ...(draftId ? { draftId } : {}),
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
});
const stored = (uid: string, visibility?: 'family' | 'private') => {
  const r: Record<string, unknown> = { ...clientRecipe(uid), createdAt: new Date(), updatedAt: new Date(), version: 1 };
  if (visibility) r.visibility = visibility;
  else delete r.visibility; // legacy recipe without the field
  return r;
};
const comment = (uid: string) => ({ authorUid: uid, authorName: uid, text: 'probiert', imagePaths: [], mentions: [], createdAt: serverTimestamp() });

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-kochbuch',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
    storage: { rules: readFileSync(new URL('../../storage.rules', import.meta.url), 'utf8') },
  });
});
afterAll(async () => env?.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'members/admin@fam.at'), { email: 'admin@fam.at', role: 'admin', uid: 'admin', addedAt: new Date() });
    await setDoc(doc(db, 'members/alice@fam.at'), { email: 'alice@fam.at', role: 'member', uid: 'alice', addedAt: new Date() });
    await setDoc(doc(db, 'members/bob@fam.at'), { email: 'bob@fam.at', role: 'member', uid: 'bob', addedAt: new Date() });
    await setDoc(doc(db, 'recipes/fam'), stored('alice', 'family'));
    await setDoc(doc(db, 'recipes/legacy'), stored('bob'));
    await setDoc(doc(db, 'recipes/priv'), stored('alice', 'private'));
    await setDoc(doc(db, 'recipes/priv/comments/c1'), { authorUid: 'alice', authorName: 'A', text: 'Test 1', imagePaths: [], mentions: [], createdAt: new Date() });
    await setDoc(doc(db, 'recipes/priv/versions/v1'), { snapshot: {}, changedBy: 'alice', createdAt: new Date() });
    await setDoc(doc(db, 'drafts/dMulti'), { ownerUid: 'alice', status: 'ready', via: 'photo', input: { imagePaths: [] }, createdAt: new Date(), updatedAt: new Date() });
    await setDoc(doc(db, 'collections/col'), { ownerUid: 'alice', name: 'Mine', recipeIds: [], sharedWith: ['bob'], createdAt: new Date(), updatedAt: new Date() });
    await setDoc(doc(db, 'collections/colBob'), { ownerUid: 'bob', name: 'Bobs', recipeIds: [], sharedWith: [], createdAt: new Date(), updatedAt: new Date() });
    const s = ctx.storage();
    await uploadBytes(ref(s, 'recipes/priv/main.jpg'), JPEG, img);
    await uploadBytes(ref(s, 'recipes/priv/thumb.jpg'), JPEG, img);
    await uploadBytes(ref(s, 'recipes/priv/original/0.jpg'), JPEG, img);
    await uploadBytes(ref(s, 'comments/priv/c1/0.jpg'), JPEG, img);
    await uploadBytes(ref(s, 'recipes/fam/main.jpg'), JPEG, img);
    await uploadBytes(ref(s, 'recipes/legacy/original/0.jpg'), JPEG, img);
    await uploadBytes(ref(s, 'uploads/alice/d1/0.jpg'), JPEG, img);
  });
});

describe('private recipes: reading', () => {
  it('only the author reads a private recipe — not other members, not admins', async () => {
    await assertSucceeds(getDoc(doc(alice(), 'recipes/priv')));
    await assertFails(getDoc(doc(bob(), 'recipes/priv')));
    await assertFails(getDoc(doc(admin(), 'recipes/priv')));
    // family + legacy (no field = family) stay readable for everyone
    await assertSucceeds(getDoc(doc(bob(), 'recipes/fam')));
    await assertSucceeds(getDoc(doc(alice(), 'recipes/legacy')));
    await assertSucceeds(getDoc(doc(bob(), 'recipes/does-not-exist')));
  });
  it('the two list queries the app runs work; an unfiltered list is refused', async () => {
    const fam = await assertSucceeds(getDocs(query(collection(bob(), 'recipes'), where('visibility', '==', 'family'))));
    expect(fam.docs.map((d) => d.id)).toEqual(['fam']);
    const own = await assertSucceeds(getDocs(query(collection(alice(), 'recipes'), where('addedBy', '==', 'alice'))));
    expect(own.docs.map((d) => d.id).sort()).toEqual(['fam', 'priv']);
    await assertSucceeds(getDocs(query(collection(admin(), 'recipes'), where('visibility', '==', 'family'))));
    await assertFails(getDocs(collection(bob(), 'recipes')));
    await assertFails(getDocs(query(collection(bob(), 'recipes'), where('addedBy', '==', 'alice'))));
    await assertFails(getDocs(query(collection(admin(), 'recipes'), where('visibility', '==', 'private'))));
  });
  it('comments and versions of a private recipe: author only', async () => {
    await assertSucceeds(getDocs(collection(alice(), 'recipes/priv/comments')));
    await assertFails(getDocs(collection(bob(), 'recipes/priv/comments')));
    await assertFails(getDocs(collection(admin(), 'recipes/priv/comments')));
    await assertSucceeds(getDocs(collection(bob(), 'recipes/fam/comments')));
    await assertSucceeds(getDocs(collection(alice(), 'recipes/priv/versions')));
    await assertFails(getDocs(collection(admin(), 'recipes/priv/versions')));
  });
});

describe('private recipes: writing', () => {
  it('a member creates a private recipe for herself; also from a draft', async () => {
    await assertSucceeds(setDoc(doc(bob(), 'recipes/p2'), clientRecipe('bob', 'private')));
    await assertFails(setDoc(doc(bob(), 'recipes/p3'), { ...clientRecipe('bob'), visibility: 'secret' }));
    await assertFails(setDoc(doc(bob(), 'recipes/p4'), { ...clientRecipe('bob', 'private'), publishedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(alice(), 'recipes/dMulti'), clientRecipe('alice', 'private', 'dMulti')));
  });
  it('only the author edits; admins cannot edit or trash a private recipe', async () => {
    await assertSucceeds(updateDoc(doc(alice(), 'recipes/priv'), { servings: 2, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(bob(), 'recipes/priv'), { servings: 3, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(admin(), 'recipes/priv'), { servings: 3, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(admin(), 'recipes/priv'), { deletedAt: serverTimestamp(), deletedBy: 'admin', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(admin(), 'recipes/fam'), { servings: 3, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(admin(), 'recipes/legacy'), { servings: 3, updatedAt: serverTimestamp() }));
  });
  it('sharing with the family: author only, private → family once, publishedAt = now; never back to private', async () => {
    await assertFails(updateDoc(doc(admin(), 'recipes/priv'), { visibility: 'family', publishedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), 'recipes/priv'), { visibility: 'family', updatedAt: serverTimestamp() })); // needs publishedAt
    await assertFails(updateDoc(doc(alice(), 'recipes/priv'), { visibility: 'family', publishedAt: new Date(2020, 1, 1), updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(alice(), 'recipes/priv'), { visibility: 'family', publishedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertSucceeds(getDoc(doc(bob(), 'recipes/priv')));
    await assertFails(updateDoc(doc(alice(), 'recipes/priv'), { visibility: 'private', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), 'recipes/fam'), { visibility: 'private', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(bob(), 'recipes/legacy'), { visibility: 'private', updatedAt: serverTimestamp() }));
    // publishedAt can't be faked on a family recipe
    await assertFails(updateDoc(doc(alice(), 'recipes/fam'), { publishedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    // dropping the field of a private recipe would make it "family" — refused
    await assertSucceeds(setDoc(doc(bob(), 'recipes/p5'), clientRecipe('bob', 'private')));
    await assertFails(updateDoc(doc(bob(), 'recipes/p5'), { visibility: deleteField(), updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(bob(), 'recipes/legacy'), { visibility: 'family', updatedAt: serverTimestamp() })); // explicit default is a no-op
  });
  it('comments on private recipes: only the author', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'recipes/priv/comments/c2'), comment('alice')));
    await assertFails(setDoc(doc(bob(), 'recipes/priv/comments/c3'), comment('bob')));
    await assertFails(setDoc(doc(admin(), 'recipes/priv/comments/c4'), comment('admin')));
    await assertFails(deleteDoc(doc(admin(), 'recipes/priv/comments/c1')));
    await assertSucceeds(deleteDoc(doc(alice(), 'recipes/priv/comments/c1')));
  });
  it('no suggestions on private recipes', async () => {
    const s = (uid: string, recipeId: string) => ({ recipeId, suggestedBy: uid, suggestedByName: uid, baseVersion: 1, status: 'open', createdAt: serverTimestamp(), proposed: { text: { original: { title: 'x', ingredients: [], steps: [] } }, source: { type: 'manual' } } });
    await assertFails(addDoc(collection(bob(), 'suggestions'), s('bob', 'priv')));
    await assertFails(addDoc(collection(alice(), 'suggestions'), s('alice', 'priv')));
    await assertSucceeds(addDoc(collection(bob(), 'suggestions'), s('bob', 'fam')));
    await assertSucceeds(addDoc(collection(alice(), 'suggestions'), s('alice', 'legacy')));
  });
  it('favorites and private notes on a private recipe: only its author', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/favorites/priv'), { createdAt: serverTimestamp() }));
    await assertFails(setDoc(doc(bob(), 'users/bob/favorites/priv'), { createdAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(bob(), 'users/bob/favorites/fam'), { createdAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(alice(), 'users/alice/notes/priv'), { text: 'weniger Salz', updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(bob(), 'users/bob/notes/priv'), { text: 'x', updatedAt: serverTimestamp() }));
  });
  it('cookbooks: a private recipe only goes into its author’s own cookbooks', async () => {
    await assertSucceeds(updateDoc(doc(alice(), 'collections/col'), { recipeIds: arrayUnion('priv'), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(bob(), 'collections/colBob'), { recipeIds: arrayUnion('priv'), updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(bob(), 'collections/colBob'), { recipeIds: arrayUnion('fam'), updatedAt: serverTimestamp() }));
    // Prepending/inserting a private recipe before an existing visible one must be refused (prefix check).
    await assertFails(updateDoc(doc(bob(), 'collections/colBob'), { recipeIds: ['priv', 'fam'], updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(bob(), 'collections/colBob'), { recipeIds: arrayUnion('legacy'), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(bob(), 'collections/colBob'), { recipeIds: ['fam', 'legacy', 'priv'], updatedAt: serverTimestamp() })); // bulk add refused
    await assertSucceeds(updateDoc(doc(bob(), 'collections/colBob'), { recipeIds: [], name: 'Leer', updatedAt: serverTimestamp() })); // removing is fine
    await assertFails(addDoc(collection(bob(), 'collections'), { ownerUid: 'bob', name: 'x', recipeIds: ['priv'], sharedWith: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertSucceeds(addDoc(collection(alice(), 'collections'), { ownerUid: 'alice', name: 'x', recipeIds: ['priv'], sharedWith: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  });
});

describe('private recipes: storage', () => {
  it('images of a private recipe are readable by its author only', async () => {
    for (const p of ['recipes/priv/main.jpg', 'recipes/priv/thumb.jpg', 'recipes/priv/original/0.jpg', 'comments/priv/c1/0.jpg']) {
      await assertSucceeds(getBytes(ref(st('alice', 'alice@fam.at'), p)));
      await assertFails(getBytes(ref(st('bob', 'bob@fam.at'), p)));
      await assertFails(getBytes(ref(st('admin', 'admin@fam.at'), p)));
    }
    await assertSucceeds(getBytes(ref(st('bob', 'bob@fam.at'), 'recipes/fam/main.jpg')));
    await assertSucceeds(getBytes(ref(st('alice', 'alice@fam.at'), 'recipes/legacy/original/0.jpg')));
  });
  it('orphaned files of a missing/deleted recipe fail closed (no read or comment upload)', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const s = ctx.storage();
      await uploadBytes(ref(s, 'recipes/gone/main.jpg'), JPEG, img);
      await uploadBytes(ref(s, 'recipes/gone/original/0.jpg'), JPEG, img);
      await uploadBytes(ref(s, 'comments/gone/c1/0.jpg'), JPEG, img);
    });
    for (const p of ['recipes/gone/main.jpg', 'recipes/gone/original/0.jpg', 'comments/gone/c1/0.jpg']) {
      await assertFails(getBytes(ref(st('bob', 'bob@fam.at'), p)));
      await assertFails(getBytes(ref(st('admin', 'admin@fam.at'), p)));
    }
    await assertFails(uploadBytes(ref(st('bob', 'bob@fam.at'), 'comments/gone/c2/0.jpg'), JPEG, img));
  });
  it('import uploads are readable by their owner only', async () => {
    await assertSucceeds(getBytes(ref(st('alice', 'alice@fam.at'), 'uploads/alice/d1/0.jpg')));
    await assertFails(getBytes(ref(st('bob', 'bob@fam.at'), 'uploads/alice/d1/0.jpg')));
  });
  it('admins cannot replace the main photo of a private recipe; comment photos only by the author', async () => {
    await assertFails(uploadBytes(ref(st('admin', 'admin@fam.at'), 'recipes/priv/main.jpg'), JPEG, img));
    await assertSucceeds(uploadBytes(ref(st('alice', 'alice@fam.at'), 'recipes/priv/main.jpg'), JPEG, img));
    await assertFails(uploadBytes(ref(st('bob', 'bob@fam.at'), 'comments/priv/new/0.jpg'), JPEG, img));
    await assertSucceeds(uploadBytes(ref(st('admin', 'admin@fam.at'), 'recipes/fam/main.jpg'), JPEG, img));
    // Private recipe voice audio: author only (not even admins); family recipe audio: author or admin
    const audio = { contentType: 'audio/webm' };
    await assertSucceeds(uploadBytes(ref(st('alice', 'alice@fam.at'), 'recipes/priv/audio/v1.webm'), JPEG, audio));
    await assertFails(uploadBytes(ref(st('admin', 'admin@fam.at'), 'recipes/priv/audio/v2.webm'), JPEG, audio));
    await assertFails(getBytes(ref(st('bob', 'bob@fam.at'), 'recipes/priv/audio/v1.webm')));
    await assertFails(getBytes(ref(st('admin', 'admin@fam.at'), 'recipes/priv/audio/v1.webm')));
    await assertSucceeds(getBytes(ref(st('alice', 'alice@fam.at'), 'recipes/priv/audio/v1.webm')));
    await assertFails(deleteObject(ref(st('admin', 'admin@fam.at'), 'recipes/priv/audio/v1.webm')));
    await assertSucceeds(deleteObject(ref(st('alice', 'alice@fam.at'), 'recipes/priv/audio/v1.webm')));
    await assertSucceeds(uploadBytes(ref(st('admin', 'admin@fam.at'), 'recipes/fam/audio/v1.webm'), JPEG, audio));
    await assertSucceeds(getBytes(ref(st('bob', 'bob@fam.at'), 'recipes/fam/audio/v1.webm')));
  });
});

describe('several recipes from one draft', () => {
  it('recipe ids <draftId> and <draftId>-<n> are claimable by the draft owner only', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'recipes/dMulti'), clientRecipe('alice', 'family', 'dMulti')));
    await assertSucceeds(setDoc(doc(alice(), 'recipes/dMulti-1'), clientRecipe('alice', 'family', 'dMulti')));
    await assertSucceeds(setDoc(doc(alice(), 'recipes/dMulti-12'), clientRecipe('alice', 'private', 'dMulti')));
    await assertFails(setDoc(doc(alice(), 'recipes/dMulti-0'), clientRecipe('alice', 'family', 'dMulti')));
    await assertFails(setDoc(doc(alice(), 'recipes/dMulti-123'), clientRecipe('alice', 'family', 'dMulti')));
    await assertFails(setDoc(doc(alice(), 'recipes/dMultiX-1'), clientRecipe('alice', 'family', 'dMulti')));
    await assertFails(setDoc(doc(alice(), 'recipes/x-dMulti-1'), clientRecipe('alice', 'family', 'dMulti')));
    await assertFails(setDoc(doc(bob(), 'recipes/dMulti-2'), clientRecipe('bob', 'family', 'dMulti')));
  });
});

describe('nutrition and import hints', () => {
  const nutrition = (extra: Record<string, unknown> = {}) => ({
    perServing: { kcal: 512, protein: 14.5, carbs: 80, sugar: 2.1, fat: 12, saturatedFat: 2, fiber: 3.2, salt: 1.25 },
    source: 'ai', servings: 4, confidence: 'medium', updatedAt: serverTimestamp(), ...extra,
  });
  it('creating a recipe from a draft with full nutrition and 120 ingredients stays within the rules expression budget', async () => {
    const bigIngredients = Array.from({ length: 120 }, (_, i) => ({ amount: i + 1, unit: 'g', name: `Zutat ${i + 1}` }));
    const r = {
      ...clientRecipe('alice', 'private', 'dMulti'),
      text: { original: { title: 'Großes Rezept', description: 'Viel', ingredients: bigIngredients, steps: ['Mischen', 'Backen'], notes: '' } },
      nutrition: nutrition(),
    };
    await assertSucceeds(setDoc(doc(alice(), 'recipes/dMulti'), r));
    await assertSucceeds(updateDoc(doc(alice(), 'recipes/dMulti'), { visibility: 'family', publishedAt: serverTimestamp(), nutrition: nutrition({ source: 'manual' }), updatedAt: serverTimestamp() }));
  });
  it('author stores nutrition per serving; shape is validated', async () => {
    await assertSucceeds(updateDoc(doc(alice(), 'recipes/fam'), { nutrition: nutrition(), updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(alice(), 'recipes/fam'), { nutrition: nutrition({ source: 'manual', perServing: { kcal: 400, protein: null, carbs: null, sugar: null, fat: null, saturatedFat: null, fiber: null, salt: null } }), updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(alice(), 'recipes/fam'), { nutrition: null, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), 'recipes/fam'), { nutrition: nutrition({ source: 'guess' }), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), 'recipes/fam'), { nutrition: nutrition({ perServing: { kcal: -5 } }), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), 'recipes/fam'), { nutrition: nutrition({ perServing: { kcal: 'viel' } }), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), 'recipes/fam'), { nutrition: nutrition({ perServing: { vitaminC: 3 } }), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice(), 'recipes/fam'), { nutrition: nutrition({ hack: true }), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(bob(), 'recipes/fam'), { nutrition: nutrition(), updatedAt: serverTimestamp() }));
  });
  it('drafts accept an optional recipe name and note, and restrict imagePaths to own uploads/', async () => {
    const d = { ownerUid: 'bob', status: 'processing', via: 'photo', input: { imagePaths: ['uploads/bob/n1/0.jpg', 'uploads/bob/n1/1.heic'], name: 'Omas Pizzateig', note: 'nur das linke Rezept' }, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    await assertSucceeds(setDoc(doc(bob(), 'drafts/n1'), d));
    await assertFails(setDoc(doc(bob(), 'drafts/n2'), { ...d, input: { name: 'x'.repeat(201) } }));
    await assertFails(setDoc(doc(bob(), 'drafts/n3'), { ...d, input: { note: 'x'.repeat(501) } }));
    await assertFails(setDoc(doc(bob(), 'drafts/n4'), { ...d, input: { hint: 'x' } }));
    // IDOR prevention: cannot reference another member's uploads or any recipe original photo.
    await assertFails(setDoc(doc(bob(), 'drafts/idor1'), { ...d, input: { imagePaths: ['recipes/priv/original/0.jpg'] } }));
    await assertFails(setDoc(doc(bob(), 'drafts/idor2'), { ...d, input: { imagePaths: ['uploads/alice/d1/0.jpg'] } }));
    await assertFails(setDoc(doc(bob(), 'drafts/idor3'), { ...d, input: { imagePaths: ['uploads/bob/../alice/0.jpg'] } }));
    await assertFails(setDoc(doc(bob(), 'drafts/idor4'), { ...d, input: { imagePaths: ['uploads/bob/d1/..'] } }));
    await assertFails(updateDoc(doc(bob(), 'drafts/n1'), { input: { imagePaths: ['recipes/priv/original/0.jpg'] }, updatedAt: serverTimestamp() }));
  });
});

describe('import "just for me"', () => {
  it('a draft may carry visibility private', async () => {
    const d = { ownerUid: 'bob', status: 'processing', via: 'paste', input: { text: 'x' }, visibility: 'private', createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    await assertSucceeds(setDoc(doc(bob(), 'drafts/v1'), d));
    await assertFails(setDoc(doc(bob(), 'drafts/v2'), { ...d, visibility: 'everyone' }));
  });
});

describe('import upload formats (client re-encodes everything else to JPEG)', () => {
  it('uploads accept JPEG/PNG/WebP and HEIC/HEIF (converted server-side); AVIF, GIF, octet-stream are refused', async () => {
    const s = st('alice', 'alice@fam.at');
    for (const [i, type] of ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].entries())
      await assertSucceeds(uploadBytes(ref(s, `uploads/alice/dx/${i}.img`), JPEG, { contentType: type }));
    for (const [i, type] of ['image/avif', 'image/gif', 'application/octet-stream', 'image/bmp'].entries())
      await assertFails(uploadBytes(ref(s, `uploads/alice/dy/${i}.img`), JPEG, { contentType: type }));
  });
});
