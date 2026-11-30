// Shared constants for the "real phone" checks (layout + Lighthouse) against the Firebase emulators.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const PROJECT_ID = 'demo-kochbuch';
export const BUCKET = `${PROJECT_ID}.appspot.com`;
export const HOST = '127.0.0.1';
export const PORTS = { auth: 9099, firestore: 8080, storage: 9199, preview: 4173 } as const;
export const BASE_URL = `http://${HOST}:${PORTS.preview}`;
export const PASSWORD = 'secret123';

export const E2E_DIR = fileURLToPath(new URL('.', import.meta.url));
export const WEB_DIR = fileURLToPath(new URL('..', import.meta.url));
export const REPO_DIR = fileURLToPath(new URL('../..', import.meta.url));
/** Production build talking to the emulators (kept apart from dist/, which is what gets deployed). */
export const BUILD_DIR = fileURLToPath(new URL('./.build', import.meta.url));
export const ARTIFACTS_DIR = fileURLToPath(new URL('./artifacts', import.meta.url));

/** Vite env for the emulator build (see src/firebase.ts: VITE_USE_EMULATORS exposes the test sign-in hook). */
export const BUILD_ENV = {
  VITE_USE_EMULATORS: 'true',
  VITE_FIREBASE_API_KEY: 'demo-key',
  VITE_FIREBASE_AUTH_DOMAIN: 'localhost',
  VITE_FIREBASE_PROJECT_ID: PROJECT_ID,
  VITE_FIREBASE_STORAGE_BUCKET: BUCKET,
  VITE_FIREBASE_MESSAGING_SENDER_ID: '0',
  VITE_FIREBASE_APP_ID: 'demo',
};

export type Lang = 'de' | 'en' | 'ar';
export const LANGS: Lang[] = ['de', 'en', 'ar'];
export type Role = 'admin' | 'member' | 'stranger';

/** One test user per role and UI language (the profile language wins over localStorage in the app). */
export const userEmail = (role: Role, lang: Lang) => `${role}-${lang}@example.com`;
export const userUid = (role: Role, lang: Lang) => `${role}-${lang}`;

/**
 * Chromium binary: Playwright's own build if installed (CI: `npx playwright install --with-deps chromium`),
 * otherwise CHROME_PATH or a locally available Chrome.
 */
export function chromePath(pwDefault?: string): string | undefined {
  const candidates = [
    process.env.CHROME_PATH,
    pwDefault,
    '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  return candidates.find((p) => p && existsSync(p));
}
