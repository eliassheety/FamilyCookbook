// System-aware "Install app" button, dismissible browser banner, and guided install modal.
import { Suspense, lazy, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useInstallState } from '../lib/install';
import { Icon } from './Icon';

const InstallGuideModal = lazy(() => import('./InstallGuideModal'));

const DISMISS_KEY = 'fkb.installDismissed';

/** Single smart button: triggers native OS install when available, else opens the device-specific guide. */
export function InstallActionButton({
  className = 'btn btn-primary',
  showShortcutLink = false,
}: {
  className?: string;
  showShortcutLink?: boolean;
}) {
  const { t } = useTranslation();
  const { canNativeInstall, triggerNativeInstall } = useInstallState();
  const [guideOpen, setGuideOpen] = useState(false);

  async function onClick() {
    if (canNativeInstall) {
      const outcome = await triggerNativeInstall();
      if (outcome === 'accepted') return;
      if (outcome === 'dismissed') return;
    }
    setGuideOpen(true);
  }

  return (
    <>
      <button type="button" className={className} onClick={() => void onClick()}>
        <Icon name="download" size={18} /> {t('install.button')}
      </button>
      {guideOpen && (
        <Suspense fallback={null}>
          <InstallGuideModal onClose={() => setGuideOpen(false)} showShortcutLink={showShortcutLink} />
        </Suspense>
      )}
    </>
  );
}

/** Calm dismissible install card on Home, shown only in a browser when the app isn't installed yet. */
export function InstallBanner() {
  const { t } = useTranslation();
  const { os, installed, canNativeInstall } = useInstallState();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (installed || dismissed) return null;
  if (os === 'desktop' && !canNativeInstall) return null;

  const desc = os === 'ios' ? t('install.bannerIos') : os === 'android' ? t('install.bannerAndroid') : t('install.bannerDesktop');

  return (
    <div className="install-banner" role="region" aria-label={t('install.title')}>
      <div className="install-banner-copy">
        <strong>{t('install.bannerTitle')}</strong>
        <span>{desc}</span>
      </div>
      <div className="install-banner-actions">
        <InstallActionButton className="btn btn-primary" showShortcutLink />
        <button
          type="button"
          className="icon-btn"
          aria-label={t('install.dismiss')}
          onClick={() => {
            setDismissed(true);
            try {
              localStorage.setItem(DISMISS_KEY, '1');
            } catch {
              /* ignore storage errors */
            }
          }}
        >
          <Icon name="close" size={18} />
        </button>
      </div>
    </div>
  );
}

/** Settings panel: shows installed status + Share tip, or the smart Install button. */
export function InstallPanel() {
  const { t } = useTranslation();
  const { os, installed } = useInstallState();
  const desc = os === 'ios' ? t('install.bannerIos') : os === 'android' ? t('install.bannerAndroid') : t('install.bannerDesktop');

  return (
    <section className="panel install-panel">
      <h2>{t('install.title')}</h2>
      {installed ? (
        <div className="stack">
          <p className="install-badge">
            <Icon name="check" size={18} /> {t('install.installedBadge')}
          </p>
          {os === 'android' && <p className="muted">{t('install.androidShareReady')}</p>}
          {os === 'ios' && <p className="muted">{t('install.iosShareTip')}</p>}
        </div>
      ) : (
        <div className="stack">
          <p className="muted">{desc}</p>
          <div>
            <InstallActionButton className="btn btn-primary" />
          </div>
        </div>
      )}
    </section>
  );
}
