import type { Lang } from '@shared/types';

export type EmailLinkErrorKind = 'expired' | 'invalid' | 'tooMany' | 'failed';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(normalizeEmail(email));
}

/**
 * Classifies Firebase Auth email-link error codes into localized error keys + whether the URL link
 * itself is dead (expired/used) and should be stripped vs kept for the confirm-email fallback form.
 */
export function classifyEmailLinkError(e: unknown): { kind: EmailLinkErrorKind; deadLink: boolean } {
  const code = (e as { code?: string })?.code ?? '';
  if (code === 'auth/invalid-action-code' || code === 'auth/expired-action-code') {
    return { kind: 'expired', deadLink: true };
  }
  if (code === 'auth/invalid-email') {
    return { kind: 'invalid', deadLink: false };
  }
  if (code === 'auth/too-many-requests') {
    return { kind: 'tooMany', deadLink: false };
  }
  return { kind: 'failed', deadLink: false };
}

/** Builds the initial users/{uid} profile payload without undefined fields (safe for non-Google users). */
export function buildInitialProfile(
  u: { email?: string | null; displayName?: string | null; photoURL?: string | null },
  memberDisplayName: string | undefined,
  language: Lang,
): { email: string; displayName: string; photoURL?: string; language: Lang } {
  const email = normalizeEmail(u.email);
  return {
    email,
    displayName: u.displayName || memberDisplayName || email.split('@')[0],
    ...(u.photoURL ? { photoURL: u.photoURL } : {}),
    language,
  };
}
