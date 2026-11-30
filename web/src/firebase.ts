import { initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import { getAuth, connectAuthEmulator, type Auth } from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  connectFirestoreEmulator,
  type Firestore,
} from 'firebase/firestore';
import { getStorage, connectStorageEmulator, type FirebaseStorage } from 'firebase/storage';
import { getFunctions, connectFunctionsEmulator, httpsCallable, type Functions } from 'firebase/functions';
import type { Callables } from '@shared/types';
import { FUNCTIONS_REGION } from './config';

let app: FirebaseApp;
export let auth: Auth;
export let db: Firestore;
export let storage: FirebaseStorage;
export let functions: Functions;

const CONFIG_CACHE_KEY = 'fkb.firebaseConfig';

function envConfig(): FirebaseOptions | null {
  const e = import.meta.env;
  if (!e.VITE_FIREBASE_API_KEY || !e.VITE_FIREBASE_PROJECT_ID) return null;
  return {
    apiKey: e.VITE_FIREBASE_API_KEY,
    authDomain: e.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: e.VITE_FIREBASE_PROJECT_ID,
    storageBucket: e.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: e.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: e.VITE_FIREBASE_APP_ID,
  };
}

async function loadConfig(): Promise<FirebaseOptions> {
  try {
    const res = await fetch('/__/firebase/init.json', { cache: 'no-cache' });
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) {
      const cfg = (await res.json()) as FirebaseOptions;
      // Served by Firebase Hosting: use our own domain for auth so redirect sign-in
      // works without third-party storage (Safari / installed PWAs).
      if (location.hostname !== 'localhost') cfg.authDomain = location.host;
      localStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(cfg));
      return cfg;
    }
  } catch {
    // offline or local dev
  }
  const cached = localStorage.getItem(CONFIG_CACHE_KEY);
  if (cached) return JSON.parse(cached) as FirebaseOptions;
  const env = envConfig();
  if (env) return env;
  if (import.meta.env.VITE_USE_EMULATORS === 'true') {
    return { apiKey: 'demo-key', projectId: 'demo-familienkochbuch', authDomain: 'localhost', storageBucket: 'demo-familienkochbuch.appspot.com', appId: 'demo' };
  }
  throw new Error('Firebase config not found. Deploy to Firebase Hosting or create web/.env.local (see .env.example).');
}

export async function initFirebase(): Promise<void> {
  const cfg = await loadConfig();
  app = initializeApp(cfg);
  auth = getAuth(app);
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    ignoreUndefinedProperties: true,
  });
  storage = getStorage(app);
  functions = getFunctions(app, FUNCTIONS_REGION);

  if (import.meta.env.VITE_USE_EMULATORS === 'true') {
    const host = location.hostname;
    connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, 8080);
    connectStorageEmulator(storage, host, 9199);
    connectFunctionsEmulator(functions, host, 5001);
    // Test hook for automated UI checks against the emulators only.
    (window as unknown as Record<string, unknown>).__fkbEmulatorSignIn = async (email: string, password: string) => {
      const { signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile } = await import('firebase/auth');
      try {
        await signInWithEmailAndPassword(auth, email, password);
      } catch {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        await updateProfile(cred.user, { displayName: email.split('@')[0].replace(/^./, (c) => c.toUpperCase()) });
      }
    };
  }
}

/** Long-running AI callables (reprocessDraft, translateRecipe) run up to ~300 s server-side. */
export const AI_CALL_TIMEOUT = 300_000;

/** Typed callable wrapper based on the shared contract. */
export async function call<K extends keyof Callables>(name: K, req: Callables[K]['req'], opts?: { timeout?: number }): Promise<Callables[K]['res']> {
  const fn = httpsCallable<Callables[K]['req'], Callables[K]['res']>(functions, name, opts);
  const res = await fn(req);
  return res.data;
}
