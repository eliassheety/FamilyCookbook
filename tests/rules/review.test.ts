// Independent review: tests that demonstrate issues (and pin client payloads against the rules).
// Former "ISSUE:" tests were flipped after the fixes and are kept as "FIXED:" regression tests.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  addDoc, arrayUnion, collection, doc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, type Firestore,
} from 'firebase/firestore';
import { ref, uploadBytes, type FirebaseStorage } from 'firebase/storage';

let env: RulesTestEnvironment;
const as = (uid: string, email: string, verified = true) =>
  env.authenticatedContext(uid, { email, email_verified: verified }).firestore() as unknown as Firestore;
const alice = () => as('alice', 'alice@fam.at');
const bob = () => as('bob', 'bob@fam.at');
const admin = () => as('admin', 'admin@fam.at');
const eve = () => as('eve', 'eve@else.at');
const st = (uid: string, email: string) => env.authenticatedContext(uid, { email, email_verified: true }).storage() as unknown as FirebaseStorage;

// Exactly what web/src/data/api.ts createRecipe() writes.
const clientRecipe = (uid: string, draftId?: string) => ({
  originalLanguage: 'de',
  text: { original: { title: 'Strudel', description: '', ingredients: [], steps: ['x'], notes: '' } },
  servings: 4, prepMinutes: null, cookMinutes: null, totalMinutes: null,
  labels: [], removedLabels: [], manualLabels: [], source: { type: 'manual' }, flags: [],
  addedBy: uid, addedByName: uid, mainImage: null, originalImages: [], cookedCount: 0, commentCount: 0,
  deletedAt: null, deletedBy: null, ...(draftId ? { draftId } : {}),
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
});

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
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'members/admin@fam.at'), { email: 'admin@fam.at', role: 'admin', uid: 'admin', addedAt: new Date() });
    await setDoc(doc(db, 'members/alice@fam.at'), { email: 'alice@fam.at', role: 'member', uid: 'alice', addedAt: new Date() });
    await setDoc(doc(db, 'members/bob@fam.at'), { email: 'bob@fam.at', role: 'member', uid: 'bob', addedAt: new Date() });
    await setDoc(doc(db, 'recipes/r1'), { ...clientRecipe('alice'), createdAt: new Date(), updatedAt: new Date(), version: 1 });
    await setDoc(doc(db, 'drafts/dAlice'), { ownerUid: 'alice', status: 'ready', via: 'paste', input: { text: 'x' }, createdAt: new Date(), updatedAt: new Date() });
    await setDoc(doc(db, 'accessRequests/ar1'), { email: 'eve@else.at', type: 'self', requesterUid: 'eve', status: 'open', createdAt: new Date() });
  });
});

describe('review', () => {
  it('client payloads pass: createRecipe from draft, trash, restore (admin), draft saved', async () => {
    await assertSucceeds(setDoc(doc(alice(), 'recipes/dAlice'), clientRecipe('alice', 'dAlice')));
    await assertSucceeds(updateDoc(doc(alice(), 'drafts/dAlice'), { status: 'saved', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(alice(), 'recipes/r1'), { deletedAt: serverTimestamp(), deletedBy: 'alice', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(admin(), 'recipes/r1'), { deletedAt: null, deletedBy: null, updatedAt: serverTimestamp() }));
  });

  it('FIXED: NoAccess "already requested" query (with type==self) is allowed for the requester', async () => {
    // Exactly the query web/src/pages/NoAccess.tsx runs.
    const s = await assertSucceeds(getDocs(query(collection(eve(), 'accessRequests'), where('type', '==', 'self'), where('requesterUid', '==', 'eve'), where('status', '==', 'open'))));
    expect(s.size).toBe(1);
    // Without the type filter the rules cannot prove the query safe.
    await assertFails(getDocs(query(collection(eve(), 'accessRequests'), where('requesterUid', '==', 'eve'), where('status', '==', 'open'))));
  });

  it('FIXED: another member cannot squat a draft id as recipe id', async () => {
    await assertFails(setDoc(doc(bob(), 'recipes/dAlice'), clientRecipe('bob', 'dAlice')));
    await assertFails(setDoc(doc(bob(), 'recipes/rx'), clientRecipe('bob', 'dAlice'))); // draftId must equal recipe id
    await assertFails(setDoc(doc(alice(), 'recipes/rx'), clientRecipe('alice', 'dAlice')));
    await assertFails(setDoc(doc(alice(), 'recipes/dNope'), clientRecipe('alice', 'dNope'))); // draft must exist
    await assertSucceeds(setDoc(doc(alice(), 'recipes/dAlice'), clientRecipe('alice', 'dAlice')));
    await assertSucceeds(setDoc(doc(bob(), 'recipes/rManual'), clientRecipe('bob'))); // manual recipe: no draftId
  });

  // Mitigated outside the rules: the UI renders names from uid (personByUid) and functions' emails use
  // users/{uid}.displayName — stored *Name fields are only a fallback. Rules still only size-check them.
  it('MITIGATED: stored display names are not trusted (rules only size-check them)', async () => {
    await assertSucceeds(setDoc(doc(bob(), 'recipes/r1/comments/c9'), {
      authorUid: 'bob', authorName: 'Oma (Admin)', text: 'hi', imagePaths: [], mentions: [], createdAt: serverTimestamp(), editedAt: null,
    }));
    await assertSucceeds(setDoc(doc(bob(), 'recipes/rb'), { ...clientRecipe('bob'), addedByName: 'Alice' }));
  });

  it('FIXED: suggestion "proposed" is validated — missing text / garbage types rejected', async () => {
    await assertFails(addDoc(collection(bob(), 'suggestions'), {
      recipeId: 'r1', suggestedBy: 'bob', suggestedByName: 'Bob', proposed: { servings: 2 }, baseVersion: 1, status: 'open', createdAt: serverTimestamp(),
    }));
    await assertFails(addDoc(collection(bob(), 'suggestions'), {
      recipeId: 'r1', suggestedBy: 'bob', suggestedByName: 'Bob', baseVersion: 1, status: 'open', createdAt: serverTimestamp(),
      proposed: { text: { original: { title: { x: 1 }, ingredients: 'nope', steps: 5 } }, source: { type: 'evil', extra: 'x'.repeat(50000) }, labels: ['x'] },
    }));
    const base = { recipeId: 'r1', suggestedBy: 'bob', suggestedByName: 'Bob', baseVersion: 1, status: 'open', createdAt: serverTimestamp() };
    const okText = { original: { title: 'Strudel', ingredients: [], steps: ['x'] } };
    await assertFails(addDoc(collection(bob(), 'suggestions'), { ...base, proposed: { text: okText, source: { type: 'evil' } } }));
    await assertFails(addDoc(collection(bob(), 'suggestions'), { ...base, proposed: { text: okText, source: { type: 'manual' }, servings: 'lots' } }));
    await assertFails(addDoc(collection(bob(), 'suggestions'), { ...base, proposed: { text: okText, source: { type: 'manual' }, labels: 'x' } }));
    await assertFails(addDoc(collection(bob(), 'suggestions'), { ...base, proposed: { text: { original: { title: '' } }, source: { type: 'manual' } } }));
    // Exactly what RecipeEditPage sends.
    await assertSucceeds(addDoc(collection(bob(), 'suggestions'), {
      ...base, message: 'Mehr Zucker',
      proposed: { text: { ...okText, de: okText.original }, servings: 4, prepMinutes: null, cookMinutes: 10, totalMinutes: null, labels: ['sweets'], source: { type: 'url', url: 'https://x.at/a', name: 'X' } },
    }));
  });

  it('author (non-admin) can list open suggestions on her recipe (RecipeView panel query)', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'suggestions/s1'), { recipeId: 'r1', suggestedBy: 'bob', suggestedByName: 'Bob', proposed: {}, baseVersion: 1, status: 'open', createdAt: new Date() });
    });
    const s = await assertSucceeds(getDocs(query(collection(alice(), 'suggestions'), where('recipeId', '==', 'r1'), where('status', '==', 'open'))));
    expect(s.size).toBe(1);
  });

  it('aiUsage counters are functions-only', async () => {
    await assertFails(getDocs(collection(alice(), 'aiUsage')));
    await assertFails(setDoc(doc(alice(), 'aiUsage/alice_2026-01-01'), { count: 0 }));
  });

  it('FIXED: no client can add files to the original/ folder (functions only)', async () => {
    await assertFails(uploadBytes(ref(st('alice', 'alice@fam.at'), 'recipes/r1/original/98.jpg'), new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3, 4, 5]), { contentType: 'image/jpeg' }));
    await assertFails(uploadBytes(ref(st('bob', 'bob@fam.at'), 'recipes/r1/original/99.jpg'), new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3, 4, 5]), { contentType: 'image/jpeg' }));
  });

  it('collections: share + shared-with query work; shared user cannot edit', async () => {
    const id = (await addDoc(collection(alice(), 'collections'), { ownerUid: 'alice', name: 'Weihnachten', recipeIds: [], sharedWith: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp() })).id;
    await assertSucceeds(updateDoc(doc(alice(), 'collections', id), { sharedWith: ['bob'], updatedAt: serverTimestamp() }));
    await assertSucceeds(getDocs(query(collection(bob(), 'collections'), where('sharedWith', 'array-contains', 'bob'))));
    await assertFails(updateDoc(doc(bob(), 'collections', id), { recipeIds: arrayUnion('r1'), updatedAt: serverTimestamp() }));
    await assertFails(getDocs(query(collection(admin(), 'collections'), where('ownerUid', '==', 'alice'))));
  });
});
