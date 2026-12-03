import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Lang } from '@shared/types';
import { emailKey, prepareSignIn, useSession } from '../data/session';
import { LANGS, LANG_NAMES, setLanguage } from '../i18n';
import { errorMessage } from '../components/States';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LanguageSwitch() {
  const { i18n } = useTranslation();
  return (
    <div className="lang-switch" role="group">
      {LANGS.map((l: Lang) => (
        <button key={l} lang={l} className={i18n.language === l ? 'is-active' : ''} aria-pressed={i18n.language === l} onClick={() => setLanguage(l)}>
          {LANG_NAMES[l]}
        </button>
      ))}
    </div>
  );
}

export default function SignIn() {
  const { t } = useTranslation();
  const { signIn, sendEmailLink, completeEmailLink, emailLinkPending, emailLinkError, clearEmailLink } = useSession();
  const [busy, setBusy] = useState<'google' | 'email' | null>(null);
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(prepareSignIn, []);

  const displayedError = err ?? (emailLinkError === 'expired' ? t('auth.emailLinkExpired') : emailLinkError);

  function friendlyEmailError(e: unknown): string {
    const code = (e as { code?: string })?.code ?? '';
    if (code === 'auth/invalid-email') return t('auth.invalidEmail');
    if (code === 'auth/invalid-action-code' || code === 'auth/expired-action-code') return t('auth.emailLinkExpired');
    return errorMessage(e);
  }

  async function onSendLink(target: string) {
    const clean = emailKey(target);
    if (!EMAIL_RE.test(clean)) {
      setErr(t('auth.invalidEmail'));
      return;
    }
    setBusy('email');
    setErr(null);
    try {
      await sendEmailLink(clean);
      setSentTo(clean);
    } catch (e) {
      setErr(friendlyEmailError(e));
    } finally {
      setBusy(null);
    }
  }

  async function onCompleteLink() {
    const clean = emailKey(email);
    if (!EMAIL_RE.test(clean)) {
      setErr(t('auth.invalidEmail'));
      return;
    }
    setBusy('email');
    setErr(null);
    try {
      await completeEmailLink(clean);
    } catch (e) {
      setErr(friendlyEmailError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="welcome">
      <div className="welcome-plate">
        <img src="/icons/icon-192.png" alt="" width={88} height={88} />
        <h1 className="wordmark">{t('app.name')}</h1>
        <p className="welcome-tagline">{t('auth.tagline')}</p>

        {emailLinkPending ? (
          <form
            className="auth-email-form"
            onSubmit={(e) => {
              e.preventDefault();
              void onCompleteLink();
            }}
          >
            <p className="auth-hint">{t('auth.confirmEmailHint')}</p>
            <input
              type="email"
              dir="ltr"
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t('auth.emailPlaceholder')}
              aria-label={t('auth.emailLabel')}
              required
            />
            <button type="submit" className="btn btn-primary btn-lg" disabled={busy !== null}>
              {busy === 'email' ? t('auth.signingIn') : t('auth.completeEmailSignIn')}
            </button>
            <button type="button" className="btn btn-link" onClick={clearEmailLink} disabled={busy !== null}>
              {t('common.cancel')}
            </button>
          </form>
        ) : sentTo ? (
          <div className="auth-sent" role="status" aria-live="polite">
            <h2>{t('auth.emailLinkSentTitle')}</h2>
            <p>{t('auth.emailLinkSentBody', { email: sentTo })}</p>
            <div className="btn-row">
              <button type="button" className="btn btn-soft" onClick={() => void onSendLink(sentTo)} disabled={busy !== null}>
                {busy === 'email' ? t('common.sending') : t('auth.resendLink')}
              </button>
              <button
                type="button"
                className="btn btn-link"
                onClick={() => {
                  setSentTo(null);
                  setErr(null);
                }}
                disabled={busy !== null}
              >
                {t('auth.otherEmail')}
              </button>
            </div>
          </div>
        ) : (
          <>
            <button
              className="btn btn-primary btn-lg auth-google-btn"
              disabled={busy !== null}
              onClick={async () => {
                setBusy('google');
                setErr(null);
                try {
                  await signIn();
                } catch (e) {
                  setErr(errorMessage(e));
                } finally {
                  setBusy(null);
                }
              }}
            >
              <GoogleG /> {busy === 'google' ? t('auth.signingIn') : t('auth.signIn')}
            </button>

            <div className="auth-divider" aria-hidden="true">
              <span>{t('auth.or')}</span>
            </div>

            <form
              className="auth-email-form"
              onSubmit={(e) => {
                e.preventDefault();
                void onSendLink(email);
              }}
            >
              <input
                type="email"
                dir="ltr"
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('auth.emailPlaceholder')}
                aria-label={t('auth.emailLabel')}
              />
              <button type="submit" className="btn btn-soft btn-lg" disabled={busy !== null}>
                {busy === 'email' ? t('common.sending') : t('auth.sendEmailLink')}
              </button>
              <p className="auth-hint">{t('auth.emailLinkHint')}</p>
            </form>
          </>
        )}

        {displayedError && <p className="form-error">{displayedError}</p>}
      </div>
      <LanguageSwitch />
    </div>
  );
}

function GoogleG() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
