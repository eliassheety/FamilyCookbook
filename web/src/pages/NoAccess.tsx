import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addDoc, collection, getDocs, query, serverTimestamp, where } from 'firebase/firestore';
import { db, call } from '../firebase';
import { emailKey, useSession } from '../data/session';
import { LanguageSwitch } from './SignIn';
import { errorMessage } from '../components/States';

export default function NoAccess() {
  const { t } = useTranslation();
  const { user, signOut } = useSession();
  const [state, setState] = useState<'checking' | 'none' | 'pending'>('checking');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [showClaim, setShowClaim] = useState(true);

  useEffect(() => {
    if (!user) return;
    // type == 'self' lets the rules prove the query only returns the caller's own requests.
    getDocs(query(collection(db, 'accessRequests'), where('type', '==', 'self'), where('requesterUid', '==', user.uid), where('status', '==', 'open')))
      .then((s) => setState(s.empty ? 'none' : 'pending'))
      .catch(() => setState('none'));
  }, [user]);

  if (!user) return null;
  const email = emailKey(user.email);

  async function request() {
    setBusy(true);
    setErr(null);
    try {
      const trimmedNote = note.trim();
      await addDoc(collection(db, 'accessRequests'), {
        email,
        ...(user!.displayName ? { name: user!.displayName } : {}),
        ...(trimmedNote ? { note: trimmedNote } : {}),
        type: 'self',
        requesterUid: user!.uid,
        status: 'open',
        createdAt: serverTimestamp(),
      });
      setState('pending');
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function claim() {
    setBusy(true);
    try {
      const res = await call('claimAdmin', {});
      if (res.ok) location.reload();
      else setShowClaim(false);
    } catch {
      setShowClaim(false); // not an initial admin, or an admin already exists
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="welcome">
      <div className="welcome-plate">
        <img src="/icons/icon-192.png" alt="" width={72} height={72} />
        {state === 'pending' ? (
          <>
            <h1>{t('auth.requested')}</h1>
            <p>{t('auth.requestedBody')}</p>
          </>
        ) : (
          <>
            <h1>{t('auth.noAccessTitle')}</h1>
            <p>{t('auth.noAccessBody', { email })}</p>
            {state === 'none' && (
              <div className="stack">
                <label className="field">
                  <span>
                    {t('auth.note')} <small>({t('common.optional')})</small>
                  </span>
                  <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('auth.notePlaceholder')} />
                </label>
                <button className="btn btn-primary btn-lg" onClick={request} disabled={busy}>
                  {busy ? t('common.sending') : t('auth.requestAccess')}
                </button>
              </div>
            )}
            {err && <p className="form-error">{t('common.error', { message: err })}</p>}
          </>
        )}
        {showClaim && (
          <div className="claim">
            <button className="btn btn-ghost" onClick={claim} disabled={busy}>
              {t('auth.becomeAdmin')}
            </button>
            <small>{t('auth.becomeAdminHint')}</small>
          </div>
        )}
        <button className="btn btn-link" onClick={signOut}>
          {t('auth.otherAccount')}
        </button>
      </div>
      <LanguageSwitch />
    </div>
  );
}
