// Edit suggestions from non-authors.
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { MAIL_SECRETS, appUrl } from './lib/config';
import { db, FieldValue } from './lib/firebase';
import { requireMember, reqBool, reqDocId } from './lib/auth';
import { adminRecipients, dedupeRecipients, displayNameOf, memberRecipientByUid } from './lib/people';
import { applyLabelChange, isPrivate } from './lib/util';
import { sanitizeProposed } from './lib/proposed';
import { sendMail, sendMany } from './email/mailer';
import { recipeTitle } from './comments';
import type { Recipe, Suggestion } from '@shared/types';

export const STALE_SUGGESTION_MESSAGE = 'The recipe was changed after this suggestion was made — review the current version and apply anyway (force) if it still fits.';

export const onSuggestionCreated = onDocumentCreated({ document: 'suggestions/{id}', secrets: MAIL_SECRETS }, async (event) => {
  const s = event.data?.data() as Suggestion | undefined;
  if (!s || s.status !== 'open') return;
  const recipe = (await db.doc(`recipes/${s.recipeId}`).get()).data() as Recipe | undefined;
  if (!recipe || isPrivate(recipe)) return; // rules forbid suggestions on private recipes; never mail about them
  const to = dedupeRecipients([await memberRecipientByUid(recipe.addedBy), ...(await adminRecipients())], s.suggestedBy);
  const link = `${appUrl()}/r/${s.recipeId}?suggestion=${event.params.id}`;
  const suggestedByName = await displayNameOf(s.suggestedBy, s.suggestedByName);
  await sendMany(to, (r) => ({
    kind: 'suggestionNew', suggestedByName, recipeTitle: recipeTitle(recipe, r.lang), message: s.message?.slice(0, 1000), link,
  }));
});

export const decideSuggestion = onCall({ invoker: "public", secrets: MAIL_SECRETS }, async (req) => {
  const caller = await requireMember(req);
  const d = (req.data ?? {}) as { suggestionId?: unknown; accept?: unknown; force?: unknown };
  const suggestionId = reqDocId(d.suggestionId, 'suggestionId');
  const accept = reqBool(d.accept, 'accept');
  const force = d.force === true;
  const sRef = db.doc(`suggestions/${suggestionId}`);

  const { s, recipe } = await db.runTransaction(async (tx) => {
    const sSnap = await tx.get(sRef);
    if (!sSnap.exists) throw new HttpsError('not-found', 'Suggestion not found');
    const s = sSnap.data() as Suggestion;
    if (s.status !== 'open') throw new HttpsError('failed-precondition', 'Already decided');
    const rRef = db.doc(`recipes/${s.recipeId}`);
    const rSnap = await tx.get(rRef);
    if (!rSnap.exists) throw new HttpsError('not-found', 'Recipe not found');
    const recipe = rSnap.data() as Recipe;
    if (recipe.addedBy !== caller.uid && caller.member.role !== 'admin') throw new HttpsError('permission-denied', 'Only author or admin');

    if (accept) {
      if (!force && (recipe.version ?? 1) !== s.baseVersion) {
        throw new HttpsError('failed-precondition', STALE_SUGGESTION_MESSAGE, { reason: 'stale', baseVersion: s.baseVersion, version: recipe.version ?? 1 });
      }
      const p = sanitizeProposed(s.proposed);
      // Keeps the decider's uid: onRecipeUpdated attributes the version to them.
      const upd: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp(), updatedBy: caller.uid };
      if (p.text) upd.text = p.text;
      for (const k of ['servings', 'prepMinutes', 'cookMinutes', 'totalMinutes'] as const) if (k in p) upd[k] = p[k];
      if (p.source) upd.source = p.source;
      if (p.labels) Object.assign(upd, applyLabelChange(recipe, p.labels));
      tx.update(rRef, upd);
    }
    tx.update(sRef, { status: accept ? 'accepted' : 'rejected', decidedBy: caller.uid, decidedAt: FieldValue.serverTimestamp() });
    return { s, recipe };
  });

  const to = await memberRecipientByUid(s.suggestedBy);
  if (to && s.suggestedBy !== caller.uid) {
    await sendMail(to, { kind: 'suggestionDecided', recipeTitle: recipeTitle(recipe, to.lang), accepted: accept, link: `${appUrl()}/r/${s.recipeId}` });
  }
  return { ok: true };
});
