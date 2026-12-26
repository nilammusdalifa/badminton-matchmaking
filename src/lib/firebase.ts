import { initializeApp, type FirebaseApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { connectAuthEmulator, getAuth, signInAnonymously, onAuthStateChanged, type Auth } from "firebase/auth";
import { connectDatabaseEmulator, getDatabase, type Database } from "firebase/database";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

/** Live sharing is an optional add-on, not a boot requirement — a device
 * with no `.env.local` (or a fresh checkout that hasn't set one up yet)
 * should still run the app fully as a local, single-device session instead
 * of crashing at import time. */
export const firebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.databaseURL);

/** Optional Fraud Defense (reCAPTCHA Enterprise) site key for Firebase App
 * Check: the provider the web app is registered with in the Firebase console
 * (App Check → Apps). A plain reCAPTCHA v3 provider here would be refused with
 * a 400 on every token. App Check makes the
 * database refuse requests that don't come from this app, which blunts the
 * "sign in as a fresh anonymous user for 5 more PIN tries" trick. With no key
 * set (local dev, tests, a fresh checkout) it is skipped entirely. */
const appCheckSiteKey: string | undefined = import.meta.env.VITE_APPCHECK_SITE_KEY || undefined;

function createApp(): FirebaseApp | null {
  if (!firebaseConfigured) return null;
  const created = initializeApp(firebaseConfig);
  // App Check has to be registered right after initializeApp and before any
  // other service is created, so the first Auth and Database request already
  // carries a token.
  if (appCheckSiteKey) {
    initializeAppCheck(created, {
      provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  }
  return created;
}

export const app: FirebaseApp | null = createApp();
export const auth: Auth | null = app ? getAuth(app) : null;
export const database: Database | null = app ? getDatabase(app) : null;

/** Local testing only (`npm run dev:emulator`, see `.env.emulator`): point Auth
 * and the Database at the Firebase emulators on this machine, so live sharing,
 * PINs and the lockout can be exercised without touching real data. Never in a
 * production build: `import.meta.env.DEV` is false there. */
if (import.meta.env.DEV && import.meta.env.VITE_FIREBASE_EMULATOR && auth && database) {
  // the usual ports, unless another emulator already holds them (VITE_EMULATOR_AUTH_PORT / VITE_EMULATOR_DB_PORT)
  const authPort = Number(import.meta.env.VITE_EMULATOR_AUTH_PORT) || 9099;
  const databasePort = Number(import.meta.env.VITE_EMULATOR_DB_PORT) || 9000;
  connectAuthEmulator(auth, `http://127.0.0.1:${authPort}`, { disableWarnings: true });
  connectDatabaseEmulator(database, "127.0.0.1", databasePort);
}

let anonymousAuthPromise: Promise<string> | null = null;

/**
 * Resolves once this device has a Firebase anonymous auth UID, signing in
 * silently if it doesn't have one yet. Safe to call multiple times. Rejects
 * immediately (no retry loop) when Firebase isn't configured at all.
 */
export function ensureAnonymousAuth(): Promise<string> {
  if (!auth) return Promise.reject(new Error("Firebase not configured"));
  if (auth.currentUser) return Promise.resolve(auth.currentUser.uid);
  if (!anonymousAuthPromise) {
    const a = auth;
    anonymousAuthPromise = new Promise((resolve, reject) => {
      const unsubscribe = onAuthStateChanged(
        a,
        (user) => {
          if (user) {
            unsubscribe();
            resolve(user.uid);
          }
        },
        (err) => {
          unsubscribe();
          reject(err);
        },
      );
      signInAnonymously(a).catch((err) => {
        unsubscribe();
        reject(err);
      });
    });
  }
  return anonymousAuthPromise;
}
