import type { Court, Match, Player, QueueItem, ResultMode, SessionHistoryEntry } from "../types";

const STORAGE_KEY = "smashmatch.v1";

export interface PersistedState {
  players: Player[];
  matches: Match[];
  courts: Court[];
  completedCount: number;
  totalEstimate: number;
  sessionName: string;
  sessionSchedule: string;
  sessionEnded: boolean;
  sessionResultMode: ResultMode;
  requestedPairs: [string, string][];
  history: SessionHistoryEntry[];
  photoReminderShown: boolean;
  /** The locked part of the plan (Up next, Then): one match per open court. */
  queue: QueueItem[];
  /** "Lock planned matches". Off: the plan is only a preview that keeps updating. */
  planAhead: boolean;
  /** The "Hard games" switch. Missing (saved before it existed) means on. */
  hardGames?: boolean;
  /** How often a hard game is due: 1 (every round), 2 or 3. Missing (saved before it existed) means 2. */
  hardEvery?: number;
  /** "Pair by form": a streak or a struggle moves a player's team-balance points half a tier. Missing (saved before it existed) means on. */
  pairByForm?: boolean;
}

/** Identity for this device's own session — stable across refreshes so the
 * Firebase mirror path and the share link/PIN don't change every reload.
 * Deliberately a separate localStorage key from `PersistedState`, not part
 * of it: it must never be overwritten by data received from a *remote*
 * session (see the Firebase sync effects in useSessionStore), and it's
 * never pushed to Firebase either — a remote viewer has no business knowing
 * a session's local identity fields, only its shared game data. */
export interface LocalSessionIdentity {
  sessionId: string;
  sessionPin: string;
}

const IDENTITY_KEY = "smashmatch.identity.v1";

export function loadIdentity(): LocalSessionIdentity | null {
  try {
    const raw = localStorage.getItem(IDENTITY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.sessionId !== "string" || typeof parsed.sessionPin !== "string") return null;
    return parsed as LocalSessionIdentity;
  } catch {
    return null;
  }
}

export function saveIdentity(identity: LocalSessionIdentity): void {
  try {
    localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
  } catch {
    // Storage full or unavailable — live sharing just won't persist across
    // a refresh on this device; the rest of the app still works.
  }
}

/** "This device is an umpire for session X", so a reload (or a phone evicting
 * the tab) doesn't send a working umpire back through the PIN gate, where
 * every claim costs one of their tries. Only a hint for the UI: the database
 * rules decide who can actually edit, so a stale flag grants nothing. */
const UMPIRE_KEY_PREFIX = "smashmatch.umpire.v1.";

export function loadUmpireSession(sessionId: string): boolean {
  try {
    return localStorage.getItem(UMPIRE_KEY_PREFIX + sessionId) === "1";
  } catch {
    return false;
  }
}

export function saveUmpireSession(sessionId: string): void {
  try {
    localStorage.setItem(UMPIRE_KEY_PREFIX + sessionId, "1");
  } catch {
    // Storage full or unavailable: the next reload asks for the PIN again.
  }
}

/** Forgets the umpire claim for one session, e.g. after the PIN changed and
 * this device's pushes keep being refused. */
export function clearUmpireSession(sessionId: string): void {
  try {
    localStorage.removeItem(UMPIRE_KEY_PREFIX + sessionId);
  } catch {
    // Storage unavailable: nothing was remembered here to forget.
  }
}

/** A refresh, crash, or backgrounded phone tab must never lose a live
 * session — but a corrupt or stale-shape blob must never crash the app
 * either, so every read is guarded and simply falls back to "nothing saved". */
export function load(): PersistedState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.players) || !Array.isArray(parsed.matches)) {
      return null;
    }
    return parsed as PersistedState;
  } catch {
    return null;
  }
}

export function save(state: PersistedState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or unavailable (private browsing, etc.) — the live app
    // still works, it just won't survive a refresh. Not worth surfacing.
  }
}
