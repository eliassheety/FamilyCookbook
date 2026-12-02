import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/global.css';
import './styles/theme.css';
import { i18nReady } from './i18n';
import { initFirebase } from './firebase';
import { initInstallPrompt } from './lib/install';
import { setupPwaUpdates } from './lib/pwaUpdate';
import App from './App';

initInstallPrompt();

// Returning members: start fetching the likely LCP image in parallel with Firebase init so it is
// already warm in the HTTP cache by the time Firestore renders the first card or recipe hero.
try {
  if (localStorage.getItem('fkb.member')) {
    const path = window.location.pathname;
    const key = path === '/' ? 'fkb.lcpHome' : /^\/r\/([^/]+)$/.test(path) ? `fkb.lcp:${path.slice(3)}` : null;
    const url = key ? localStorage.getItem(key) : null;
    if (url && /^https?:/.test(url)) {
      const link = document.createElement('link');
      link.rel = 'preload';
      link.as = 'image';
      link.href = url;
      link.setAttribute('fetchpriority', 'high');
      document.head.appendChild(link);
    }
  }
} catch {
  /* ignore storage errors */
}

const root = createRoot(document.getElementById('root')!);

async function start() {
  try {
    await Promise.all([initFirebase(), i18nReady]);
  } catch (e) {
    root.render(
      <div className="state state-error" role="alert" style={{ padding: 24 }}>
        <p>{e instanceof Error ? e.message : String(e)}</p>
      </div>,
    );
    return;
  }
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  // Register the service worker after initial render & load so workbox-window doesn't compete with LCP/TBT.
  const startPwa = () => setTimeout(() => void setupPwaUpdates(), 2500);
  if (document.readyState === 'complete') startPwa();
  else window.addEventListener('load', startPwa, { once: true });
}

void start();
