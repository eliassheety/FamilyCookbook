import { describe, expect, it } from 'vitest';
import { buildInitialProfile, classifyEmailLinkError, isValidEmail, normalizeEmail } from './authLink';

describe('authLink helpers', () => {
  it('normalizes and validates non-Gmail email addresses', () => {
    expect(normalizeEmail('  Lody@AON.at ')).toBe('lody@aon.at');
    expect(isValidEmail('Lody@aon.at')).toBe(true);
    expect(isValidEmail('not-an-email')).toBe(false);
    expect(isValidEmail('a@b')).toBe(false);
  });

  it('classifies expired/used links as dead links to strip, while preserving URL on mismatched email', () => {
    expect(classifyEmailLinkError({ code: 'auth/invalid-action-code' })).toEqual({ kind: 'expired', deadLink: true });
    expect(classifyEmailLinkError({ code: 'auth/expired-action-code' })).toEqual({ kind: 'expired', deadLink: true });
    expect(classifyEmailLinkError({ code: 'auth/invalid-email' })).toEqual({ kind: 'invalid', deadLink: false });
    expect(classifyEmailLinkError({ code: 'auth/too-many-requests' })).toEqual({ kind: 'tooMany', deadLink: false });
    expect(classifyEmailLinkError(new Error('network error'))).toEqual({ kind: 'failed', deadLink: false });
  });

  it('builds initial profile without undefined photoURL and falls back to member displayName', () => {
    const emailOnly = buildInitialProfile({ email: 'Lody@aon.at', displayName: null, photoURL: null }, 'Tante Lody', 'de');
    expect(emailOnly).toEqual({ email: 'lody@aon.at', displayName: 'Tante Lody', language: 'de' });
    expect('photoURL' in emailOnly).toBe(false);

    const noName = buildInitialProfile({ email: 'lody@aon.at', displayName: null, photoURL: null }, undefined, 'ar');
    expect(noName).toEqual({ email: 'lody@aon.at', displayName: 'lody', language: 'ar' });

    const googleUser = buildInitialProfile(
      { email: 'sami@gmail.com', displayName: 'Sami', photoURL: 'https://lh3.googleusercontent.com/a/1' },
      'Ignored',
      'en',
    );
    expect(googleUser).toEqual({
      email: 'sami@gmail.com',
      displayName: 'Sami',
      photoURL: 'https://lh3.googleusercontent.com/a/1',
      language: 'en',
    });
  });
});
