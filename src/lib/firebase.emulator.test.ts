import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Records which emulator connections firebase.ts makes.
const calls: string[] = [];

vi.mock("firebase/app", () => ({ initializeApp: vi.fn(() => ({ name: "fake-app" })) }));
vi.mock("firebase/app-check", () => ({ initializeAppCheck: vi.fn(), ReCaptchaV3Provider: class {} }));
vi.mock("firebase/auth", () => ({
  getAuth: vi.fn(() => ({ currentUser: null })),
  connectAuthEmulator: vi.fn((_auth: unknown, url: string) => calls.push("auth " + url)),
  signInAnonymously: vi.fn(),
  onAuthStateChanged: vi.fn(),
}));
vi.mock("firebase/database", () => ({
  getDatabase: vi.fn(() => ({})),
  connectDatabaseEmulator: vi.fn((_db: unknown, host: string, port: number) => calls.push(`database ${host}:${port}`)),
}));

async function loadFirebaseModule() {
  vi.resetModules();
  return import("./firebase");
}

describe("firebase.ts local emulator mode", () => {
  beforeEach(() => {
    calls.length = 0;
    vi.stubEnv("VITE_FIREBASE_API_KEY", "demo-key");
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", "http://127.0.0.1:9000?ns=demo-smashmatch-default-rtdb");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("talks to the local Auth and Database emulators when the emulator flag is on", async () => {
    vi.stubEnv("VITE_FIREBASE_EMULATOR", "1");
    await loadFirebaseModule();
    expect(calls).toEqual(["auth http://127.0.0.1:9099", "database 127.0.0.1:9000"]);
  });

  it("uses the real Firebase when the flag is off", async () => {
    vi.stubEnv("VITE_FIREBASE_EMULATOR", "");
    await loadFirebaseModule();
    expect(calls).toEqual([]);
  });
});
