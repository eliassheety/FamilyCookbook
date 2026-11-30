// Member/user lookups used for email recipients.
import { db } from './firebase';
import { asLang } from './util';
import type { Lang, Member, UserProfile } from '@shared/types';

export interface Recipient {
  email: string;
  lang: Lang;
  name?: string;
  uid?: string;
}

export async function userProfile(uid: string): Promise<UserProfile | null> {
  const s = await db.doc(`users/${uid}`).get();
  return s.exists ? (s.data() as UserProfile) : null;
}

/**
 * Trusted display name for a uid: users/{uid}.displayName, else members (by uid).displayName,
 * else the client-supplied fallback (stored *Name fields are never trusted first).
 */
export async function displayNameOf(uid: string | undefined | null, fallback?: string): Promise<string> {
  if (uid && !uid.includes('/')) {
    const u = await userProfile(uid);
    if (u?.displayName) return u.displayName.slice(0, 100);
    const m = await db.collection('members').where('uid', '==', uid).limit(1).get();
    const name = m.docs[0]?.get('displayName');
    if (typeof name === 'string' && name) return name.slice(0, 100);
  }
  return fallback?.slice(0, 100) || '?';
}

/** Recipient for a uid, only if that user is (still) a member. */
export async function memberRecipientByUid(uid: string): Promise<Recipient | null> {
  const u = await userProfile(uid);
  if (!u?.email) return null;
  const email = u.email.toLowerCase();
  const m = await db.doc(`members/${email}`).get();
  if (!m.exists) return null;
  return { email, lang: asLang(u.language), name: u.displayName, uid };
}

export async function adminRecipients(): Promise<Recipient[]> {
  const snap = await db.collection('members').where('role', '==', 'admin').get();
  return Promise.all(
    snap.docs.map(async (d) => {
      const m = d.data() as Member;
      const u = m.uid ? await userProfile(m.uid) : null;
      return { email: d.id, lang: asLang(u?.language), name: u?.displayName ?? m.displayName, uid: m.uid };
    }),
  );
}

export function dedupeRecipients(list: (Recipient | null | undefined)[], excludeUid?: string): Recipient[] {
  const seen = new Set<string>();
  const out: Recipient[] = [];
  for (const r of list) {
    if (!r || seen.has(r.email) || (excludeUid && r.uid === excludeUid)) continue;
    seen.add(r.email);
    out.push(r);
  }
  return out;
}
