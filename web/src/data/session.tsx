import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  GoogleAuthProvider,
  signOut as fbSignOut,
  getRedirectResult,
  browserPopupRedirectResolver,
  type User,
} from 'firebase/auth';
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import type { Lang, Member, UserProfile } from '@shared/types';
import { auth, db } from '../firebase';
import { detectLanguage, setLanguage } from '../i18n';

type Status = 'loading' | 'signedOut' | 'noAccess' | 'member';

export interface Session {
  status: Status;
  user: User | null;
  member: Member | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  displayName: string;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  changeLanguage: (lang: Lang) => Promise<void>;
}

const Ctx = createContext<Session | null>(null);
const MEMBER_CACHE = 'fkb.member';
const LABELS_CACHE = 'fkb.labels';
/** Set while a redirect sign-in is under way, so the result is only fetched when there is one. */
const REDIRECT_PENDING = 'fkb.redirectPending';

/** Loads Google's sign-in helper ahead of the tap (the popup must open without delay on phones). */
export function prepareSignIn() {
  getRedirectResult(auth, browserPopupRedirectResolver).catch(() => undefined);
}

export const emailKey = (email: string | null | undefined) => (email ?? '').trim().toLowerCase();

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [member, setMember] = useState<Member | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  useEffect(() => {
    if (sessionStorage.getItem(REDIRECT_PENDING)) {
      sessionStorage.removeItem(REDIRECT_PENDING);
      prepareSignIn();
    }
    let unsubMember: (() => void) | undefined;
    let unsubProfile: (() => void) | undefined;
    const unsub = onAuthStateChanged(auth, (u) => {
      unsubMember?.();
      unsubProfile?.();
      setUser(u);
      setMember(null);
      setProfile(null);
      if (!u) {
        setStatus('signedOut');
        return;
      }
      const key = emailKey(u.email);
      // Returning members: start loading the cookbook immediately instead of blocking on a
      // sequential members/{email} round-trip. Firestore security rules still enforce the whitelist
      // server-side, and the live listener below revokes access at once if membership was removed.
      let optimistic = false;
      try {
        const raw = localStorage.getItem(MEMBER_CACHE);
        const parsed = raw ? (JSON.parse(raw) as { key?: string; role?: Member['role']; displayName?: string }) : null;
        if (parsed?.key === key && (parsed.role === 'admin' || parsed.role === 'member')) {
          setMember({ email: key, role: parsed.role, displayName: parsed.displayName, addedAt: new Date() });
          setStatus('member');
          unsubProfile = watchProfile(u, setProfile);
          optimistic = true;
        }
      } catch {
        /* ignore corrupt cache */
      }
      if (!optimistic) setStatus('loading');
      unsubMember = onSnapshot(
        doc(db, 'members', key),
        (snap) => {
          if (!snap.exists()) {
            localStorage.removeItem(MEMBER_CACHE);
            localStorage.removeItem(LABELS_CACHE);
            setMember(null);
            setStatus('noAccess');
            return;
          }
          const m = snap.data() as Member;
          localStorage.setItem(MEMBER_CACHE, JSON.stringify({ key, role: m.role, displayName: m.displayName }));
          // Avoid a full-tree re-render right during LCP if the live doc matches the cached member fields.
          // Note: intentionally compares only email/role/displayName (the Member fields read via useSession());
          // extend this check if a consumer later relies on live updates to uid/addedBy/addedAt.
          setMember((prev) =>
            prev && prev.email === m.email && prev.role === m.role && (prev.displayName ?? '') === (m.displayName ?? '') ? prev : m,
          );
          setStatus('member');
          if (!unsubProfile) unsubProfile = watchProfile(u, setProfile);
        },
        (err) => {
          // Non-members can't read the whitelist → permission-denied.
          const cached = localStorage.getItem(MEMBER_CACHE);
          if (err.code === 'unavailable' && cached && JSON.parse(cached).key === key) {
            const p = JSON.parse(cached) as { role: Member['role']; displayName?: string };
            setMember((prev) => (prev && prev.email === key && prev.role === p.role ? prev : { email: key, role: p.role, displayName: p.displayName, addedAt: new Date() }));
            setStatus('member');
            if (!unsubProfile) unsubProfile = watchProfile(u, setProfile);
          } else {
            localStorage.removeItem(MEMBER_CACHE);
            localStorage.removeItem(LABELS_CACHE);
            setMember(null);
            setStatus('noAccess');
          }
        },
      );
    });
    return () => {
      unsub();
      unsubMember?.();
      unsubProfile?.();
    };
  }, []);

  const signIn = useCallback(async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      await signInWithPopup(auth, provider, browserPopupRedirectResolver);
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
      sessionStorage.setItem(REDIRECT_PENDING, '1');
      await signInWithRedirect(auth, provider, browserPopupRedirectResolver);
    }
  }, []);

  const signOut = useCallback(async () => {
    localStorage.removeItem(MEMBER_CACHE);
    localStorage.removeItem(LABELS_CACHE);
    await fbSignOut(auth);
  }, []);

  const changeLanguage = useCallback(
    async (lang: Lang) => {
      await setLanguage(lang);
      if (user && status === 'member') await updateDoc(doc(db, 'users', user.uid), { language: lang }).catch(() => undefined);
    },
    [user, status],
  );

  const value = useMemo<Session>(
    () => ({
      status,
      user,
      member,
      profile,
      isAdmin: member?.role === 'admin',
      displayName: profile?.displayName || user?.displayName || member?.displayName || emailKey(user?.email).split('@')[0],
      signIn,
      signOut,
      changeLanguage,
    }),
    [status, user, member, profile, signIn, signOut, changeLanguage],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function watchProfile(u: User, set: (p: UserProfile) => void): () => void {
  const ref = doc(db, 'users', u.uid);
  let ensured = false;
  return onSnapshot(ref, async (snap) => {
    if (snap.exists()) {
      const p = snap.data() as UserProfile;
      set(p);
      if (p.language && p.language !== localStorage.getItem('fkb.lang')) await setLanguage(p.language);
      return;
    }
    if (ensured || snap.metadata.fromCache) return;
    ensured = true;
    const exists = await getDoc(ref).then((s) => s.exists()).catch(() => true);
    if (exists) return;
    const profile = {
      email: emailKey(u.email),
      displayName: u.displayName ?? emailKey(u.email).split('@')[0],
      photoURL: u.photoURL ?? undefined,
      language: detectLanguage(),
      createdAt: serverTimestamp(),
    };
    await setDoc(ref, profile).catch((e) => console.warn('profile create failed', e));
  });
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}

/** For screens that only render for members. */
export function useMemberSession(): Session & { user: User; member: Member } {
  const s = useSession();
  if (!s.user || !s.member) throw new Error('member session required');
  return s as Session & { user: User; member: Member };
}
