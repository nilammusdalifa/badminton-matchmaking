// Bringing data into the library: the first run (what an older version kept), and a backup file.
import type { Player, SessionHistoryEntry } from "../types";
import type { CostBook, CostPerson } from "./costs";
import { parseCostBook } from "./costsStorage";
import {
  addRegular,
  emptyLibrary,
  findRegularByName,
  LIBRARY_VERSION,
  mergeLibraries,
  parseLibraryValue,
  recomputeRegularStats,
  type Library,
  type PastPlayer,
  type PastSession,
} from "./library";

// ---- first run ---------------------------------------------------------------

/** What an older version saved on this phone that belongs in the library. */
export interface SavedState {
  players?: Player[];
  history?: SessionHistoryEntry[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const TIERS = ["A", "B", "C", "D"];

/** What an old save says about one past night, or null when it is too broken to be a night (no name, no id). */
function legacyNight(h: unknown, now: number): PastSession | null {
  if (!isObject(h) || typeof h.id !== "string" || typeof h.name !== "string") return null;
  const endedAt = typeof h.endedAt === "string" ? Date.parse(h.endedAt) : NaN;
  const topRankings = (Array.isArray(h.topRankings) ? h.topRankings : []).filter(isObject).map((t) => ({ rank: count(t.rank), name: typeof t.name === "string" ? t.name : "", wins: count(t.wins), losses: count(t.losses) }));
  return {
    id: "legacy-" + h.id,
    sessionId: null,
    name: h.name,
    schedule: typeof h.schedule === "string" ? h.schedule : "",
    startedAt: null,
    endedAt: Number.isFinite(endedAt) ? endedAt : now,
    resultMode: "score",
    pointsTo: 21,
    courts: [],
    players: [],
    matches: [],
    kind: "summary",
    summary: { completedCount: count(h.completedCount), playersCount: count(h.playersCount), courtsCount: count(h.courtsCount), topRankings },
    savedFrom: "legacy",
    updatedAt: now,
    deletedAt: null,
  };
}

/** The players already on this phone become regulars (same id, tier and confirmed or not), and the old
 * `history` entries become past sessions marked summary only. Safe to run again: nobody is added twice.
 * An old save can be in any shape (months of versions, a copy that came from a server), so an item that can't be read
 * is left out rather than stopping the app from opening. */
export function migrateSavedState(lib: Library, saved: SavedState | null, now: number): Library {
  if (!saved) return lib;
  let out = lib;
  for (const p of Array.isArray(saved.players) ? (saved.players as unknown[]) : []) {
    if (!isObject(p) || typeof p.id !== "string" || typeof p.name !== "string" || typeof p.level !== "string" || !TIERS.includes(p.level)) continue;
    if (out.regulars.some((r) => r.id === p.id) || findRegularByName(out, p.name)) continue;
    out = addRegular(out, { id: p.id, name: p.name, tier: p.level as Player["level"], tierConfirmed: !p.tierUnconfirmed, isHost: !!p.isHost, inRankings: p.inRankings !== false }, now);
  }
  const have = new Set(out.sessions.map((s) => s.id));
  const sessions = [...out.sessions];
  for (const h of Array.isArray(saved.history) ? (saved.history as unknown[]) : []) {
    const night = legacyNight(h, now);
    if (!night || have.has(night.id)) continue;
    have.add(night.id);
    sessions.push(night);
  }
  return sessions.length === out.sessions.length ? out : { ...out, sessions };
}

// ---- backup file -------------------------------------------------------------

export const BACKUP_KIND = "smashmatch-backup";

export function backupFileName(now: number): string {
  const d = new Date(now);
  const two = (n: number) => String(n).padStart(2, "0");
  return `gobadmin-backup-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.json`;
}

/** The whole library as one JSON file's text. Deleted items are included, so restoring an older backup can't bring them back.
 * The costs, when there are any, go in a top-level `costs`; the version stays the same, and an older app simply ignores them. */
export function buildBackup(lib: Library, now: number, costs?: CostBook): string {
  const { regulars, sessions } = lib;
  const withCosts = costs && Object.keys(costs).length > 0 ? { costs } : {};
  return JSON.stringify({ kind: BACKUP_KIND, version: LIBRARY_VERSION, exportedAt: now, library: { version: LIBRARY_VERSION, regulars, sessions }, ...withCosts }, null, 2);
}

export type ParsedBackup = { ok: true; library: Library; skipped: number; costs: CostBook } | { ok: false; reason: "not-json" | "not-backup" | "newer" };

export function parseBackup(text: string): ParsedBackup {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: "not-json" };
  }
  if (!value || typeof value !== "object" || (value as { kind?: unknown }).kind !== BACKUP_KIND) return { ok: false, reason: "not-backup" };
  const { version, library } = value as { version?: unknown; library?: unknown };
  if (typeof version !== "number") return { ok: false, reason: "not-backup" };
  if (version > LIBRARY_VERSION) return { ok: false, reason: "newer" };
  const lib = library && typeof library === "object" ? { ...(library as object), version: LIBRARY_VERSION } : null;
  const parsed = parseLibraryValue(lib);
  if (!parsed) return { ok: false, reason: "not-backup" };
  return {
    ok: true,
    library: { ...parsed.library, rejected: emptyLibrary().rejected },
    skipped: parsed.library.rejected.regulars.length + parsed.library.rejected.sessions.length,
    costs: parseCostBook((value as { costs?: unknown }).costs),
  };
}

// ---- restoring ---------------------------------------------------------------

/** A saved night with some people's ids swapped for others', every place they appear. Null when nothing changes. */
function swapIds(night: PastSession, swap: Map<string, { id: string; name: string }>): PastSession | null {
  const touched = night.players.some((p) => swap.has(p.id)) || night.matches.some((m) => [...m.t1, ...m.t2].some((id) => swap.has(id)));
  if (!touched) return null;
  const seen = new Set<string>();
  const players: PastPlayer[] = [];
  for (const p of night.players) {
    const to = swap.get(p.id);
    const next = to ? { ...p, id: to.id, name: to.name } : p;
    if (seen.has(next.id)) continue;
    seen.add(next.id);
    players.push(next);
  }
  const id = (x: string) => swap.get(x)?.id ?? x;
  return { ...night, players, matches: night.matches.map((m) => ({ ...m, t1: [id(m.t1[0]), id(m.t1[1])], t2: [id(m.t2[0]), id(m.t2[1])] })) };
}

/** Each regular in the backup who is already here under another id (same name), as the one here. Someone who played against
 * their own namesake is left as they are. */
export function sameNameSwap(current: Library, incoming: Library): Map<string, { id: string; name: string }> {
  const swap = new Map<string, { id: string; name: string }>();
  const taken = new Set(current.regulars.map((r) => r.id));
  for (const r of incoming.regulars) {
    if (r.deletedAt !== null || taken.has(r.id)) continue;
    const here = findRegularByName(current, r.name);
    if (here) swap.set(r.id, { id: here.id, name: here.name });
  }
  for (const [from, to] of [...swap]) {
    const together = incoming.sessions.some((s) => s.matches.some((m) => [...m.t1, ...m.t2].includes(from) && [...m.t1, ...m.t2].includes(to.id)));
    if (together) swap.delete(from);
  }
  return swap;
}

/** The incoming library with each regular who is already here under another id (same name) pointed at the one here,
 * so the same person isn't kept twice. */
function alignByName(current: Library, incoming: Library): { library: Library; sameByName: number } {
  const swap = sameNameSwap(current, incoming);
  if (swap.size === 0) return { library: incoming, sameByName: 0 };
  return {
    library: { ...incoming, regulars: incoming.regulars.filter((r) => !swap.has(r.id)), sessions: incoming.sessions.map((s) => swapIds(s, swap) ?? s) },
    sameByName: swap.size,
  };
}

/** A backup's costs with the same people swapped the same way, so who paid goes with the person here. The same book when
 * nobody is swapped. If a night has both, the newer line is kept. */
export function alignCosts(costs: CostBook, swap: Map<string, { id: string; name: string }>): CostBook {
  if (swap.size === 0) return costs;
  let changed = false;
  const out: CostBook = {};
  for (const [nightId, night] of Object.entries(costs)) {
    if (!Object.values(night.people).some((p) => swap.has(p.id))) {
      out[nightId] = night;
      continue;
    }
    changed = true;
    const people: Record<string, CostPerson> = {};
    for (const p of Object.values(night.people)) {
      const to = swap.get(p.id);
      const next = to ? { ...p, id: to.id, name: to.name } : p;
      const have = people[next.id];
      if (!have || next.updatedAt > have.updatedAt) people[next.id] = next;
    }
    out[nightId] = { ...night, people };
  }
  return changed ? out : costs;
}

export interface RestorePlan {
  regulars: { added: number; updated: number; removed: number; sameByName: number };
  sessions: { added: number; updated: number; removed: number };
}

function countChanges<T extends { id: string; updatedAt: number; deletedAt: number | null }>(current: T[], incoming: T[]): { added: number; updated: number; removed: number } {
  const byId = new Map(current.map((x) => [x.id, x]));
  let added = 0;
  let updated = 0;
  let removed = 0;
  for (const x of incoming) {
    const here = byId.get(x.id);
    if (!here) {
      if (x.deletedAt === null) added += 1;
    } else if (x.updatedAt > here.updatedAt) {
      if (x.deletedAt !== null && here.deletedAt === null) removed += 1;
      else if (x.deletedAt === null) updated += 1;
    }
  }
  return { added, updated, removed };
}

/** What restoring would do, without doing it. */
export function planRestore(current: Library, incoming: Library): RestorePlan {
  const { library, sameByName } = alignByName(current, incoming);
  return { regulars: { ...countChanges(current.regulars, library.regulars), sameByName }, sessions: countChanges(current.sessions, library.sessions) };
}

/** The library with a backup merged in: no duplicates, the newest change to each item wins, a delete stays deleted. */
export function applyRestore(current: Library, incoming: Library): Library {
  const { library } = alignByName(current, incoming);
  return recomputeRegularStats(mergeLibraries(current, library));
}
