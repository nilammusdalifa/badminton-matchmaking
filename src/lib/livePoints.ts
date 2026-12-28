// Live points: the running score of a match that is still being played, on its own small path
// (`sessions/{id}/live/{matchId}`), apart from the session copy at `sessions/{id}/data`.
//
// Why apart: the session copy is saved as one document whose `rev` must go up with every save, so two phones writing it
// at once collide and the loser silently falls behind (see `syncFingerprint`). Points change many times a rally, so they
// are kept out of that copy, and travel here instead: one tiny entry per match, only the phone that is scoring writes it,
// and any other phone just reads it. When the match is saved or cancelled the entry is removed.
import { off, onValue, ref, remove, serverTimestamp, set } from "firebase/database";
import { auth, database, firebaseConfigured } from "./firebase";
import type { Match } from "../types";

/** The most often a phone sends points: a burst of taps goes out as one write, and the last tap always goes out. */
export const LIVE_SEND_EVERY_MS = 2000;

export interface Points {
  s1: number;
  s2: number;
}

/** What is stored for one match. `by` is the phone that wrote it, so that phone can tell its own entry coming back. */
export interface LiveEntry extends Points {
  by: string;
  at: number;
}

/** Reads what the database holds under `live`: only whole numbers from 0 to 99 and a named writer count; anything else is ignored. */
export function parseLivePoints(value: unknown): Record<string, LiveEntry> {
  const out: Record<string, LiveEntry> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  const whole = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 99;
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as Record<string, unknown>;
    if (whole(e.s1) && whole(e.s2) && typeof e.by === "string" && e.by !== "" && typeof e.at === "number") out[id] = { s1: e.s1, s2: e.s2, by: e.by, at: e.at };
  }
  return out;
}

/** What this phone has to do about the points of the matches it knows, looking at them again after a change.
 * - `seen`: the points as of the last look (empty the first time). A match first seen is only noted down: points that
 *   were already there were not scored just now.
 * - `fromOthers`: points another phone's entry just put on this one. They changed the match, but not by scoring here.
 * Returns the points to send, the entries to remove (matches no longer being played), and the new `seen`. */
export function pointsChanges(
  matches: Match[],
  seen: Record<string, Points>,
  fromOthers: Record<string, Points> = {},
): { send: { id: string; s1: number; s2: number }[]; drop: string[]; seen: Record<string, Points> } {
  const send: { id: string; s1: number; s2: number }[] = [];
  const next: Record<string, Points> = {};
  for (const m of matches) {
    if (m.status !== "in_progress") continue;
    const before = seen[m.id];
    next[m.id] = { s1: m.s1, s2: m.s2 };
    if (!before || (before.s1 === m.s1 && before.s2 === m.s2)) continue;
    const theirs = fromOthers[m.id];
    if (theirs && theirs.s1 === m.s1 && theirs.s2 === m.s2) continue;
    send.push({ id: m.id, s1: m.s1, s2: m.s2 });
  }
  const drop = Object.keys(seen).filter((id) => !(id in next));
  return { send, drop, seen: next };
}

/** A copy of the night that came from the database, with the points of every match this phone is playing kept as they
 * are here. The copy's points for a running match are only whatever was there when it was last saved; the live ones
 * come through `live` and this phone's own scoring, and a copy must never take them back. */
export function withHeldPoints(incoming: Match[], local: Match[]): Match[] {
  const mine = new Map(local.filter((m) => m.status === "in_progress").map((m) => [m.id, m] as const));
  return incoming.map((m) => {
    const held = m.status === "in_progress" ? mine.get(m.id) : undefined;
    if (!held) return m;
    const { serve: _theirServe, ...rest } = m;
    void _theirServe;
    return { ...rest, s1: held.s1, s2: held.s2, ...(held.serve ? { serve: held.serve } : {}) };
  });
}

/** Sends one match's points. Resolves false when they were refused or could not be sent (offline, the rules not yet
 * updated): the caller keeps going, a viewer then shows "In play" instead of points. */
export async function pushLivePoints(sessionId: string, matchId: string, points: Points, by: string): Promise<boolean> {
  if (!firebaseConfigured || !database || !auth?.currentUser) return false;
  try {
    await set(ref(database, `sessions/${sessionId}/live/${matchId}`), { s1: points.s1, s2: points.s2, by, at: serverTimestamp() });
    return true;
  } catch {
    return false;
  }
}

/** Removes one match's entry (the match was saved, cancelled or deleted). Never throws. */
export async function removeLivePoints(sessionId: string, matchId: string): Promise<void> {
  if (!firebaseConfigured || !database || !auth?.currentUser) return;
  try {
    await remove(ref(database, `sessions/${sessionId}/live/${matchId}`));
  } catch {
    // nothing to do: a stale entry for a finished match is never read
  }
}

/** Calls `onEntries` with every entry under `live` now and after each change. Public data, so it needs no sign-in.
 * With no Firebase it never calls back. Returns an unsubscribe function. */
export function subscribeToLivePoints(sessionId: string, onEntries: (entries: Record<string, LiveEntry>) => void): () => void {
  if (!firebaseConfigured || !database) return () => {};
  try {
    const liveRef = ref(database, `sessions/${sessionId}/live`);
    const handle = (snapshot: { val: () => unknown }) => onEntries(parseLivePoints(snapshot.val()));
    onValue(liveRef, handle, () => {});
    return () => {
      try {
        off(liveRef, "value", handle);
      } catch {
        // already gone
      }
    };
  } catch {
    // live points are an extra: a connection that cannot be set up leaves viewers on "In play"
    return () => {};
  }
}
