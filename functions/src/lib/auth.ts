import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { db } from './firebase';
import type { Member } from '@shared/types';

export interface Caller {
  uid: string;
  email: string;
  name: string;
  member: Member;
}

/** Signed-in + verified email (no membership check). */
export function requireVerified(req: CallableRequest<unknown>): { uid: string; email: string; name: string } {
  const a = req.auth;
  if (!a) throw new HttpsError('unauthenticated', 'Sign in required');
  const email = typeof a.token.email === 'string' ? a.token.email.toLowerCase() : '';
  if (!email || a.token.email_verified !== true) throw new HttpsError('permission-denied', 'Verified email required');
  return { uid: a.uid, email, name: (a.token.name as string | undefined) ?? email };
}

export async function requireMember(req: CallableRequest<unknown>): Promise<Caller> {
  const v = requireVerified(req);
  const snap = await db.doc(`members/${v.email}`).get();
  if (!snap.exists) throw new HttpsError('permission-denied', 'Not a member');
  return { ...v, member: snap.data() as Member };
}

export async function requireAdmin(req: CallableRequest<unknown>): Promise<Caller> {
  const c = await requireMember(req);
  if (c.member.role !== 'admin') throw new HttpsError('permission-denied', 'Admin only');
  return c;
}

export function reqString(v: unknown, name: string, max = 200): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new HttpsError('invalid-argument', `Invalid ${name}`);
  return v.trim();
}

export function reqBool(v: unknown, name: string): boolean {
  if (typeof v !== 'boolean') throw new HttpsError('invalid-argument', `Invalid ${name}`);
  return v;
}

/** Firestore document ids must not contain '/' and must not be '.'/'..'. */
export function reqDocId(v: unknown, name: string): string {
  const s = reqString(v, name, 200);
  if (s.includes('/') || s === '.' || s === '..' || /^__.*__$/.test(s)) throw new HttpsError('invalid-argument', `Invalid ${name}`);
  return s;
}
