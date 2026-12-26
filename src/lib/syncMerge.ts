/** Three-way merge of a shared session, so two devices editing at about the
 * same time (the host and a remote umpire, or the host's own phone catching
 * up after the hall's wifi dropped) both keep their changes instead of the
 * last write silently replacing the other.
 *
 * `base` is the last copy this device knows was on the server, `mine` is this
 * device's copy now, `theirs` is the server's copy now. Players, matches and
 * courts are matched up by id; a field only one side changed takes that
 * side's value. */
import type { Court, Match, Player } from "../types";
import type { PersistedState } from "./persistence";
import { matchStartedAt, withListDefaults } from "./session";

/** JSON with sorted keys and without the values Firebase never stores
 * (undefined, null, empty lists), so a copy read back from Firebase compares
 * equal to the local copy it came from. */
function canonical(value: unknown): string {
  return JSON.stringify(normalize(value));
}
function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v === undefined || v === null || (Array.isArray(v) && v.length === 0)) continue;
      out[key] = normalize(v);
    }
    return out;
  }
  return value;
}
const eq = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** The session as it is synced: live points on a match in progress are kept
 * on the scoring device only (see `syncFingerprint`), and `rev` is metadata. */
function syncView(s: Partial<PersistedState> & { rev?: number }): unknown {
  const rest = { ...s };
  delete rest.rev;
  // an old copy may still carry `history`, and a phone's own save carries its `sessionId`: neither is part of the shared session
  delete rest.history;
  delete rest.sessionId;
  const lists = withListDefaults(rest);
  return { ...lists, matches: lists.matches.map((m) => (m.status === "in_progress" ? { ...m, s1: 0, s2: 0, serve: undefined } : m)) };
}

/** True when two copies hold the same shared session (live points aside). */
export function sameSync(a: Partial<PersistedState>, b: Partial<PersistedState>): boolean {
  return canonical(syncView(a)) === canonical(syncView(b));
}

/** One value: the side that changed it, or `onConflict` when both did differently. */
function pick<T>(base: T | undefined, mine: T, theirs: T, onConflict: (mine: T, theirs: T) => T): T {
  if (eq(mine, base)) return theirs;
  if (eq(theirs, base) || eq(mine, theirs)) return mine;
  return onConflict(mine, theirs);
}

/** An object field by field; a field both sides changed differently takes mine. */
function mergeFields<T extends object>(base: T | undefined, mine: T, theirs: T): T {
  const keys = new Set([...Object.keys(mine), ...Object.keys(theirs), ...Object.keys(base ?? {})]);
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const v = pick((base as Record<string, unknown> | undefined)?.[key], (mine as Record<string, unknown>)[key], (theirs as Record<string, unknown>)[key], (m) => m);
    if (v !== undefined) out[key] = v;
  }
  return out as T;
}

/** A list of things with ids. Kept: anything either side added; anything one
 * side deleted unless the other side changed it meanwhile (then the changed
 * copy stays, so no result is ever lost to a delete). */
function mergeById<T extends { id: string }>(base: T[] | null, mine: T[], theirs: T[], both: (b: T | undefined, m: T, t: T) => T): T[] {
  const byId = (list: T[]) => new Map(list.map((x) => [x.id, x]));
  const b = base ? byId(base) : null;
  const m = byId(mine);
  const t = byId(theirs);
  const ids = [...theirs.map((x) => x.id), ...mine.map((x) => x.id).filter((id) => !t.has(id))];
  const out: T[] = [];
  for (const id of ids) {
    const bx = b?.get(id);
    const mx = m.get(id);
    const tx = t.get(id);
    if (mx && tx) out.push(both(bx, mx, tx));
    else if (mx) {
      // they deleted it, or I added it
      if (!b || !bx || !eq(mx, bx)) out.push(mx);
    } else if (tx) {
      // I deleted it, or they added it
      if (!b || !bx || !eq(tx, bx)) out.push(tx);
    }
  }
  return out;
}

/** One match both sides touched: a finished copy beats one still in progress;
 * otherwise mine. Never field by field, which could mix two scores. */
function mergeMatch(base: Match | undefined, mine: Match, theirs: Match): Match {
  return pick(base, mine, theirs, (m, t) => (t.status === "completed" && m.status !== "completed" ? t : m));
}

const startOf = (m: Match) => matchStartedAt(m) ?? Number.MAX_SAFE_INTEGER;

/** Live-match clashes the merge can create, oldest match first: a court or a
 * player in two matches at once. The later match is dropped. */
function settleLiveClashes(matches: Match[]): { kept: Match[]; dropped: Match[] } {
  const ordered = [...matches].sort((a, b) => startOf(a) - startOf(b) || a.num - b.num);
  const busyCourts = new Set<string>();
  const busyPlayers = new Set<string>();
  const dropped = new Set<string>();
  for (const m of ordered) {
    if (m.status !== "in_progress") continue;
    const four = [...m.t1, ...m.t2];
    if (busyCourts.has(m.courtId) || four.some((id) => busyPlayers.has(id))) {
      dropped.add(m.id);
      continue;
    }
    busyCourts.add(m.courtId);
    four.forEach((id) => busyPlayers.add(id));
  }
  return { kept: ordered.filter((m) => !dropped.has(m.id)), dropped: ordered.filter((m) => dropped.has(m.id)) };
}

/** Two matches made on different devices can share a number ("Match 3"):
 * the later one gets the next free number. */
function renumber(matches: Match[]): Match[] {
  const used = new Set<number>();
  let next = Math.max(0, ...matches.map((m) => m.num)) + 1;
  return matches.map((m) => {
    if (!used.has(m.num)) {
      used.add(m.num);
      return m;
    }
    const num = next++;
    used.add(num);
    return { ...m, num };
  });
}

const pairKey = (p: [string, string]) => [...p].sort().join("+");

/** Partner requests as a set: kept unless one side removed it; additions from both. */
function mergePairs(base: [string, string][] | null, mine: [string, string][], theirs: [string, string][]): [string, string][] {
  const b = new Set((base ?? []).map(pairKey));
  const m = new Map(mine.map((p) => [pairKey(p), p]));
  const t = new Map(theirs.map((p) => [pairKey(p), p]));
  const out = new Map<string, [string, string]>();
  for (const [k, p] of t) if (!(b.has(k) && !m.has(k))) out.set(k, p);
  for (const [k, p] of m) if (!(b.has(k) && !t.has(k))) out.set(k, out.get(k) ?? p);
  return [...out.values()];
}

export interface MergeResult {
  merged: PersistedState;
  /** Live matches dropped because the other device had already started one on
   * that court, or with one of those players. */
  dropped: Match[];
}

export function mergeSessions(baseIn: PersistedState | null, mineIn: PersistedState, theirsIn: PersistedState): MergeResult {
  const base = baseIn ? withListDefaults(baseIn) : null;
  const mine = withListDefaults(mineIn);
  const theirs = withListDefaults(theirsIn);
  // With no common copy there is nothing to tell who changed a setting: the
  // server's copy wins those, and both sides' players, matches and courts stay.
  const scalar = <K extends keyof PersistedState>(key: K): PersistedState[K] =>
    base ? pick(base[key], mine[key], theirs[key], (m) => m) : theirs[key] ?? mine[key];

  const players = mergeById<Player>(base?.players ?? null, mine.players, theirs.players, (b, m, t) => (b ? mergeFields(b, m, t) : t));
  const courts = mergeById<Court>(base?.courts ?? null, mine.courts, theirs.courts, (b, m, t) => (b ? mergeFields(b, m, t) : t));
  const allMatches = mergeById<Match>(base?.matches ?? null, mine.matches, theirs.matches, mergeMatch);
  const { kept, dropped } = settleLiveClashes(allMatches);

  const merged: PersistedState = {
    ...theirs,
    players,
    matches: renumber(kept),
    courts,
    requestedPairs: mergePairs(base?.requestedPairs ?? null, mine.requestedPairs, theirs.requestedPairs),
    // Counted from the merged list, never added up from both sides: adding
    // would count a device's own save twice when it comes back to it.
    completedCount: kept.filter((m) => m.status === "completed").length,
    totalEstimate: scalar("totalEstimate"),
    sessionName: scalar("sessionName"),
    sessionSchedule: scalar("sessionSchedule"),
    sessionEnded: scalar("sessionEnded"),
    sessionResultMode: scalar("sessionResultMode"),
    photoReminderShown: mine.photoReminderShown || theirs.photoReminderShown,
    // A plan both sides re-made: the server's, which the planner revisits anyway.
    queue: base ? pick(base.queue, mine.queue, theirs.queue, (_m, t) => t) : theirs.queue,
    planAhead: scalar("planAhead"),
    hardGames: scalar("hardGames"),
    hardEvery: scalar("hardEvery"),
    pairByForm: scalar("pairByForm"),
    pointsTo: scalar("pointsTo"),
  };
  // The summary list isn't shared any more: a server copy that still has one loses it with the next save.
  delete merged.history;
  delete merged.sessionId;
  for (const key of Object.keys(merged) as (keyof PersistedState)[]) if (merged[key] === undefined) delete merged[key];
  return { merged, dropped };
}
