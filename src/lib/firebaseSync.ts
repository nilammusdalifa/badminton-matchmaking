import { type Database, get, off, onValue, ref, remove, runTransaction, serverTimestamp, set, update } from "firebase/database";
import { auth, database, firebaseConfigured } from "./firebase";
import type { PersistedState } from "./persistence";
import { isLocked, isSessionLocked, MAX_PIN_TRIES, MAX_SESSION_TRIES, nextAttempt, nextSessionTries } from "./pin";
import type { PushResult } from "./umpireAccess";
import { mergeSessions, sameSync } from "./syncMerge";
import type { Match } from "../types";

/** What actually lives at `sessions/{id}/data` — the shared game data plus a
 * `rev` counter used purely to detect stale writes (see `baseRevRef` in
 * useLiveSync). `rev` can't live at its own sibling path instead: the
 * deployed security rules only grant `.read` on `data` itself, and changing
 * that means hand-editing rules in the Firebase Console, which isn't
 * something this app can do for you. */
export type FirebasePayload = PersistedState & { rev: number };

/** Firebase's error code for a failed write, upper case ("PERMISSION_DENIED"),
 * read from `err.code` or, failing that, the "CODE: message" text; "UNKNOWN"
 * when there is neither. */
export function pushErrorCode(err: unknown): string {
  if (err && typeof err === "object") {
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string" && code) return code.toUpperCase();
    const message = (err as { message?: unknown }).message;
    if (typeof message === "string" && /^PERMISSION_DENIED\b/i.test(message)) return "PERMISSION_DENIED";
  }
  return "UNKNOWN";
}

/**
 * Mirrors this device's session to Firebase so anyone subscribed to
 * `sessions/{id}/data` sees it live. Fire-and-forget: localStorage remains
 * the source of truth for the organizer's own device even if this fails
 * (e.g. offline, or Firebase never configured at all). `onResult`, if given,
 * hears whether the write landed or was refused (a remote umpire uses it to
 * notice its access stopped working); without it nothing changes.
 *
 * `pin`/`ownerUid` live at their own sibling paths (see
 * `pushSessionOwnership`), not inside this blob — the security rules read
 * them from there, and duplicating the PIN inside the world-readable `data`
 * node would leak it to every viewer.
 */
export function pushSessionToFirebase(sessionId: string, data: PersistedState, rev: number, onResult?: (result: PushResult) => void): void {
  if (!firebaseConfigured || !database || !auth?.currentUser) return;
  const fail = (err: unknown) => {
    console.error("Failed to sync session to Firebase:", err);
    onResult?.({ ok: false, code: pushErrorCode(err) });
  };
  try {
    const payload: FirebasePayload = { ...data, rev };
    // JSON round-trip drops `undefined`-valued properties, which Firebase's
    // synchronous `set()` validation rejects outright (throws, not rejects).
    const clean = JSON.parse(JSON.stringify(payload));
    set(ref(database, `sessions/${sessionId}/data`), clean).then(() => onResult?.({ ok: true }), fail);
  } catch (err) {
    fail(err);
  }
}

export type MergedPushResult = { ok: true; committed: FirebasePayload; dropped: Match[] } | { ok: false; code: string };

/**
 * Saves this device's copy of the session as one atomic step (a Firebase
 * transaction). If the server still holds the copy this device last synced
 * (`baseRev`), its copy is written as the next rev. If another device saved
 * meanwhile, this device's changes are merged onto the server's newer copy
 * (see `mergeSessions`) rather than replacing it, so neither side's edits are
 * lost. Resolves with what the server now holds, which may include the other
 * device's changes; never rejects.
 */
export async function pushSessionMerged(sessionId: string, base: PersistedState | null, baseRev: number, mine: PersistedState): Promise<MergedPushResult> {
  if (!firebaseConfigured || !database || !auth?.currentUser) return { ok: false, code: "UNAVAILABLE" };
  return pushSessionMergedTo(database, sessionId, base, baseRev, mine);
}

/** `pushSessionMerged` on a given database: the same transaction, so a test can run two devices against the
 * Firebase emulator, each with its own connection. */
export async function pushSessionMergedTo(db: Database, sessionId: string, base: PersistedState | null, baseRev: number, mine: PersistedState): Promise<MergedPushResult> {
  let dropped: Match[] = [];
  try {
    const result = await runTransaction(
      ref(db, `sessions/${sessionId}/data`),
      (current: FirebasePayload | null) => {
        dropped = [];
        if (!current) return clean({ ...mine, rev: baseRev + 1 });
        const { rev, ...theirs } = current;
        if (sameSync(theirs, mine)) return undefined; // already there: nothing to write
        if (rev === baseRev) return clean({ ...mine, rev: rev + 1 });
        const merge = mergeSessions(base, mine, theirs);
        dropped = merge.dropped;
        return clean({ ...merge.merged, rev: rev + 1 });
      },
      // Only ever show what the server accepted: a tentative local copy would
      // reach this device's own listener and look like another device's save.
      { applyLocally: false },
    );
    return { ok: true, committed: result.snapshot.val() as FirebasePayload, dropped };
  } catch (err) {
    console.error("Failed to sync session to Firebase:", err);
    return { ok: false, code: pushErrorCode(err) };
  }
}

/** Asks the server itself (not this phone's cache) whether a session is marked ended: true, false, or null when it can't
 * be read (offline, no such session). Used to be sure a night's final copy has really arrived before it stops waiting. */
export async function confirmSessionEndedOn(db: Database, sessionId: string): Promise<boolean | null> {
  try {
    const snap = await get(ref(db, `sessions/${sessionId}/data/sessionEnded`));
    return snap.exists() ? snap.val() === true : false;
  } catch {
    return null;
  }
}

export function confirmSessionEnded(sessionId: string): Promise<boolean | null> {
  if (!firebaseConfigured || !database) return Promise.resolve(null);
  return confirmSessionEndedOn(database, sessionId);
}

/** Firebase rejects `undefined` values outright; a JSON round-trip drops them. */
function clean<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Writes this session's `pin` and `ownerUid` to their own Firebase paths.
 * `ownerUid` is write-once, so calling this again for an already-stamped
 * session is a harmless no-op rejection for it. `pin` can be rewritten by
 * the owner (a 4-digit PIN from before is replaced by a 6-digit one when the
 * next session starts). On a session that has no owner yet, anyone signed in
 * can write the first PIN; once `ownerUid` exists, only the owner can.
 *
 * Order matters: `pin` goes first, while `ownerUid` is still absent, so a
 * brand-new session can stamp both. Swapping them would leave it with no PIN.
 */
export function pushSessionOwnership(sessionId: string, pin: string, ownerUid: string, groupId?: string | null): void {
  if (!firebaseConfigured || !database) return;
  const db = database;
  // A night made by a group has no PIN of its own: the cohost PIN belongs to the group and opens one seat (see groupAccess.ts).
  if (!groupId) set(ref(db, `sessions/${sessionId}/pin`), pin).catch(() => {});
  const owner = set(ref(db, `sessions/${sessionId}/ownerUid`), ownerUid).catch(() => {});
  // A link made by an owner's account is marked with the account's group, once, after the owner is on it (the rule
  // checks that the one marking it is the link's owner). Nobody can read the mark; it is for the rules.
  if (groupId) void owner.then(() => set(ref(db, `sessions/${sessionId}/groupId`), groupId).catch(() => {}));
}

/**
 * Subscribes to a session's live data in Firebase — used by the read-only
 * Player view, by an Umpire device once it's claimed access, and by the
 * organizer's own device (so an Umpire's edits from elsewhere don't get
 * silently overwritten the next time the organizer's device saves its own
 * change — see the subscriptions in useLiveSync). Returns an
 * unsubscribe function.
 */
export function subscribeToRemoteSession(sessionId: string, callback: (payload: FirebasePayload | null) => void): () => void {
  if (!firebaseConfigured || !database) {
    callback(null);
    return () => {};
  }
  const sessionRef = ref(database, `sessions/${sessionId}/data`);
  const handleValue = (snapshot: { exists: () => boolean; val: () => unknown }) => {
    callback(snapshot.exists() ? (snapshot.val() as FirebasePayload) : null);
  };
  onValue(sessionRef, handleValue);
  return () => off(sessionRef, "value", handleValue);
}

/**
 * Reports every change of this phone's connection to the database (Firebase's `.info/connected`): true once it is
 * connected, false when it drops, and false at the start until it has connected. With no Firebase it reports nothing
 * and the phone is treated as connected. Returns an unsubscribe function.
 */
export function subscribeToConnection(onChange: (connected: boolean) => void): () => void {
  if (!firebaseConfigured || !database) return () => {};
  const connectedRef = ref(database, ".info/connected");
  const handle = (snapshot: { val: () => unknown }) => onChange(snapshot.val() === true);
  onValue(connectedRef, handle);
  return () => off(connectedRef, "value", handle);
}

/**
 * One-shot read of a session's name and schedule, so the join screen can say
 * which session the link opens before anyone picks a role. Both live inside
 * the world-readable `data` node. Never throws: with no Firebase, no such
 * session, no name, or a failed read (offline), it resolves `null` and the
 * join screen keeps its generic title.
 */
export async function fetchSessionLabel(sessionId: string): Promise<{ name: string; schedule: string } | null> {
  if (!firebaseConfigured || !database) return null;
  try {
    const [nameSnap, scheduleSnap] = await Promise.all([get(ref(database, `sessions/${sessionId}/data/sessionName`)), get(ref(database, `sessions/${sessionId}/data/sessionSchedule`))]);
    const name = nameSnap.val();
    if (typeof name !== "string" || !name.trim()) return null;
    const schedule = scheduleSnap.val();
    return { name, schedule: typeof schedule === "string" ? schedule : "" };
  } catch {
    return null;
  }
}

/**
 * Outcome of an Umpire access claim.
 * - `ok`          — the PIN matched and this device now holds an editor claim.
 * - `wrong-pin`   — the database rejected the claim, i.e. the PIN was wrong.
 * - `locked`      — this device used up its tries; it has to wait out the lock.
 * - `unavailable` — live sync isn't usable right now (not configured, no
 *                   anonymous auth uid yet, or the try couldn't be counted) —
 *                   not the user's fault, must not read as a bad PIN.
 */
export type UmpireClaimResult = "ok" | "wrong-pin" | "locked" | "unavailable";

/** The stored try at `attempts/{uid}`, or null when there is none or it has an unexpected shape. */
function readAttempt(value: unknown): { count: number; at: number } | null {
  if (!value || typeof value !== "object") return null;
  const { count, at } = value as { count?: unknown; at?: unknown };
  return typeof count === "number" && typeof at === "number" ? { count, at } : null;
}

/** How far this device's clock is behind the server's, in ms (add it to
 * `Date.now()` for the server's time). 0 when it can't be read in time. */
function serverTimeOffset(db: Database): Promise<number> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(0), 2000);
    const done = (offset: number) => {
      clearTimeout(timer);
      resolve(offset);
    };
    try {
      onValue(
        ref(db, ".info/serverTimeOffset"),
        (snap) => {
          const v = snap.val();
          done(typeof v === "number" ? v : 0);
        },
        () => done(0),
        { onlyOnce: true },
      );
    } catch {
      done(0);
    }
  });
}

/** How long the PIN check waits for a database connection before saying
 * live sync isn't available, without counting a try. */
export const CLAIM_CONNECT_WAIT_MS = 3000;
/** How long one read or write of the PIN check may take. Offline, Firebase
 * queues writes and leaves reads waiting instead of failing, so without a
 * limit the umpire would sit on "Checking…" until the connection returns. */
export const CLAIM_STEP_TIMEOUT_MS = 8000;

class ClaimTimeout extends Error {}

/** `promise`, or a `ClaimTimeout` rejection once `ms` have passed. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ClaimTimeout()), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** True once `.info/connected` reports a live connection, false if it doesn't
 * within `ms`. A page that just loaded briefly reports false before it connects. */
function waitForConnection(db: Database, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    let unsubscribe: (() => void) | undefined;
    let settled = false;
    const finish = (connected: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsubscribe?.();
      resolve(connected);
    };
    const timer = setTimeout(() => finish(false), ms);
    try {
      unsubscribe = onValue(
        ref(db, ".info/connected"),
        (snap) => {
          if (snap.val() === true) finish(true);
        },
        () => finish(false),
      );
      if (settled) unsubscribe();
    } catch {
      finish(false);
    }
  });
}

/**
 * Attempts to claim Umpire (edit) access for this device by submitting a
 * PIN. Every guess is first counted at `attempts/{uid}`; the claim at
 * `editorClaims/{uid}` only succeeds if it matches both the session's PIN and
 * the guess just counted, and the count is within `MAX_PIN_TRIES` — all
 * enforced by the Realtime Database security rules, not by this function.
 * This function only avoids writes the rules would refuse, and never writes
 * a try while locked, so pressing again can't extend the lock.
 */
export async function claimUmpireAccess(sessionId: string, enteredPin: string): Promise<UmpireClaimResult> {
  if (!firebaseConfigured || !database) return "unavailable";
  const uid = auth?.currentUser?.uid;
  if (!uid) return "unavailable";
  return claimPinAccess(database, uid, { base: `sessions/${sessionId}`, claimPath: `sessions/${sessionId}/editorClaims/${uid}`, claimValue: enteredPin, allowLegacy: true }, enteredPin);
}

/** Where a PIN claim counts its tries and what it writes when the PIN is right. A session counts tries at
 * `sessions/{id}/attempts` and `tries` and writes `editorClaims/{uid}`; a group counts at `groups/{id}/claim/...` and takes
 * the cohost seat (`cohostUid`). Either way the database rules do the checking; this only avoids writes they'd refuse. */
export interface PinClaimTarget {
  /** The node that holds `attempts/{uid}` and `tries` (for a group, its `claim` node). */
  base: string;
  /** What to write once the try is counted, and its value. */
  claimPath: string;
  claimValue: string;
  /** Old rules had no session-wide `tries`: a session may fall back to counting on this device only. */
  allowLegacy: boolean;
}

/** The PIN check shared by the session umpire claim and the group's cohost seat, on a given database and user. */
export async function claimPinAccess(db: Database, uid: string, target: PinClaimTarget, enteredPin: string): Promise<UmpireClaimResult> {
  // Offline, a try written now would be queued and counted later, after this
  // check had already told the umpire to try again: don't write one at all.
  if (!(await waitForConnection(db, CLAIM_CONNECT_WAIT_MS))) return "unavailable";
  const attemptRef = ref(db, `${target.base}/attempts/${uid}`);

  let prev: { count: number; at: number } | null;
  try {
    prev = readAttempt((await withTimeout(get(attemptRef), CLAIM_STEP_TIMEOUT_MS)).val());
  } catch {
    return "unavailable";
  }

  // The rules time the lock by the server's clock, so this does too.
  const nowMs = Date.now() + (await serverTimeOffset(db));
  if (isLocked(prev, nowMs)) return "locked";

  // The session's own count (every device together). Rules from before it
  // existed refuse to read it: then a try is counted the old way, on this
  // device only, so umpires can still get in until the new rules are deployed.
  const triesRef = ref(db, `${target.base}/tries`);
  const readTries = async () => readAttempt((await withTimeout(get(triesRef), CLAIM_STEP_TIMEOUT_MS)).val());
  let legacy = false;
  let tries: { count: number; at: number } | null = null;
  try {
    tries = await readTries();
  } catch (e) {
    if (e instanceof ClaimTimeout || !target.allowLegacy) return "unavailable";
    legacy = true;
  }
  if (!legacy && isSessionLocked(tries, nowMs)) return "locked";

  // If the estimate of the server's clock is still off near the end of a lock
  // period, the first write is rejected; the other counts are then the ones
  // the server expects. Counts over a limit are never written: if only those
  // are left, the device or the session is still locked.
  const first = nextAttempt(prev, nowMs);
  const other = first === 1 ? (prev ? prev.count + 1 : 1) : 1;
  const ownCounts = [...new Set([first, other])].filter((c) => c <= MAX_PIN_TRIES);
  let overLimit = other > MAX_PIN_TRIES;
  const attemptValue = (count: number) => ({ count, at: serverTimestamp(), guess: enteredPin });
  // This device's try and the session's count in one write: the rules refuse a
  // try that doesn't move the session's count on.
  const baseRef = ref(db, target.base);
  const write = (count: number, sessionCount: number) =>
    legacy
      ? set(attemptRef, attemptValue(count))
      : update(baseRef, { [`attempts/${uid}`]: attemptValue(count), tries: { count: sessionCount, at: serverTimestamp() } });

  const sent = new Set<string>();
  let counted = false;
  // Two rounds: a write refused because another device tried on the session at
  // the same moment goes again with the count read afresh.
  for (let round = 0; round < 2 && !counted; round++) {
    const sessionCounts = legacy ? [0] : nextSessionTries(tries, nowMs).filter((c) => c <= MAX_SESSION_TRIES);
    if (!legacy && sessionCounts.length < nextSessionTries(tries, nowMs).length) overLimit = true;
    for (const own of ownCounts) {
      for (const sessionCount of sessionCounts) {
        const key = own + "/" + sessionCount;
        if (counted || sent.has(key)) continue;
        sent.add(key);
        try {
          await withTimeout(write(own, sessionCount), CLAIM_STEP_TIMEOUT_MS);
          counted = true;
        } catch (e) {
          if (e instanceof ClaimTimeout) return "unavailable";
        }
      }
    }
    if (counted || legacy) break;
    let fresh: typeof tries;
    try {
      fresh = await readTries();
    } catch {
      return "unavailable";
    }
    if (fresh?.count === tries?.count && fresh?.at === tries?.at) break;
    tries = fresh;
    if (isSessionLocked(tries, nowMs)) return "locked";
  }
  if (!counted) return overLimit ? "locked" : "unavailable";

  try {
    await withTimeout(set(ref(db, target.claimPath), target.claimValue), CLAIM_STEP_TIMEOUT_MS);
  } catch (e) {
    // Lost the connection mid-check: not the user's fault, so not a wrong PIN.
    return e instanceof ClaimTimeout ? "unavailable" : "wrong-pin";
  }
  // The right PIN: clear this device's tries, which the rules allow only while
  // it holds a claim for the current PIN. Otherwise an umpire who got in on a
  // late try would be locked out for 10 minutes if the PIN then changed. Best
  // effort: the umpire is in either way.
  try {
    await withTimeout(remove(attemptRef), CLAIM_STEP_TIMEOUT_MS);
  } catch {
    // older rules, or offline: the tries simply expire after the lock period
  }
  return "ok";
}

