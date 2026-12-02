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
  void setupPwaUpdates();
}

void start();
