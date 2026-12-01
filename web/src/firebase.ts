import { initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import {
  initializeAuth,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  type Auth,
} from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  connectFirestoreEmulator,
  type Firestore,
} from 'firebase/firestore';
import { getStorage, connectStorageEmulator, type FirebaseStorage } from 'firebase/storage';
import type { Functions } from 'firebase/functions';
import type { Callables } from '@shared/types';
import { FUNCTIONS_REGION } from './config';

let app: FirebaseApp;
export let auth: Auth;
export let db: Firestore;
export let storage: FirebaseStorage;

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

async function fetchHostingConfig(): Promise<FirebaseOptions | null> {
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
  return null;
}

async function loadConfig(): Promise<FirebaseOptions> {
  // Returning visitors: start with the remembered config right away (one network round trip less
  // before the first screen on slow phones) and refresh it in the background for next time.
  const cached = localStorage.getItem(CONFIG_CACHE_KEY);
  if (cached) {
    void fetchHostingConfig();
    return JSON.parse(cached) as FirebaseOptions;
  }
  const hosted = await fetchHostingConfig();
  if (hosted) return hosted;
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
  // Like getAuth(), but without registering the popup/redirect resolver: on phones getAuth() loads
  // Google's sign-in iframe (apis.google.com) on *every* start, even for members who are long signed in.
  // The resolver is passed explicitly where it's needed (data/session.tsx, sign-in screen only).
  auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence] });
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    ignoreUndefinedProperties: true,
  });
  storage = getStorage(app);

  if (import.meta.env.VITE_USE_EMULATORS === 'true') {
    const host = location.hostname;
    const port = (v: string | undefined, d: number) => Number(v) || d; // e2e may shift ports (E2E_PORT_OFFSET)
    connectAuthEmulator(auth, `http://${host}:${port(import.meta.env.VITE_EMULATOR_AUTH_PORT, 9099)}`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, port(import.meta.env.VITE_EMULATOR_FIRESTORE_PORT, 8080));
    connectStorageEmulator(storage, host, port(import.meta.env.VITE_EMULATOR_STORAGE_PORT, 9199));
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

const useEmulators = () => import.meta.env.VITE_USE_EMULATORS === 'true';

// The Functions SDK is loaded on first call, not at startup: callables are user actions (approve,
// translate, …) and leaving the SDK out keeps the first screen's JavaScript small on phones.
let functionsMod: Promise<typeof import('firebase/functions') & { functions: Functions }> | null = null;
function loadFunctions() {
  functionsMod ??= import('firebase/functions').then((m) => {
    const functions = m.getFunctions(app, FUNCTIONS_REGION);
    if (useEmulators()) m.connectFunctionsEmulator(functions, location.hostname, 5001);
    return { ...m, functions };
  });
  return functionsMod;
}

/** Typed callable wrapper based on the shared contract. */
export async function call<K extends keyof Callables>(name: K, req: Callables[K]['req'], opts?: { timeout?: number }): Promise<Callables[K]['res']> {
  const { httpsCallable, functions } = await loadFunctions();
  const fn = httpsCallable<Callables[K]['req'], Callables[K]['res']>(functions, name, opts);
  const res = await fn(req);
  return res.data;
}
