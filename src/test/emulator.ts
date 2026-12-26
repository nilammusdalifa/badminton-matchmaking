// Helpers for tests that run against the Firebase emulators: phones (a sign-in plus a database connection each), owners signed
// in with a fake Google account, and the ports (EMULATOR_DB_PORT / EMULATOR_AUTH_PORT, default 9000 / 9099).
import { initializeApp } from "firebase/app";
import { type AuthCredential, connectAuthEmulator, getAuth, GoogleAuthProvider, signInAnonymously } from "firebase/auth";
import { connectDatabaseEmulator, getDatabase } from "firebase/database";
import { isGoogleUser, signInToExisting, startGoogleSignIn } from "../lib/accountFirebase";

export const DB_PORT = Number(process.env.EMULATOR_DB_PORT ?? 9000);
export const AUTH_PORT = Number(process.env.EMULATOR_AUTH_PORT ?? 9099);
export const tag = Math.random().toString(36).slice(2, 8);

let counter = 0;
export function newPhone() {
  const app = initializeApp({ apiKey: "demo-key", projectId: "demo-smashmatch", databaseURL: `http://127.0.0.1:${DB_PORT}?ns=demo-smashmatch-default-rtdb` }, `emu-${tag}-${++counter}`);
  const auth = getAuth(app);
  const db = getDatabase(app);
  connectAuthEmulator(auth, `http://127.0.0.1:${AUTH_PORT}`, { disableWarnings: true });
  connectDatabaseEmulator(db, "127.0.0.1", DB_PORT);
  return { auth, db };
}
export type Phone = ReturnType<typeof newPhone>;
export const uidOf = (p: Phone) => p.auth.currentUser!.uid;

export const googleCredential = (sub: string): AuthCredential => GoogleAuthProvider.credential(JSON.stringify({ sub: `${sub}-${tag}`, email: `${sub}-${tag}@example.com`, email_verified: true }));

/** A phone signed in anonymously only: a player with a link, or a cohost before they take the seat. */
export async function anonymousPhone(): Promise<Phone> {
  const p = newPhone();
  await signInAnonymously(p.auth);
  return p;
}

/** A phone signed in with Google as `sub`: the first phone for that account links it, a later one signs in to it. */
export async function ownerPhone(sub: string): Promise<Phone> {
  const p = await anonymousPhone();
  const first = await startGoogleSignIn(p.auth, googleCredential(sub));
  if (first.status === "already-used") await signInToExisting(p.auth, googleCredential(sub));
  if (!isGoogleUser(p.auth.currentUser)) throw new Error("not signed in with Google");
  return p;
}
