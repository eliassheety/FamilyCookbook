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
import type { FirebaseStorage } from 'firebase/storage';
import type { Functions } from 'firebase/functions';
import type { Callables } from '@shared/types';
import { FUNCTIONS_REGION } from './config';

let app: FirebaseApp;
export let auth: Auth;
export let db: Firestore;
let storageBucket = '';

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

const emulatorPort = (v: string | undefined, d: number) => Number(v) || d; // e2e may shift ports (E2E_PORT_OFFSET)
const useEmulators = () => import.meta.env.VITE_USE_EMULATORS === 'true';

export async function initFirebase(): Promise<void> {
  const cfg = await loadConfig();
  storageBucket = cfg.storageBucket ?? '';
  app = initializeApp(cfg);
  // Like getAuth(), but without registering the popup/redirect resolver: on phones getAuth() loads
  // Google's sign-in iframe (apis.google.com) on *every* start, even for members who are long signed in.
  // The resolver is passed explicitly where it's needed (data/session.tsx, sign-in screen only).
  auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence] });
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    ignoreUndefinedProperties: true,
  });

  if (useEmulators()) {
    const host = location.hostname;
    connectAuthEmulator(auth, `http://${host}:${emulatorPort(import.meta.env.VITE_EMULATOR_AUTH_PORT, 9099)}`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, emulatorPort(import.meta.env.VITE_EMULATOR_FIRESTORE_PORT, 8080));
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

/**
 * Resolves a Firebase Storage download URL using the same REST metadata endpoint + Firebase ID token
 * that firebase/storage's getDownloadURL uses, keeping the Storage SDK out of the startup bundle.
 */
export async function fetchStorageDownloadUrl(path: string): Promise<string> {
  await auth.authStateReady();
  const origin = useEmulators()
    ? `http://${location.hostname}:${emulatorPort(import.meta.env.VITE_EMULATOR_STORAGE_PORT, 9199)}`
    : 'https://firebasestorage.googleapis.com';
  const base = `${origin}/v0/b/${encodeURIComponent(storageBucket)}/o/${encodeURIComponent(path)}`;
  const idToken = await auth.currentUser?.getIdToken().catch(() => undefined);
  const headers: Record<string, string> = {};
  if (idToken) headers.Authorization = `Firebase ${idToken}`;

  const delays = [300, 900];
  let lastErr: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const res = await fetch(base, { headers });
      if (res.ok) {
        const meta = (await res.json()) as { downloadTokens?: string };
        const dlToken = meta.downloadTokens?.split(',')[0]?.trim();
        if (!dlToken) throw new Error('Storage object has no download token');
        return `${base}?alt=media&token=${encodeURIComponent(dlToken)}`;
      }
      // Retry only transient server/rate-limit errors; 401/403/404 are permanent.
      if (res.status !== 429 && res.status < 500) throw new Error(`Storage metadata HTTP ${res.status}`);
      lastErr = new Error(`Storage metadata HTTP ${res.status}`);
    } catch (e) {
      if (e instanceof Error && /^(Storage metadata HTTP 4(?!29)|Storage object has no download token)/.test(e.message)) throw e;
      lastErr = e;
    }
    if (attempt < delays.length) await new Promise((r) => setTimeout(r, delays[attempt]));
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

// The Storage SDK is loaded on first upload, not at startup (photo/audio uploads are user actions).
let storageMod: Promise<typeof import('firebase/storage') & { storage: FirebaseStorage }> | null = null;
function loadStorage() {
  storageMod ??= import('firebase/storage').then((m) => {
    const storage = m.getStorage(app);
    if (useEmulators()) m.connectStorageEmulator(storage, location.hostname, emulatorPort(import.meta.env.VITE_EMULATOR_STORAGE_PORT, 9199));
    return { ...m, storage };
  });
  return storageMod;
}

export async function uploadStorageBlob(path: string, blob: Blob, metadata?: { contentType?: string; cacheControl?: string }): Promise<void> {
  const { storage, ref, uploadBytes } = await loadStorage();
  await uploadBytes(ref(storage, path), blob, metadata);
}

export async function deleteStorageFile(path: string): Promise<void> {
  const { storage, ref, deleteObject } = await loadStorage();
  try {
    await deleteObject(ref(storage, path));
  } catch (e) {
    if ((e as { code?: string })?.code !== 'storage/object-not-found') throw e;
  }
}

/** Long-running AI callables (reprocessDraft, translateRecipe) run up to ~300 s server-side. */
export const AI_CALL_TIMEOUT = 300_000;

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
