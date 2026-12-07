import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { ref, uploadBytes, getBytes, deleteObject, type FirebaseStorage } from 'firebase/storage';

let env: RulesTestEnvironment;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const img = { contentType: 'image/jpeg' };

const st = (uid: string, email: string, verified = true) =>
  env.authenticatedContext(uid, { email, email_verified: verified }).storage() as unknown as FirebaseStorage;
const alice = () => st('alice', 'alice@fam.at');
const bob = () => st('bob', 'bob@fam.at');
const eve = () => st('eve', 'eve@else.at');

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
    await setDoc(doc(db, 'members/alice@fam.at'), { email: 'alice@fam.at', role: 'member', uid: 'alice' });
    await setDoc(doc(db, 'members/bob@fam.at'), { email: 'bob@fam.at', role: 'member', uid: 'bob' });
    await setDoc(doc(db, 'recipes/r1'), { addedBy: 'alice' });
    await setDoc(doc(db, 'recipes/r1/comments/c1'), { authorUid: 'alice' });
    const s = ctx.storage();
    await uploadBytes(ref(s, 'recipes/r1/main.jpg'), JPEG, img);
    await uploadBytes(ref(s, 'backups/2026-01-01.json'), new Uint8Array([123, 125]), { contentType: 'application/json' });
  });
});

describe('storage', () => {
  it('non-members cannot read', async () => {
    await assertFails(getBytes(ref(eve(), 'recipes/r1/main.jpg')));
    await assertFails(getBytes(ref(st('unv', 'alice@fam.at', false), 'recipes/r1/main.jpg')));
    await assertSucceeds(getBytes(ref(bob(), 'recipes/r1/main.jpg')));
  });
  it('backups are not readable by anyone', async () => {
    await assertFails(getBytes(ref(alice(), 'backups/2026-01-01.json')));
  });
  it('uploads only by owner, images, audio or PDFs only', async () => {
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]); // %PDF-1.4
    const pdfMeta = { contentType: 'application/pdf' };
    await assertSucceeds(uploadBytes(ref(alice(), 'uploads/alice/d1/0.jpg'), JPEG, img));
    await assertSucceeds(uploadBytes(ref(alice(), 'uploads/alice/d1/0.webm'), JPEG, { contentType: 'audio/webm' }));
    await assertSucceeds(uploadBytes(ref(alice(), 'uploads/alice/d1/1.ogg'), JPEG, { contentType: 'audio/ogg' }));
    await assertSucceeds(uploadBytes(ref(alice(), 'uploads/alice/d1/2.m4a'), JPEG, { contentType: 'audio/mp4' }));
    await assertSucceeds(uploadBytes(ref(alice(), 'uploads/alice/d1/pdf-0.pdf'), pdfBytes, pdfMeta));
    await assertFails(uploadBytes(ref(bob(), 'uploads/alice/d1/1.jpg'), JPEG, img));
    await assertFails(uploadBytes(ref(bob(), 'uploads/alice/d1/1.webm'), JPEG, { contentType: 'audio/webm' }));
    await assertFails(uploadBytes(ref(bob(), 'uploads/alice/d1/pdf-1.pdf'), pdfBytes, pdfMeta));
    await assertFails(uploadBytes(ref(alice(), 'uploads/alice/d1/2.txt'), JPEG, { contentType: 'text/plain' }));
    await assertFails(uploadBytes(ref(eve(), 'uploads/eve/d1/0.jpg'), JPEG, img));
    await assertFails(uploadBytes(ref(eve(), 'uploads/eve/d1/0.webm'), JPEG, { contentType: 'audio/webm' }));
    await assertFails(uploadBytes(ref(eve(), 'uploads/eve/d1/pdf-0.pdf'), pdfBytes, pdfMeta));
    // Audio and PDFs are not allowed on recipe main image, recipe audio, or comment photos
    await assertFails(uploadBytes(ref(alice(), 'recipes/r1/main.jpg'), JPEG, { contentType: 'audio/webm' }));
    await assertFails(uploadBytes(ref(alice(), 'recipes/r1/main.jpg'), pdfBytes, pdfMeta));
    await assertFails(uploadBytes(ref(alice(), 'recipes/r1/audio/a1.pdf'), pdfBytes, pdfMeta));
    await assertFails(uploadBytes(ref(alice(), 'comments/r1/c1/0.webm'), JPEG, { contentType: 'audio/webm' }));
    await assertFails(uploadBytes(ref(alice(), 'comments/r1/c1/0.pdf'), pdfBytes, pdfMeta));
  });
  it('main image only by recipe author', async () => {
    await assertSucceeds(uploadBytes(ref(alice(), 'recipes/r1/main.jpg'), JPEG, img));
    await assertFails(uploadBytes(ref(bob(), 'recipes/r1/main.jpg'), JPEG, img));
  });
  it('thumbnail: members read, no client writes (not even the author)', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await uploadBytes(ref(ctx.storage(), 'recipes/r1/thumb.jpg'), JPEG, img);
    });
    await assertSucceeds(getBytes(ref(bob(), 'recipes/r1/thumb.jpg')));
    await assertFails(getBytes(ref(eve(), 'recipes/r1/thumb.jpg')));
    await assertFails(uploadBytes(ref(alice(), 'recipes/r1/thumb.jpg'), JPEG, img));
    await assertFails(uploadBytes(ref(bob(), 'recipes/r1/thumb.jpg'), JPEG, img));
    await assertFails(deleteObject(ref(alice(), 'recipes/r1/thumb.jpg')));
    await assertFails(uploadBytes(ref(alice(), 'recipes/r2/thumb.jpg'), JPEG, img));
  });
  it('other files in the recipe folder are neither readable nor writable', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await uploadBytes(ref(ctx.storage(), 'recipes/r1/other.jpg'), JPEG, img);
    });
    await assertFails(getBytes(ref(alice(), 'recipes/r1/other.jpg')));
    await assertFails(uploadBytes(ref(alice(), 'recipes/r1/thumb.png'), JPEG, img));
  });
  it('comment photos: before comment exists anyone (member); afterwards only its author', async () => {
    await assertSucceeds(uploadBytes(ref(bob(), 'comments/r1/newc/0.jpg'), JPEG, img));
    await assertSucceeds(uploadBytes(ref(alice(), 'comments/r1/c1/0.jpg'), JPEG, img));
    await assertFails(uploadBytes(ref(bob(), 'comments/r1/c1/1.jpg'), JPEG, img));
    await assertFails(deleteObject(ref(bob(), 'comments/r1/c1/0.jpg')));
    await assertSucceeds(deleteObject(ref(alice(), 'comments/r1/c1/0.jpg')));
  });
  it('originals: written by functions only; members read, author deletes', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await uploadBytes(ref(ctx.storage(), 'recipes/r1/original/0.jpg'), JPEG, img);
    });
    await assertFails(uploadBytes(ref(bob(), 'recipes/r1/original/1.jpg'), JPEG, img));
    await assertFails(uploadBytes(ref(alice(), 'recipes/r1/original/1.jpg'), JPEG, img));
    await assertFails(uploadBytes(ref(alice(), 'recipes/r1/original/0.jpg'), JPEG, img));
    await assertSucceeds(getBytes(ref(bob(), 'recipes/r1/original/0.jpg')));
    await assertFails(deleteObject(ref(bob(), 'recipes/r1/original/0.jpg')));
    await assertSucceeds(deleteObject(ref(alice(), 'recipes/r1/original/0.jpg')));
  });
  it('recipe audio: members read, author uploads/deletes audio only, non-audio and non-authors blocked', async () => {
    const audio = { contentType: 'audio/webm' };
    await assertSucceeds(uploadBytes(ref(alice(), 'recipes/r1/audio/a1.webm'), JPEG, audio));
    await assertFails(uploadBytes(ref(bob(), 'recipes/r1/audio/a2.webm'), JPEG, audio));
    await assertFails(uploadBytes(ref(eve(), 'recipes/r1/audio/a3.webm'), JPEG, audio));
    await assertFails(uploadBytes(ref(alice(), 'recipes/r1/audio/not-audio.jpg'), JPEG, img));
    await assertSucceeds(getBytes(ref(bob(), 'recipes/r1/audio/a1.webm')));
    await assertFails(getBytes(ref(eve(), 'recipes/r1/audio/a1.webm')));
    await assertFails(deleteObject(ref(bob(), 'recipes/r1/audio/a1.webm')));
    await assertSucceeds(deleteObject(ref(alice(), 'recipes/r1/audio/a1.webm')));
  });
});
