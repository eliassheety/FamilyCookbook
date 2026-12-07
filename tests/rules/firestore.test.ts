import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc, collection, getDocs, query, where, serverTimestamp,
  type Firestore,
} from 'firebase/firestore';

let env: RulesTestEnvironment;

const USERS = {
  admin: { uid: 'admin', email: 'admin@fam.at' },
  alice: { uid: 'alice', email: 'alice@fam.at' },
  bob: { uid: 'bob', email: 'bob@fam.at' },
  eve: { uid: 'eve', email: 'eve@else.at' }, // verified, not a member
  unv: { uid: 'unv', email: 'unv@fam.at' }, // member email but NOT verified
};

function as(name: keyof typeof USERS, verified = name !== 'unv'): Firestore {
  const u = USERS[name];
  return env.authenticatedContext(u.uid, { email: u.email, email_verified: verified }).firestore() as unknown as Firestore;
}
const anon = () => env.unauthenticatedContext().firestore() as unknown as Firestore;

const recipe = (addedBy: string) => ({
  originalLanguage: 'de',
  text: { original: { title: 'Apfelstrudel', ingredients: [], steps: ['Backen'] } },
  labels: [], removedLabels: [], manualLabels: [],
  source: { type: 'manual' },
  addedBy, addedByName: addedBy,
  originalImages: [], flags: [],
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-kochbuch',
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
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
    await setDoc(doc(db, 'members/unv@fam.at'), { email: 'unv@fam.at', role: 'member', addedAt: new Date() });
    await setDoc(doc(db, 'recipes/r1'), { ...recipe('alice'), createdAt: new Date(), updatedAt: new Date(), commentCount: 0, cookedCount: 0, version: 1, deletedAt: null });
    await setDoc(doc(db, 'recipes/r1/comments/c1'), { authorUid: 'alice', authorName: 'A', text: 'lecker', imagePaths: [], mentions: [], createdAt: new Date() });
    await setDoc(doc(db, 'drafts/d1'), { ownerUid: 'alice', status: 'ready', via: 'paste', input: { text: 'x' }, createdAt: new Date(), updatedAt: new Date() });
    await setDoc(doc(db, 'importTokens/h1'), { uid: 'alice', label: 'iPhone', revoked: false, createdAt: new Date() });
    await setDoc(doc(db, 'users/alice/importTokens/t1'), { label: 'iPhone', revoked: false, createdAt: new Date() });
    await setDoc(doc(db, 'accessRequests/ar1'), { email: 'eve@else.at', type: 'self', requesterUid: 'eve', status: 'open', createdAt: new Date() });
    await setDoc(doc(db, 'accessRequests/ar2'), { email: 'x@y.at', type: 'referral', referredBy: 'alice', status: 'open', createdAt: new Date() });
    await setDoc(doc(db, 'labels/sweets'), { category: 'type', names: { de: 'Süßes', en: 'Sweets', ar: 'حلويات' }, status: 'active', createdAt: new Date() });
  });
});

describe('non-members', () => {
  it('anonymous and verified non-members cannot read anything', async () => {
    for (const db of [anon(), as('eve'), as('unv')]) {
      await assertFails(getDoc(doc(db, 'recipes/r1')));
      await assertFails(getDocs(collection(db, 'recipes')));
      await assertFails(getDoc(doc(db, 'recipes/r1/comments/c1')));
      await assertFails(getDoc(doc(db, 'labels/sweets')));
      await assertFails(getDoc(doc(db, 'users/alice')));
      await assertFails(getDocs(collection(db, 'members')));
    }
  });
  it('cannot create recipes, comments, drafts or labels', async () => {
    const db = as('eve');
    await assertFails(setDoc(doc(db, 'recipes/x'), recipe('eve')));
    await assertFails(setDoc(doc(db, 'drafts/x'), { ownerUid: 'eve', status: 'processing', via: 'paste', input: {}, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(db, 'labels/foo'), { category: 'type', names: { de: 'a', en: 'a', ar: 'a' }, status: 'active', proposedBy: 'eve', createdAt: serverTimestamp() }));
  });
  it('unverified email with a member doc is still denied', async () => {
    await assertFails(getDoc(doc(as('unv'), 'recipes/r1')));
  });
  it('can check own member entry only', async () => {
    await assertSucceeds(getDoc(doc(as('eve'), 'members/eve@else.at')));
    await assertFails(getDoc(doc(as('eve'), 'members/alice@fam.at')));
  });
});

describe('members & roles', () => {
  it('members read members but cannot write (no self-promotion)', async () => {
    const db = as('alice');
    await assertSucceeds(getDoc(doc(db, 'members/bob@fam.at')));
    await assertFails(updateDoc(doc(db, 'members/alice@fam.at'), { role: 'admin' }));
    await assertFails(setDoc(doc(db, 'members/new@fam.at'), { email: 'new@fam.at', role: 'member', addedAt: serverTimestamp() }));
    await assertFails(setDoc(doc(as('eve'), 'members/eve@else.at'), { email: 'eve@else.at', role: 'admin', addedAt: serverTimestamp() }));
    // even admins write members only via functions
    await assertFails(updateDoc(doc(as('admin'), 'members/bob@fam.at'), { role: 'admin' }));
  });
  it('users can only write their own profile with their own email', async () => {
    const good = { email: 'alice@fam.at', displayName: 'Alice', language: 'de', createdAt: serverTimestamp() };
    await assertSucceeds(setDoc(doc(as('alice'), 'users/alice'), good));
    await assertFails(setDoc(doc(as('alice'), 'users/bob'), { ...good, email: 'bob@fam.at' }));
    await assertFails(setDoc(doc(as('bob'), 'users/bob'), { ...good, email: 'alice@fam.at' }));
    await assertFails(setDoc(doc(as('bob'), 'users/bob'), { ...good, email: 'bob@fam.at', role: 'admin' }));
  });
});

describe('import tokens', () => {
  it('no client can read importTokens; owner reads only metadata', async () => {
    await assertFails(getDoc(doc(as('alice'), 'importTokens/h1')));
    await assertFails(getDocs(collection(as('admin'), 'importTokens')));
    await assertFails(setDoc(doc(as('alice'), 'importTokens/h2'), { uid: 'alice', revoked: false }));
    await assertSucceeds(getDoc(doc(as('alice'), 'users/alice/importTokens/t1')));
    await assertFails(getDoc(doc(as('bob'), 'users/alice/importTokens/t1')));
    await assertFails(updateDoc(doc(as('alice'), 'users/alice/importTokens/t1'), { revoked: false }));
  });
});

describe('recipes', () => {
  it('member creates own recipe; cannot spoof author, counters or version', async () => {
    const db = as('bob');
    await assertSucceeds(setDoc(doc(db, 'recipes/new1'), recipe('bob')));
    await assertFails(setDoc(doc(db, 'recipes/new2'), recipe('alice')));
    await assertFails(setDoc(doc(db, 'recipes/new3'), { ...recipe('bob'), commentCount: 5 }));
    await assertFails(setDoc(doc(db, 'recipes/new4'), { ...recipe('bob'), version: 7 }));
    await assertFails(setDoc(doc(db, 'recipes/new5'), { ...recipe('bob'), hacked: true }));
  });
  it("member can't edit others' recipe; author and admin can", async () => {
    await assertFails(updateDoc(doc(as('bob'), 'recipes/r1'), { servings: 4, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'recipes/r1'), { servings: 4, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('admin'), 'recipes/r1'), { servings: 6, updatedAt: serverTimestamp() }));
  });
  it('author cannot change addedBy, createdAt, counters or version', async () => {
    const db = as('alice');
    await assertFails(updateDoc(doc(db, 'recipes/r1'), { addedBy: 'bob', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'recipes/r1'), { commentCount: 99, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'recipes/r1'), { version: 99, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db, 'recipes/r1'), { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  });
  it('soft delete by author with deletedBy = self; no hard delete', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'recipes/r1'), { deletedAt: serverTimestamp(), deletedBy: 'bob', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'recipes/r1'), { deletedAt: serverTimestamp(), deletedBy: 'alice', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'recipes/r1'), { deletedAt: null, deletedBy: null, updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(as('alice'), 'recipes/r1')));
    await assertFails(deleteDoc(doc(as('admin'), 'recipes/r1')));
  });
  it('thumbnail fields are functions-only: absent/null on create, unchanged on update', async () => {
    const db = as('bob');
    await assertSucceeds(setDoc(doc(db, 'recipes/t1'), { ...recipe('bob'), thumbImage: null, thumbFor: null }));
    await assertFails(setDoc(doc(db, 'recipes/t2'), { ...recipe('bob'), thumbImage: 'recipes/t2/thumb.jpg' }));
    await assertFails(setDoc(doc(db, 'recipes/t3'), { ...recipe('bob'), thumbFor: 'recipes/t3/main.jpg' }));
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'recipes/r1'), { mainImage: 'recipes/r1/main.jpg', thumbImage: 'recipes/r1/thumb.jpg', thumbFor: 'recipes/r1/main.jpg', updatedBy: 'system' });
    });
    const alice = as('alice');
    // normal edits (incl. changing mainImage) keep working while the system-written fields exist
    await assertSucceeds(updateDoc(doc(alice, 'recipes/r1'), { servings: 2, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(alice, 'recipes/r1'), { mainImage: 'comments/r1/c1/0.jpg', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice, 'recipes/r1'), { thumbImage: 'comments/r1/c1/0.jpg', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice, 'recipes/r1'), { thumbImage: null, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(alice, 'recipes/r1'), { thumbFor: 'comments/r1/c1/0.jpg', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('admin'), 'recipes/r1'), { thumbFor: null, updatedAt: serverTimestamp() }));
  });
  it('versions are read-only for clients', async () => {
    await assertFails(addDoc(collection(as('alice'), 'recipes/r1/versions'), { snapshot: {}, changedBy: 'alice' }));
  });
});

describe('comments', () => {
  const comment = (uid: string) => ({ authorUid: uid, authorName: uid, text: 'Hab ich gekocht', imagePaths: [], mentions: ['alice'], createdAt: serverTimestamp() });
  it('member creates comment as self only', async () => {
    await assertSucceeds(setDoc(doc(as('bob'), 'recipes/r1/comments/c2'), comment('bob')));
    await assertFails(setDoc(doc(as('bob'), 'recipes/r1/comments/c3'), comment('alice')));
    await assertFails(setDoc(doc(as('bob'), 'recipes/r1/comments/c4'), { ...comment('bob'), translations: { en: 'x' } }));
    await assertFails(setDoc(doc(as('bob'), 'recipes/nope/comments/c5'), comment('bob')));
  });
  it('only author edits text/imagePaths/mentions/editedAt', async () => {
    await assertSucceeds(updateDoc(doc(as('alice'), 'recipes/r1/comments/c1'), { text: 'sehr lecker', editedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('bob'), 'recipes/r1/comments/c1'), { text: 'hacked', editedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'recipes/r1/comments/c1'), { mentions: ['bob'], editedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('alice'), 'recipes/r1/comments/c1'), { authorUid: 'bob', editedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('alice'), 'recipes/r1/comments/c1'), { translations: { en: 'x' }, editedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('admin'), 'recipes/r1/comments/c1'), { text: 'admin edit', editedAt: serverTimestamp() }));
  });
  it('author or admin deletes', async () => {
    await assertFails(deleteDoc(doc(as('bob'), 'recipes/r1/comments/c1')));
    await assertSucceeds(deleteDoc(doc(as('admin'), 'recipes/r1/comments/c1')));
  });
});

describe('drafts', () => {
  it('owner only', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'drafts/d1')));
    await assertFails(getDoc(doc(as('bob'), 'drafts/d1')));
    await assertFails(getDoc(doc(as('admin'), 'drafts/d1')));
    await assertSucceeds(getDocs(query(collection(as('alice'), 'drafts'), where('ownerUid', '==', 'alice'))));
    await assertFails(getDocs(collection(as('alice'), 'drafts')));
  });
  it('create only as processing for self', async () => {
    const d = { ownerUid: 'bob', status: 'processing', via: 'paste', input: { url: 'https://x.at' }, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    await assertSucceeds(setDoc(doc(as('bob'), 'drafts/d2'), d));
    await assertFails(setDoc(doc(as('bob'), 'drafts/d3'), { ...d, ownerUid: 'alice' }));
    await assertFails(setDoc(doc(as('bob'), 'drafts/d4'), { ...d, status: 'ready' }));
    await assertFails(setDoc(doc(as('bob'), 'drafts/d5'), { ...d, result: { isRecipe: true } }));
  });
  it('owner may only set saved/discarded, not results', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'drafts/d1'), { status: 'processing', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('alice'), 'drafts/d1'), { ownerUid: 'bob', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('alice'), 'drafts/d1'), { result: {}, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('bob'), 'drafts/d1'), { status: 'discarded', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'drafts/d1'), { status: 'saved', updatedAt: serverTimestamp() }));
  });
  it('voice drafts: own audioPaths (max 5), spoken flag and spokenLang validated', async () => {
    const base = { ownerUid: 'bob', status: 'processing', via: 'voice', createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    await assertSucceeds(
      setDoc(doc(as('bob'), 'drafts/dv1'), {
        ...base,
        input: { audioPaths: ['uploads/bob/dv1/0.webm', 'uploads/bob/dv1/1.mp4'], spoken: true, spokenLang: 'ar' },
      }),
    );
    await assertSucceeds(
      setDoc(doc(as('bob'), 'drafts/dv2'), {
        ...base,
        input: { text: 'حطي كبايتين طحين', spoken: true, spokenLang: 'ar' },
      }),
    );
    // Reject foreign user's audio path, path traversal, >5 clips, or invalid spokenLang/spoken types
    await assertFails(setDoc(doc(as('bob'), 'drafts/dv3'), { ...base, input: { audioPaths: ['uploads/alice/d1/0.webm'] } }));
    await assertFails(setDoc(doc(as('bob'), 'drafts/dv4'), { ...base, input: { audioPaths: ['uploads/bob/../alice/0.webm'] } }));
    await assertFails(
      setDoc(doc(as('bob'), 'drafts/dv5'), {
        ...base,
        input: { audioPaths: ['0', '1', '2', '3', '4', '5'].map((n) => `uploads/bob/dv5/${n}.webm`) },
      }),
    );
    await assertFails(setDoc(doc(as('bob'), 'drafts/dv6'), { ...base, input: { text: 'hi', spokenLang: 'fr' } }));
    await assertFails(setDoc(doc(as('bob'), 'drafts/dv7'), { ...base, input: { text: 'hi', spoken: 'yes' } }));
    // keepAudio boolean flag on draft save
    await assertSucceeds(updateDoc(doc(as('bob'), 'drafts/dv1'), { status: 'saved', keepAudio: true, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('bob'), 'drafts/dv2'), { status: 'saved', keepAudio: 'yes', updatedAt: serverTimestamp() }));
  });
  it('pdf drafts: own pdfPaths (max 3) and via pdf validated', async () => {
    const base = { ownerUid: 'bob', status: 'processing', via: 'pdf', createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
    await assertSucceeds(
      setDoc(doc(as('bob'), 'drafts/dp1'), {
        ...base,
        input: { pdfPaths: ['uploads/bob/dp1/pdf-0.pdf', 'uploads/bob/dp1/pdf-1.pdf', 'uploads/bob/dp1/pdf-2.pdf'], note: 'page 2 only' },
      }),
    );
    // Reject foreign user's PDF path, path traversal, and >3 PDFs
    await assertFails(setDoc(doc(as('bob'), 'drafts/dp2'), { ...base, input: { pdfPaths: ['uploads/alice/d1/pdf-0.pdf'] } }));
    await assertFails(setDoc(doc(as('bob'), 'drafts/dp3'), { ...base, input: { pdfPaths: ['uploads/bob/../alice/pdf-0.pdf'] } }));
    await assertFails(
      setDoc(doc(as('bob'), 'drafts/dp4'), {
        ...base,
        input: { pdfPaths: ['0', '1', '2', '3'].map((n) => `uploads/bob/dp4/pdf-${n}.pdf`) },
      }),
    );
  });
  it('recipes.originalAudio: only own uploads or same-recipe audio paths (max 5)', async () => {
    await assertSucceeds(
      setDoc(doc(as('alice'), 'recipes/d1'), {
        originalLanguage: 'ar',
        text: { original: { title: 'Kibbeh', ingredients: [], steps: [] } },
        source: { type: 'manual' },
        addedBy: 'alice',
        addedByName: 'Alice',
        draftId: 'd1',
        originalAudio: ['0', '1', '2', '3', '4'].map((n) => `uploads/alice/d1/audio-${n}.webm`),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
    await assertSucceeds(updateDoc(doc(as('alice'), 'recipes/r1'), { originalAudio: ['recipes/r1/audio/clip.webm'], updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('admin'), 'recipes/r1'), { originalAudio: ['recipes/r1/audio/clip.m4a'], updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as('alice'), 'recipes/r1'), { originalAudio: [], updatedAt: serverTimestamp() }));
    // Reject cross-recipe audio path, foreign user's upload, path traversal, non-string, and >5 clips
    await assertFails(updateDoc(doc(as('alice'), 'recipes/r1'), { originalAudio: ['recipes/r2/audio/clip.webm'], updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('alice'), 'recipes/r1'), { originalAudio: ['uploads/bob/d1/audio-0.webm'], updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('alice'), 'recipes/r1'), { originalAudio: ['recipes/r1/audio/..'], updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as('alice'), 'recipes/r1'), { originalAudio: [123], updatedAt: serverTimestamp() }));
    await assertFails(
      updateDoc(doc(as('alice'), 'recipes/r1'), {
        originalAudio: ['0', '1', '2', '3', '4', '5'].map((n) => `recipes/r1/audio/a${n}.webm`),
        updatedAt: serverTimestamp(),
      }),
    );
  });
});

describe('access requests', () => {
  const self = (email: string, uid: string) => ({ email, type: 'self', requesterUid: uid, status: 'open', createdAt: serverTimestamp() });
  const referral = (email: string, by: string) => ({ email, type: 'referral', referredBy: by, referredByName: by, status: 'open', createdAt: serverTimestamp() });

  it('non-member self-request for own email only', async () => {
    await assertSucceeds(addDoc(collection(as('eve'), 'accessRequests'), self('eve@else.at', 'eve')));
    await assertFails(addDoc(collection(as('eve'), 'accessRequests'), self('other@else.at', 'eve')));
    await assertFails(addDoc(collection(as('eve'), 'accessRequests'), { ...self('eve@else.at', 'eve'), status: 'approved' }));
    await assertFails(addDoc(collection(as('eve'), 'accessRequests'), referral('z@z.at', 'eve')));
    await assertFails(addDoc(collection(as('eve', false), 'accessRequests'), self('eve@else.at', 'eve')));
  });
  it('member referral as self only; members cannot self-request', async () => {
    await assertSucceeds(addDoc(collection(as('alice'), 'accessRequests'), referral('oma@fam.at', 'alice')));
    await assertFails(addDoc(collection(as('alice'), 'accessRequests'), referral('oma@fam.at', 'bob')));
    await assertFails(addDoc(collection(as('alice'), 'accessRequests'), referral('Oma@Fam.at', 'alice')));
    await assertFails(addDoc(collection(as('alice'), 'accessRequests'), self('alice@fam.at', 'alice')));
  });
  it('read: admin all, requester own self-request; no updates', async () => {
    await assertSucceeds(getDoc(doc(as('admin'), 'accessRequests/ar1')));
    await assertSucceeds(getDoc(doc(as('eve'), 'accessRequests/ar1')));
    await assertFails(getDoc(doc(as('alice'), 'accessRequests/ar1')));
    await assertFails(getDoc(doc(as('alice'), 'accessRequests/ar2')));
    await assertFails(updateDoc(doc(as('admin'), 'accessRequests/ar1'), { status: 'approved' }));
  });
});

describe('labels & suggestions', () => {
  it('manual label: active + proposedBy self; admin-only update/delete', async () => {
    const l = { category: 'cuisine', names: { de: 'Libanesisch', en: 'Lebanese', ar: 'لبناني' }, status: 'active', proposedBy: 'bob', createdAt: serverTimestamp() };
    await assertSucceeds(setDoc(doc(as('bob'), 'labels/lebanese'), l));
    await assertFails(setDoc(doc(as('bob'), 'labels/x1'), { ...l, status: 'proposed' }));
    await assertFails(setDoc(doc(as('bob'), 'labels/x2'), { ...l, proposedBy: 'ai' }));
    await assertFails(setDoc(doc(as('bob'), 'labels/Bad_Id'), l));
    await assertFails(updateDoc(doc(as('bob'), 'labels/sweets'), { status: 'proposed' }));
    await assertSucceeds(updateDoc(doc(as('admin'), 'labels/sweets'), { names: { de: 'Süßspeisen', en: 'Sweets', ar: 'حلويات' } }));
  });
  it('suggestions: create open as self; no updates', async () => {
    const s = { recipeId: 'r1', suggestedBy: 'bob', suggestedByName: 'Bob', proposed: { text: { original: { title: 'Strudel', ingredients: [], steps: ['x'] } }, source: { type: 'manual' }, servings: 8, labels: [] }, baseVersion: 1, status: 'open', createdAt: serverTimestamp() };
    await assertSucceeds(setDoc(doc(as('bob'), 'suggestions/s1'), s));
    await assertFails(setDoc(doc(as('bob'), 'suggestions/s2'), { ...s, status: 'accepted' }));
    await assertFails(setDoc(doc(as('bob'), 'suggestions/s3'), { ...s, suggestedBy: 'alice' }));
    await assertFails(updateDoc(doc(as('alice'), 'suggestions/s1'), { status: 'accepted' }));
  });
});
