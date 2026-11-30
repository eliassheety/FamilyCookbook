import { NavLink, Outlet, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useEffect, useState } from 'react';
import { useCookbook } from '../data/cookbook';
import { useSession } from '../data/session';
import { Icon, type IconName } from './Icon';

function useOnline() {
  const [online, set] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => set(true);
    const off = () => set(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

export function Layout() {
  const { t } = useTranslation();
  const { openDrafts } = useCookbook();
  const { isAdmin } = useSession();
  const online = useOnline();
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const item = (to: string, icon: IconName, label: string, badge?: number) => (
    <NavLink to={to} end={to === '/'} className="nav-item">
      <span className="nav-icon">
        <Icon name={icon} size={24} />
        {badge ? <span className="badge">{badge}</span> : null}
      </span>
      <span className="nav-label">{label}</span>
    </NavLink>
  );

  return (
    <div className="shell">
      {!online && <div className="offline-bar">{t('app.offline')}</div>}
      <main className="main" id="main">
        <Outlet />
      </main>
      <nav className="bottom-nav" aria-label={t('nav.main')}>
        {item('/', 'book', t('nav.home'))}
        {item('/c', 'folder', t('nav.collections'))}
        <NavLink to="/import" className="nav-add" aria-label={t('nav.add')}>
          <Icon name="plus" size={30} strokeWidth={2.6} />
        </NavLink>
        {item('/drafts', 'inbox', t('nav.drafts'), openDrafts.length)}
        {isAdmin ? item('/admin', 'shield', t('nav.admin')) : item('/settings', 'gear', t('nav.settingsShort'))}
      </nav>
    </div>
  );
}

/** Page header with optional back button and trailing actions. */
export function PageHeader({ title, back, onBack, children }: { title: string; back?: boolean; /** Custom back action (default: browser history). */ onBack?: () => void; children?: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <header className="page-header">
      {back && (
        <button className="icon-btn" onClick={onBack ?? (() => (history.length > 1 ? history.back() : (location.href = '/')))} aria-label={t('common.back')}>
          <Icon name="back" className="flip-rtl" />
        </button>
      )}
      <h1>{title}</h1>
      <div className="page-header-actions">{children}</div>
    </header>
  );
}
