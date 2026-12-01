// Automatic PWA update checks on foreground resume + safe auto-reload when a new service worker activates.

const EDITING_ROUTE_RE = /(?:^\/(?:import|new)(?:\/|$)|^\/drafts\/.+|\/edit(?:\/|$))/;
const FORM_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const UPDATE_THROTTLE_MS = 60_000;
const UPDATE_POLL_MS = 60 * 60_000;

/** Avoids discarding unsaved text when a new deploy arrives while the user is editing or typing. */
export function isSafeToAutoReload(pathname: string, activeTag?: string | null, isContentEditable = false): boolean {
  if (EDITING_ROUTE_RE.test(pathname)) return false;
  if (isContentEditable) return false;
  if (activeTag && FORM_TAGS.has(activeTag.toUpperCase())) return false;
  return true;
}

export async function setupPwaUpdates(): Promise<void> {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;

  const hadController = !!navigator.serviceWorker.controller;
  let pendingReload = false;
  let reloading = false;
  let lastCheck = Date.now();

  const tryReload = () => {
    if (reloading || !pendingReload) return;
    const el = document.activeElement as HTMLElement | null;
    if (!isSafeToAutoReload(window.location.pathname, el?.tagName, !!el?.isContentEditable)) return;
    reloading = true;
    window.location.reload();
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    pendingReload = true;
    tryReload();
  });

  // If an update arrived while the user was editing, apply it as soon as they navigate away.
  window.addEventListener('popstate', () => setTimeout(tryReload, 50));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') tryReload();
  });

  const { registerSW } = await import('virtual:pwa-register');
  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, reg) {
      if (!reg) return;
      const checkNow = () => {
        const now = Date.now();
        if (now - lastCheck < UPDATE_THROTTLE_MS) return;
        lastCheck = now;
        void reg.update().catch(() => undefined);
      };
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkNow();
      });
      window.addEventListener('online', checkNow);
      setInterval(() => {
        if (document.visibilityState === 'visible') checkNow();
      }, UPDATE_POLL_MS);
    },
  });
}
