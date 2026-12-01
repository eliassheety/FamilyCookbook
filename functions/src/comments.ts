// Comments: translation, @mention emails, counters, photo cleanup.
import { onDocumentCreated, onDocumentUpdated, onDocumentDeleted } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { ANTHROPIC_API_KEY, MAIL_SECRETS, appUrl } from './lib/config';
import { db, bucket, FieldValue } from './lib/firebase';
import { displayNameOf, memberRecipientByUid, type Recipient } from './lib/people';
import { isPrivate, validateMentions } from './lib/util';
import { sendMail, type Attachment } from './email/mailer';
import { translateComment } from './ai';
import type { Comment, Lang, Recipe } from '@shared/types';
import type { DocumentReference } from 'firebase-admin/firestore';

const hasPhoto = (c: Partial<Comment> | undefined) => Array.isArray(c?.imagePaths) && c!.imagePaths.length > 0;

export function recipeTitle(r: Partial<Recipe> | undefined, lang: Lang): string {
  const t = r?.text;
  return t?.[lang]?.title || t?.original?.title || t?.de?.title || t?.en?.title || '…';
}

async function translateInto(ref: DocumentReference, text: string): Promise<Comment['translations']> {
  if (!text?.trim()) return undefined;
  try {
    const { language, translations } = await translateComment(text);
    // Only write if the text is still the same (avoid clobbering a newer edit).
    await db.runTransaction(async (tx) => {
      const cur = await tx.get(ref);
      if (!cur.exists || cur.get('text') !== text) return;
      tx.update(ref, { language, translations: JSON.parse(JSON.stringify(translations ?? {})) });
    });
    return translations;
  } catch (e) {
    logger.warn('Comment translation failed', { path: ref.path, error: String(e) });
    return undefined;
  }
}

async function mentionMails(recipeId: string, commentId: string, c: Comment): Promise<void> {
  const candidates = Array.isArray(c.mentions) ? [...new Set(c.mentions.filter((m) => typeof m === 'string'))].slice(0, 20) : [];
  if (!candidates.length) return;
  const resolved = new Map<string, Recipient>();
  await Promise.all(
    candidates.map(async (uid) => {
      if (uid === c.authorUid || uid.includes('/')) return;
      const r = await memberRecipientByUid(uid);
      if (r) resolved.set(uid, r);
    }),
  );
  const valid = validateMentions(candidates, c.authorUid, new Set(resolved.keys()));
  if (!valid.length) return;

  const recipe = (await db.doc(`recipes/${recipeId}`).get()).data() as Recipe | undefined;
  if (!recipe || recipe.deletedAt) return;
  // Private ("try first") recipes are only visible to their author: never email anyone about them.
  if (isPrivate(recipe)) return;

  let attachments: Attachment[] = [];
  const photo = hasPhoto(c) ? c.imagePaths[0] : null;
  if (photo && photo.startsWith(`comments/${recipeId}/${commentId}/`)) {
    try {
      const f = bucket().file(photo);
      const [meta] = await f.getMetadata();
      if (Number(meta.size ?? 0) <= 3 * 1024 * 1024) {
        const [content] = await f.download();
        attachments = [{ filename: 'photo.jpg', content, contentType: (meta.contentType as string) || 'image/jpeg', cid: 'photo1' }];
      }
    } catch (e) {
      logger.warn('Comment photo for mail unavailable', { photo, error: String(e) });
    }
  }
  const link = `${appUrl()}/r/${recipeId}#c-${commentId}`;
  const authorName = await displayNameOf(c.authorUid, c.authorName);
  await Promise.all(
    valid.map((uid) => {
      const to = resolved.get(uid)!;
      const tr = c.translations?.[to.lang];
      const text = tr && tr !== c.text ? `${c.text}\n\n(${tr})` : c.text;
      return sendMail(
        to,
        { kind: 'mention', authorName, recipeTitle: recipeTitle(recipe, to.lang), commentText: text.slice(0, 2000), link, photoCid: attachments.length ? 'photo1' : undefined },
        attachments,
      );
    }),
  );
}

export const onCommentCreated = onDocumentCreated(
  { document: 'recipes/{recipeId}/comments/{commentId}', secrets: [ANTHROPIC_API_KEY, ...MAIL_SECRETS], timeoutSeconds: 120 },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const { recipeId, commentId } = event.params;
    const c = snap.data() as Comment;
    await db
      .doc(`recipes/${recipeId}`)
      .update({ commentCount: FieldValue.increment(1), ...(hasPhoto(c) ? { cookedCount: FieldValue.increment(1) } : {}) })
      .catch((e) => logger.warn('commentCount update failed', { recipeId, error: String(e) }));
    const translations = await translateInto(snap.ref, c.text);
    await mentionMails(recipeId, commentId, { ...c, translations });
  },
);

export const onCommentUpdated = onDocumentUpdated(
  { document: 'recipes/{recipeId}/comments/{commentId}', secrets: [ANTHROPIC_API_KEY] },
  async (event) => {
    const b = event.data?.before.data() as Comment | undefined;
    const a = event.data?.after.data() as Comment | undefined;
    if (!a || !b) return;
    const { recipeId } = event.params;
    if (hasPhoto(a) !== hasPhoto(b)) {
      await db
        .doc(`recipes/${recipeId}`)
        .update({ cookedCount: FieldValue.increment(hasPhoto(a) ? 1 : -1) })
        .catch(() => undefined);
    }
    // Loop guard: our own language/translations write leaves text unchanged.
    if (a.text !== b.text) await translateInto(event.data!.after.ref, a.text);
  },
);

export const onCommentDeleted = onDocumentDeleted('recipes/{recipeId}/comments/{commentId}', async (event) => {
  const c = event.data?.data() as Comment | undefined;
  const { recipeId, commentId } = event.params;
  const prefix = `comments/${recipeId}/${commentId}/`;
  const rRef = db.doc(`recipes/${recipeId}`);
  try {
    await db.runTransaction(async (tx) => {
      const r = await tx.get(rRef);
      if (!r.exists) return; // recipe purged
      const upd: Record<string, unknown> = { commentCount: FieldValue.increment(-1), updatedBy: 'system' };
      if (hasPhoto(c)) upd.cookedCount = FieldValue.increment(-1);
      const main = r.get('mainImage');
      if (typeof main === 'string' && main.startsWith(prefix)) upd.mainImage = null;
      tx.update(rRef, upd);
    });
  } catch (e) {
    logger.warn('Counter decrement failed', { recipeId, error: String(e) });
  }
  await bucket().deleteFiles({ prefix }).catch((e) => logger.warn('Comment photo cleanup failed', { prefix, error: String(e) }));
});
