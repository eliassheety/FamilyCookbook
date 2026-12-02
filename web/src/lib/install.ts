// Platform detection & PWA install prompt capture (Android/Desktop 1-tap install + iOS guided install).
import { useEffect, useState } from 'react';

export type PlatformOS = 'ios' | 'android' | 'desktop';

export interface PlatformInfo {
  os: PlatformOS;
  /** True on iOS Safari (the only iOS browser where "Add to Home Screen" works cleanly). */
  isSafari: boolean;
  /** True when opened inside an in-app browser (WhatsApp, Instagram, Facebook, etc.). */
  isInApp: boolean;
}

const IN_APP_RE = /FBAN|FBAV|Instagram|WhatsApp|Line\/|Snapchat|Twitter|MicroMessenger/i;
const IOS_ALT_BROWSER_RE = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i;

export function detectPlatform(
  ua = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0,
): PlatformInfo {
  const isInApp = IN_APP_RE.test(ua);
  const isAndroid = /Android/i.test(ua);
  // Modern iPads report a Macintosh UA with maxTouchPoints > 1.
  const isIOS = !isAndroid && (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1));
  const os: PlatformOS = isIOS ? 'ios' : isAndroid ? 'android' : 'desktop';
  const isSafari = isIOS && /Safari/i.test(ua) && !IOS_ALT_BROWSER_RE.test(ua) && !isInApp;
  return { os, isSafari, isInApp };
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedFlag = isStandalone();
let initialized = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

/** Call once at app startup so an early `beforeinstallprompt` event is never missed. */
export function initInstallPrompt(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  installedFlag = isStandalone();
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installedFlag = true;
    notify();
  });
}

export async function triggerNativeInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable';
  const evt = deferredPrompt;
  deferredPrompt = null;
  notify();
  try {
    await evt.prompt();
    const { outcome } = await evt.userChoice;
    if (outcome === 'accepted') {
      installedFlag = true;
      notify();
    }
    return outcome;
  } catch {
    return 'unavailable';
  }
}

export function useInstallState() {
  const [, bump] = useState(0);
  useEffect(() => {
    initInstallPrompt();
    const fn = () => bump((n) => n + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  const platform = detectPlatform();
  return {
    ...platform,
    installed: installedFlag,
    canNativeInstall: !!deferredPrompt,
    triggerNativeInstall,
  };
}
