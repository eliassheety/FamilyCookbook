// Whitelist / roles / access requests.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { MAIL_SECRETS, appUrl, initialAdmins } from './lib/config';
import { db, FieldValue } from './lib/firebase';
import { requireAdmin, requireVerified, reqBool, reqDocId, reqString } from './lib/auth';
import { adminRecipients, displayNameOf, userProfile } from './lib/people';
import { asLang, isValidEmail } from './lib/util';
import { sendMail, sendMany } from './email/mailer';
import { seedDefaultLabelsIfEmpty } from './labels';
import type { AccessRequest, Member, Role } from '@shared/types';

export const claimAdmin = onCall({ invoker: "public" }, async (req) => {
  const v = requireVerified(req);
  if (!initialAdmins().includes(v.email)) throw new HttpsError('permission-denied', 'Not an initial admin');
  const ref = db.doc(`members/${v.email}`);
  const ok = await db.runTransaction(async (tx) => {
    const admins = await tx.get(db.collection('members').where('role', '==', 'admin').limit(1));
    const me = await tx.get(ref);
    if (me.exists && me.get('role') === 'admin') return true;
    if (!admins.empty) return false;
    tx.set(ref, {
      email: v.email, role: 'admin', uid: v.uid, displayName: v.name, addedBy: 'bootstrap', addedAt: FieldValue.serverTimestamp(),
    } satisfies Record<keyof Member, unknown>);
    return true;
  });
  if (ok) await seedDefaultLabelsIfEmpty();
  return { ok };
});

export const decideAccessRequest = onCall({ invoker: "public", secrets: MAIL_SECRETS }, async (req) => {
  const caller = await requireAdmin(req);
  const d = (req.data ?? {}) as { requestId?: unknown; approve?: unknown; role?: unknown };
  const requestId = reqDocId(d.requestId, 'requestId');
  const approve = reqBool(d.approve, 'approve');
  const role: Role = d.role === 'admin' ? 'admin' : 'member';
  const ref = db.doc(`accessRequests/${requestId}`);

  const ar = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw new HttpsError('not-found', 'Request not found');
    const r = s.data() as AccessRequest;
    if (r.status !== 'open') throw new HttpsError('failed-precondition', 'Request already decided');
    if (!isValidEmail(r.email)) throw new HttpsError('failed-precondition', 'Invalid email');
    const email = r.email.toLowerCase();
    // All reads before writes (transaction rule).
    const others = await tx.get(db.collection('accessRequests').where('email', '==', email).where('status', '==', 'open'));
    const mRef = db.doc(`members/${email}`);
    const m = await tx.get(mRef);
    if (approve) {
      if (!m.exists) {
        const member: Record<string, unknown> = { email, role, addedBy: caller.uid, addedAt: FieldValue.serverTimestamp() };
        if (r.name) member.displayName = r.name;
        if (r.type === 'self' && r.requesterUid) member.uid = r.requesterUid;
        tx.create(mRef, member);
      }
    }
    tx.update(ref, { status: approve ? 'approved' : 'declined', decidedBy: caller.uid, decidedAt: FieldValue.serverTimestamp() });
    // Close other open requests for the same email.
    for (const o of others.docs) if (o.id !== requestId) tx.update(o.ref, { status: approve ? 'approved' : 'declined', decidedBy: caller.uid, decidedAt: FieldValue.serverTimestamp() });
    return { ...r, email };
  });

  if (approve) {
    const lang = ar.requesterUid ? asLang((await userProfile(ar.requesterUid))?.language) : ar.referredBy ? asLang((await userProfile(ar.referredBy))?.language) : 'de';
    await sendMail({ email: ar.email, lang }, { kind: 'accessApproved', link: appUrl() });
  } else if (ar.type === 'referral' && ar.referredBy) {
    const p = await userProfile(ar.referredBy);
    if (p?.email) await sendMail({ email: p.email, lang: asLang(p.language) }, { kind: 'accessDeclined', email: ar.email });
  }
  return { ok: true };
});

export const setMemberRole = onCall({ invoker: "public" }, async (req) => {
  const caller = await requireAdmin(req);
  const d = (req.data ?? {}) as { email?: unknown; role?: unknown };
  const email = reqString(d.email, 'email', 254).toLowerCase();
  if (!isValidEmail(email)) throw new HttpsError('invalid-argument', 'Invalid email');
  const role = d.role;
  if (role !== 'admin' && role !== 'member' && role !== 'remove') throw new HttpsError('invalid-argument', 'Invalid role');
  const ref = db.doc(`members/${email}`);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw new HttpsError('not-found', 'Member not found');
    const admins = await tx.get(db.collection('members').where('role', '==', 'admin'));
    const isAdmin = s.get('role') === 'admin';
    if (isAdmin && role !== 'admin' && admins.docs.filter((a) => a.id !== email).length === 0) {
      throw new HttpsError('failed-precondition', 'Cannot remove the last admin');
    }
    if (role === 'remove') tx.delete(ref);
    else tx.update(ref, { role });
  });
  logger.info('Member role changed', { by: caller.uid, email, role });
  return { ok: true };
});

export const onAccessRequestCreated = onDocumentCreated(
  { document: 'accessRequests/{id}', secrets: MAIL_SECRETS },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const r = snap.data() as AccessRequest;
    const email = String(r.email ?? '').toLowerCase();
    if (!isValidEmail(email)) return;
    if ((await db.doc(`members/${email}`).get()).exists) {
      logger.info('Access request for existing member ignored', { id: event.params.id });
      return;
    }
    // Dedupe without a race: only the earliest open request for this email notifies the admins.
    // (Two requests created at the same time both compute the same "earliest" → exactly one mail.)
    const open = await db.collection('accessRequests').where('email', '==', email).where('status', '==', 'open').get();
    const key = (d: { id: string; createTime?: { toMillis(): number }; get(k: string): unknown }) => {
      const ts = d.get('createdAt') as { toMillis?: () => number } | undefined;
      return [ts?.toMillis?.() ?? d.createTime?.toMillis() ?? 0, d.id] as const;
    };
    const earliest = [...open.docs].sort((a, b) => {
      const [ta, ia] = key(a);
      const [tb, ib] = key(b);
      return ta - tb || (ia < ib ? -1 : ia > ib ? 1 : 0);
    })[0];
    if (earliest && earliest.id !== event.params.id) {
      logger.info('Duplicate open access request ignored', { id: event.params.id });
      return;
    }
    const admins = await adminRecipients();
    await sendMany(admins, {
      kind: 'accessRequest',
      email,
      name: r.name?.slice(0, 100),
      note: r.note?.slice(0, 1000),
      referredByName: r.type === 'referral' ? await displayNameOf(r.referredBy, r.referredByName) : undefined,
      link: `${appUrl()}/admin`,
    });
  },
);

/** Keeps members/{email}.uid + displayName in sync with the user profile (needed for mentions/admin mails). */
export const onUserProfileWritten = onDocumentWritten('users/{uid}', async (event) => {
  const after = event.data?.after;
  if (!after?.exists) return;
  const email = String(after.get('email') ?? '').toLowerCase();
  if (!email) return;
  const ref = db.doc(`members/${email}`);
  const m = await ref.get();
  if (!m.exists) return;
  const upd: Record<string, unknown> = {};
  if (m.get('uid') !== event.params.uid) upd.uid = event.params.uid;
  const name = after.get('displayName');
  if (typeof name === 'string' && name && m.get('displayName') !== name) upd.displayName = name.slice(0, 100);
  if (Object.keys(upd).length) await ref.update(upd);
});
