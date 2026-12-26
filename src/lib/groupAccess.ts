// The group's cohost: the one person besides the owner who can run the nights. The PIN belongs to the group (it is the
// same every night until the owner changes it); the first person to enter it takes the seat, tied to their anonymous
// user; the owner can empty the seat, which also makes a new PIN. The group also holds the one current session both
// phones follow. Every function takes the database it works on (the app's, or an emulator's in tests); the rules do the
// checking, these only avoid writes they would refuse.
import { type Database, get, onValue, ref, runTransaction, set, update } from "firebase/database";
import { claimPinAccess, type UmpireClaimResult } from "./firebaseSync";
import { generateSessionPin } from "./pin";

export type CohostClaim = UmpireClaimResult | "taken";

/** The group a live link was made by, or null for a link from before groups (those keep the session PIN). */
export async function readSessionGroup(db: Database, sessionId: string): Promise<string | null> {
  try {
    const snap = await get(ref(db, `sessions/${sessionId}/groupId`));
    return snap.exists() ? (snap.val() as string) : null;
  } catch {
    return null;
  }
}

/** Who holds the cohost seat, or null when it is empty. Anyone signed in may ask (that is how "already has a cohost" is told). */
export async function readCohost(db: Database, groupId: string): Promise<string | null> {
  try {
    const snap = await get(ref(db, `groups/${groupId}/cohostUid`));
    return snap.exists() ? (snap.val() as string) : null;
  } catch {
    return null;
  }
}

/** Takes the cohost seat with the group's PIN. "taken" when someone else already holds it (no try is counted); the group's
 * tries are limited the way a session's are, so guessing the PIN doesn't work. */
export async function claimCohostSeat(db: Database, groupId: string, uid: string, pin: string): Promise<CohostClaim> {
  const holder = await readCohost(db, groupId);
  if (holder === uid) return "ok";
  if (holder) return "taken";
  const result = await claimPinAccess(db, uid, { base: `groups/${groupId}/claim`, claimPath: `groups/${groupId}/cohostUid`, claimValue: uid, allowLegacy: false }, pin);
  // someone else may have taken the seat between the look and the claim: the rules refuse, and it reads as a wrong PIN
  if (result === "wrong-pin") {
    const now = await readCohost(db, groupId);
    if (now && now !== uid) return "taken";
  }
  return result;
}

/** The owner empties the seat and makes a new PIN, in one write: the old cohost's access ends at once (the rules read
 * the seat on every write), and the old PIN no longer opens anything. Returns the new PIN. */
export async function removeCohost(db: Database, groupId: string, now: () => string = generateSessionPin): Promise<string> {
  const pin = now();
  await update(ref(db, `groups/${groupId}`), { cohostUid: null, pin });
  return pin;
}

/** The owner makes a new PIN without touching the seat. */
export async function changeGroupPin(db: Database, groupId: string): Promise<string> {
  const pin = generateSessionPin();
  await set(ref(db, `groups/${groupId}/pin`), pin);
  return pin;
}

export interface GroupControl {
  /** The group's PIN; only the owner can read it (null for the cohost). */
  pin: string | null;
  cohostUid: string | null;
  currentSessionId: string | null;
}

/** Listens to the group's PIN (owner only), cohost seat and current session. Calls back once all that this user may read has answered. */
export function subscribeGroupControl(db: Database, groupId: string, canReadPin: boolean, onData: (c: GroupControl) => void, onError: (code: string) => void = () => {}): () => void {
  const state: { pin: string | null; cohostUid: string | null; currentSessionId: string | null } = { pin: null, cohostUid: null, currentSessionId: null };
  const need = canReadPin ? 3 : 2;
  const seen = new Set<string>();
  const deliver = (key: keyof GroupControl, value: unknown) => {
    state[key] = typeof value === "string" ? value : null;
    seen.add(key);
    if (seen.size >= need) onData({ ...state });
  };
  const fail = (err: Error) => onError(typeof (err as unknown as { code?: string }).code === "string" ? (err as unknown as { code: string }).code : "unknown");
  const stops = [
    onValue(ref(db, `groups/${groupId}/cohostUid`), (s) => deliver("cohostUid", s.val()), fail),
    onValue(ref(db, `groups/${groupId}/currentSessionId`), (s) => deliver("currentSessionId", s.val()), fail),
    ...(canReadPin ? [onValue(ref(db, `groups/${groupId}/pin`), (s) => deliver("pin", s.val()), fail)] : []),
  ];
  return () => stops.forEach((stop) => stop());
}

/** Makes `next` the group's current session, only if the current one is still `expected` (what this phone was on). One
 * transaction, so when both phones start a new session at the same moment exactly one wins; the other gets `won: false`
 * and the id that won, to follow. */
export async function claimCurrentSession(db: Database, groupId: string, expected: string | null, next: string): Promise<{ won: boolean; current: string | null }> {
  // The first run of a transaction sees only what this phone has cached, which may be nothing; answering "no change" then
  // would end it without ever asking the server. So when the cache disagrees with `expected`, answer "null": the server
  // refuses that guess and the transaction runs again on what it really holds.
  const result = await runTransaction(ref(db, `groups/${groupId}/currentSessionId`), (current: string | null) => (current === expected ? next : current === null ? null : undefined));
  const value = result.snapshot.val();
  const current = typeof value === "string" ? value : null;
  return { won: result.committed && current === next, current };
}
