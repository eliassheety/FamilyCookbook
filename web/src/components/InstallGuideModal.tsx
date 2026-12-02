// Guided install modal (lazy-loaded on button click to keep the initial JS bundle small).
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useInstallState } from '../lib/install';
import { Modal } from './Modal';
import { Icon } from './Icon';

export default function InstallGuideModal({ onClose, showShortcutLink }: { onClose: () => void; showShortcutLink?: boolean }) {
  const { t } = useTranslation();
  const { os, isSafari } = useInstallState();
  const steps = t(os === 'ios' ? 'install.iosSteps' : os === 'android' ? 'install.androidSteps' : 'install.desktopSteps', {
    returnObjects: true,
  }) as string[];

  return (
    <Modal
      title={t('install.title')}
      onClose={onClose}
      footer={
        <div className="btn-row">
          {os === 'ios' && showShortcutLink && (
            <Link to="/settings#iphone-share" className="btn btn-soft" onClick={onClose}>
              <Icon name="share" size={18} /> {t('install.iosShortcutLink')}
            </Link>
          )}
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {t('common.done')}
          </button>
        </div>
      }
    >
      <div className="stack">
        {os === 'ios' && !isSafari && (
          <div className="callout callout-warn" role="note">
            <Icon name="alert" size={20} />
            <p>{t('install.openInSafari')}</p>
          </div>
        )}
        <ol className="howto">
          {steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      </div>
    </Modal>
  );
}
