import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/readex-pro/full.css';
import './styles/global.css';
import { i18nReady } from './i18n';
import { initFirebase } from './firebase';
import App from './App';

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
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    const { registerSW } = await import('virtual:pwa-register');
    registerSW({ immediate: true });
  }
}

void start();
