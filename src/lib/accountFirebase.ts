// The owner's account on Firebase: signing in with Google (linked to the anonymous sign-in the phone already has, so
// the live links it started stay its own), the private group that holds its regulars and past sessions, and the calls
// that read and write it. Every function takes the auth or database it works on, so the same code runs in the app and
// on the Firebase emulator in tests.
import { type Auth, type AuthCredential, getRedirectResult, GoogleAuthProvider, linkWithCredential, linkWithRedirect, signInAnonymously, signInWithCredential, signInWithRedirect, signOut, type User } from "firebase/auth";
import { type Database, get, off, onValue, ref, runTransaction, set, update } from "firebase/database";
import { newId, type PastSession, type Regular } from "./library";
import { safeKey, serializeForRemote } from "./accountSync";
import { generateSessionPin } from "./pin";

export type GoogleSignIn =
  /** The page is on its way to Google; the answer is read when it comes back (`finishGoogleRedirect`). */
  | { status: "redirecting" }
  | { status: "linked" }
  /** This Google account already has an account here (the owner's other phone, or their dashboard): the credential to sign in to it instead. */
  | { status: "already-used"; credential: AuthCredential | null }
  | { status: "cancelled" }
  | { status: "failed"; code: string };

const errorCode = (err: unknown): string => (err && typeof err === "object" && typeof (err as { code?: unknown }).code === "string" ? (err as { code: string }).code : "unknown");

/** True for a user who has signed in with Google (a plain anonymous one hasn't). */
export function isGoogleUser(user: User | null): boolean {
  return !!user && (user.providerData?.some((p) => p.providerId === "google.com") ?? false);
}

/** What a failed Google sign-in means, from Firebase's error code. */
function fromError(err: unknown, credential: AuthCredential | undefined): GoogleSignIn {
  const code = errorCode(err);
  if (code === "auth/credential-already-in-use" || code === "auth/email-already-in-use") {
    return { status: "already-used", credential: credential ?? GoogleAuthProvider.credentialFromError(err as never) };
  }
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request" || code === "auth/user-cancelled") return { status: "cancelled" };
  return { status: "failed", code };
}

/** Links Google to the phone's anonymous sign-in, so the account is the same one that started its live links.
 *
 * In the app the page goes to Google and back (redirect, not a pop-up: on phones a pop-up loses its sign-in state, the
 * way the dashboard that shares this Firebase project found out), and the answer is read on return by
 * `finishGoogleRedirect`. `credential` is for tests, where there is no Google: it links at once. */
export async function startGoogleSignIn(auth: Auth, credential?: AuthCredential): Promise<GoogleSignIn> {
  const user = auth.currentUser;
  try {
    if (credential) {
      if (user && user.isAnonymous) await linkWithCredential(user, credential);
      else await signInWithCredential(auth, credential);
      // the Google sign-in is on the token only after it is refreshed, and the database rules read it from there
      await auth.currentUser?.getIdToken(true);
      return { status: "linked" };
    }
    if (user && user.isAnonymous) await linkWithRedirect(user, new GoogleAuthProvider());
    else await signInWithRedirect(auth, new GoogleAuthProvider());
    return { status: "redirecting" };
  } catch (err) {
    return fromError(err, credential);
  }
}

const redirectResults = new WeakMap<object, Promise<GoogleSignIn | null>>();

/** On the way back from Google: what happened, or null when this page load isn't a return from Google. Read once per
 * page (a second ask gets the same answer). Never throws. */
export function finishGoogleRedirect(auth: Auth): Promise<GoogleSignIn | null> {
  const known = redirectResults.get(auth);
  if (known) return known;
  const result = (async (): Promise<GoogleSignIn | null> => {
    try {
      const back = await getRedirectResult(auth);
      if (!back) return null;
      await back.user.getIdToken(true);
      return { status: "linked" };
    } catch (err) {
      return fromError(err, undefined);
    }
  })();
  redirectResults.set(auth, result);
  return result;
}

/** Signs in to the Google account that already exists (after the person agreed), instead of linking it. */
export async function signInToExisting(auth: Auth, credential: AuthCredential): Promise<boolean> {
  try {
    await signInWithCredential(auth, credential);
    await auth.currentUser?.getIdToken(true);
    return true;
  } catch {
    return false;
  }
}

/** Signs the phone out of the account. It is signed in again as a fresh anonymous user right away, so the app keeps working;
 * live links started under the account are no longer this phone's to write. */
export async function signOutAccount(auth: Auth): Promise<boolean> {
  try {
    await signOut(auth);
    await signInAnonymously(auth);
    return true;
  } catch {
    return false;
  }
}

/** The group id for this owner, made if there isn't one yet. Two phones signing in at the same moment end with the same id. */
export async function ensureGroup(db: Database, uid: string, now: number = Date.now()): Promise<string> {
  const candidate = newId("g", now).toLowerCase();
  // abort (return nothing) when there is already a pointer: the rules let it be written only once
  const pointer = await runTransaction(ref(db, `userGroups/${uid}`), (current: string | null) => (current === null ? candidate : undefined));
  const optimistic = pointer.snapshot.val() as string;
  // What the transaction answers can be this phone's own pending guess when two calls overlap; the server has the last word.
  const groupId = ((await get(ref(db, `userGroups/${uid}`))).val() as string | null) ?? optimistic;
  // the owner field can only be written once, so this is harmless when the group already exists
  await set(ref(db, `groups/${groupId}/ownerUid`), uid).catch(() => undefined);
  // the group's cohost PIN, made once and kept until the owner changes it
  const hasPin = await get(ref(db, `groups/${groupId}/pin`)).then((s) => s.exists(), () => true);
  if (!hasPin) await set(ref(db, `groups/${groupId}/pin`), generateSessionPin()).catch(() => undefined);
  return groupId;
}

/** The group this owner already has, or null. */
export async function findGroup(db: Database, uid: string): Promise<string | null> {
  const snap = await get(ref(db, `userGroups/${uid}`));
  return snap.exists() ? (snap.val() as string) : null;
}

export interface AccountSnapshot {
  regulars: unknown;
  sessions: unknown;
}

/** Everything under the group, once. */
export async function readAccount(db: Database, groupId: string): Promise<AccountSnapshot & { exists: boolean }> {
  // each part says who may read it, and a group that is gone can be asked about only through its owner field
  const owner = await get(ref(db, `groups/${groupId}/ownerUid`));
  if (!owner.exists()) return { exists: false, regulars: null, sessions: null };
  const [regulars, sessions] = await Promise.all([get(ref(db, `groups/${groupId}/regulars`)), get(ref(db, `groups/${groupId}/sessions`))]);
  return { exists: true, regulars: regulars.val(), sessions: sessions.val() };
}

/** Listens to the group's regulars and past sessions, and to the group going away (deleted from another phone). Returns the stop function. */
export function subscribeAccount(db: Database, groupId: string, onData: (data: AccountSnapshot) => void, onGone: () => void, onError: (code: string) => void = () => {}): () => void {
  const latest: { regulars?: unknown; sessions?: unknown } = {};
  let have = 0;
  const seen = { regulars: false, sessions: false };
  const deliver = (key: "regulars" | "sessions", value: unknown) => {
    latest[key] = value;
    if (!seen[key]) {
      seen[key] = true;
      have += 1;
    }
    if (have === 2) onData({ regulars: latest.regulars, sessions: latest.sessions });
  };
  const regularsRef = ref(db, `groups/${groupId}/regulars`);
  const sessionsRef = ref(db, `groups/${groupId}/sessions`);
  const ownerRef = ref(db, `groups/${groupId}/ownerUid`);
  const fail = (err: Error) => onError(errorCode(err));
  const onRegulars = onValue(regularsRef, (s) => deliver("regulars", s.val()), fail);
  const onSessions = onValue(sessionsRef, (s) => deliver("sessions", s.val()), fail);
  const onOwner = onValue(ownerRef, (s) => (s.exists() ? undefined : onGone()), fail);
  return () => {
    off(regularsRef, "value", onRegulars);
    off(sessionsRef, "value", onSessions);
    off(ownerRef, "value", onOwner);
  };
}

/** Items per write: a past session can be large, so a night never travels with many others. */
const WRITE_BATCH = 12;

/** Sends items to the account, and takes ids out of it. One write per batch; resolves once the server has them. */
export async function writeAccountItems(
  db: Database,
  groupId: string,
  upload: { regulars: Regular[]; sessions: PastSession[] },
  remove: { regulars: string[]; sessions: string[] } = { regulars: [], sessions: [] },
): Promise<void> {
  const writes: Record<string, unknown>[] = [];
  let batch: Record<string, unknown> = {};
  let n = 0;
  const flush = () => {
    if (n > 0) writes.push(batch);
    batch = {};
    n = 0;
  };
  const add = (path: string, value: unknown) => {
    batch[path] = value;
    n += 1;
    if (n >= WRITE_BATCH) flush();
  };
  for (const r of upload.regulars) add(`regulars/${safeKey(r.id)}`, serializeForRemote(r));
  for (const s of upload.sessions) add(`sessions/${safeKey(s.id)}`, serializeForRemote(s));
  for (const id of remove.regulars) add(`regulars/${safeKey(id)}`, null);
  for (const id of remove.sessions) add(`sessions/${safeKey(id)}`, null);
  flush();
  for (const w of writes) await update(ref(db, `groups/${groupId}`), w);
}

/** Deletes everything the account holds: the group and the pointer to it. */
export async function deleteAccount(db: Database, uid: string, groupId: string): Promise<void> {
  await update(ref(db), { [`groups/${groupId}`]: null, [`userGroups/${uid}`]: null });
}

/** Marks a live link as made by this group (written once, by the link's owner). */
export async function stampSessionGroup(db: Database, sessionId: string, groupId: string): Promise<void> {
  await set(ref(db, `sessions/${sessionId}/groupId`), groupId).catch(() => undefined);
}
