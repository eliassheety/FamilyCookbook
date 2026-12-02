import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { addDoc, collection, onSnapshot, serverTimestamp } from 'firebase/firestore';
import type { Lang } from '@shared/types';
import { db, call } from '../firebase';
import { useMemberSession } from '../data/session';
import { tsToDate, type ImportTokenMeta, type WithId } from '../data/types';
import { LANGS, LANG_NAMES, intlLocale } from '../i18n';
import { SHORTCUT_ICLOUD_URL } from '../config';
import { PageHeader } from '../components/Layout';
import { Icon } from '../components/Icon';
import { InstallPanel } from '../components/InstallApp';
import { errorMessage } from '../components/States';
import { useToast } from '../components/Toast';
import { useInstallState } from '../lib/install';
import { useTextSize, type TextSize } from '../lib/textSize';

function Invite() {
  const { t } = useTranslation();
  const { user, displayName } = useMemberSession();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await addDoc(collection(db, 'accessRequests'), {
            email: email.trim().toLowerCase(),
            name: name.trim() || undefined,
            note: note.trim() || undefined,
            type: 'referral',
            referredBy: user.uid,
            referredByName: displayName,
            status: 'open',
            createdAt: serverTimestamp(),
          });
          toast(t('settings.inviteSent'));
          setEmail('');
          setName('');
          setNote('');
        } catch (err) {
          toast(t('common.error', { message: errorMessage(err) }), 'error');
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="muted">{t('settings.inviteBody')}</p>
      <label className="field">
        <span>{t('settings.inviteEmail')}</span>
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" autoComplete="off" />
      </label>
      <label className="field">
        <span>{t('settings.inviteName')}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} dir="auto" />
      </label>
      <label className="field">
        <span>
          {t('settings.inviteNote')} <small>({t('common.optional')})</small>
        </span>
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} dir="auto" />
      </label>
      <button className="btn btn-primary align-start" disabled={busy || !email.includes('@')}>
        <Icon name="send" className="flip-rtl" /> {busy ? t('common.sending') : t('settings.inviteSend')}
      </button>
    </form>
  );
}

function IphoneSetup() {
  const { t, i18n } = useTranslation();
  const { user, displayName } = useMemberSession();
  const toast = useToast();
  const [tokens, setTokens] = useState<WithId<ImportTokenMeta>[]>([]);
  const [label, setLabel] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const endpoint = `${location.origin}/api/import`;
  const fmt = new Intl.DateTimeFormat(intlLocale(i18n.language as Lang), { dateStyle: 'medium' });

  useEffect(
    () =>
      onSnapshot(
        collection(db, 'users', user.uid, 'importTokens'),
        (s) => setTokens(s.docs.map((d) => ({ id: d.id, ...(d.data() as ImportTokenMeta) }))),
        () => setTokens([]),
      ),
    [user.uid],
  );

  const steps = t('settings.manualSteps', { returnObjects: true, url: endpoint }) as unknown as string[];

  return (
    <div className="stack">
      <p className="muted">{t('settings.iphoneBody')}</p>
      <form
        className="inline-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const res = await call('createImportToken', { label: label.trim() || `iPhone ${displayName}` });
            setFresh(res.token);
            setLabel('');
          } catch (err) {
            toast(t('common.error', { message: errorMessage(err) }), 'error');
          } finally {
            setBusy(false);
          }
        }}
      >
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t('settings.tokenLabelPlaceholder', { name: displayName })} aria-label={t('settings.tokenLabel')} dir="auto" />
        <button className="btn btn-primary" disabled={busy}>
          <Icon name="phone" /> {t('settings.createToken')}
        </button>
      </form>

      {fresh && (
        <div className="callout callout-warn token-box">
          <p>{t('settings.tokenOnce')}</p>
          <code dir="ltr">{fresh}</code>
          <button
            className="btn btn-soft"
            onClick={async () => {
              await navigator.clipboard.writeText(fresh);
              toast(t('common.copied'));
            }}
          >
            <Icon name="copy" /> {t('common.copy')}
          </button>
        </div>
      )}

      {SHORTCUT_ICLOUD_URL ? (
        <a className="btn btn-soft align-start" href={SHORTCUT_ICLOUD_URL} target="_blank" rel="noopener noreferrer">
          <Icon name="link" /> {t('settings.getShortcut')}
        </a>
      ) : (
        <ol className="howto">
          {steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      )}

      <h3>{t('settings.tokens')}</h3>
      {tokens.length === 0 ? (
        <p className="muted">{t('settings.noTokens')}</p>
      ) : (
        <ul className="token-list">
          {tokens.map((tk) => {
            const used = tsToDate(tk.lastUsedAt);
            return (
              <li key={tk.id} className={tk.revoked ? 'is-revoked' : ''}>
                <div>
                  <strong dir="auto">{tk.label}</strong>
                  <small>{tk.revoked ? t('settings.revoked') : used ? t('settings.lastUsed', { date: fmt.format(used) }) : t('settings.neverUsed')}</small>
                </div>
                {!tk.revoked && (
                  <button
                    className="btn btn-soft danger"
                    onClick={async () => {
                      if (!confirm(t('settings.revokeConfirm'))) return;
                      try {
                        await call('revokeImportToken', { tokenId: tk.id });
                      } catch (err) {
                        toast(errorMessage(err), 'error');
                      }
                    }}
                  >
                    {t('settings.revoke')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default function Settings() {
  const { t, i18n } = useTranslation();
  const { user, member, isAdmin, signOut, changeLanguage } = useMemberSession();
  const { os } = useInstallState();
  const [textSize, setTextSize] = useTextSize();
  const textSizes: TextSize[] = ['normal', 'large'];
  return (
    <div className="page settings">
      <PageHeader title={t('settings.title')}>
        {isAdmin && (
          <Link className="icon-btn" to="/admin" aria-label={t('nav.admin')}>
            <Icon name="shield" />
          </Link>
        )}
      </PageHeader>

      <section className="panel">
        <h2>{t('settings.language')}</h2>
        <div className="lang-switch big" role="radiogroup" aria-label={t('settings.language')}>
          {LANGS.map((l) => (
            <button key={l} role="radio" lang={l} aria-checked={i18n.language === l} className={i18n.language === l ? 'is-active' : ''} onClick={() => changeLanguage(l)}>
              {LANG_NAMES[l]}
            </button>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2>{t('settings.textSize')}</h2>
        <p className="muted">{t('settings.textSizeHint')}</p>
        <div className="lang-switch big text-size-switch" role="radiogroup" aria-label={t('settings.textSize')}>
          {textSizes.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={textSize === s} className={textSize === s ? 'is-active' : ''} onClick={() => setTextSize(s)}>
              <span className={`text-size-sample is-${s}`} aria-hidden="true">
                Aa
              </span>
              <span>{t(`settings.textSizeOption.${s}`)}</span>
            </button>
          ))}
        </div>
      </section>

      <InstallPanel />

      <section className="panel">
        <h2>{t('settings.invite')}</h2>
        <Invite />
      </section>

      {os === 'android' ? (
        <details className="panel install-details" id="iphone-share">
          <summary>{t('install.otherIphone')}</summary>
          <div className="install-details-body">
            <IphoneSetup />
          </div>
        </details>
      ) : (
        <section className="panel" id="iphone-share">
          <h2>{t('settings.iphone')}</h2>
          <IphoneSetup />
        </section>
      )}

      <section className="panel">
        <h2>{t('settings.account')}</h2>
        <p>
          {t('settings.signedInAs', { email: user.email })} · {t(`settings.role.${member.role}`)}
        </p>
        <button className="btn btn-soft" onClick={signOut}>
          <Icon name="logout" className="flip-rtl" /> {t('auth.signOut')}
        </button>
      </section>
    </div>
  );
}
