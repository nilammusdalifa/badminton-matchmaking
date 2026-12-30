// The phone's own library: the regulars who come to the night and the nights already played.
//
// It lives under its own localStorage key, apart from the live session (`smashmatch.v1`), and is never part
// of `PersistedState`, so it is never sent to Firebase and a person watching a live link can't see it.
// Every item carries a stable id, `updatedAt` and `deletedAt` (a delete keeps the item and marks it), so a
// later sync can merge two copies without duplicating or resurrecting anything.
//
// Reads never throw and never write: a library that can't be read is copied aside before anything is saved,
// and one written by a newer version of the app is left exactly as it is.
import type { MadeBy, MatchStatus, ResultMode, SkillLevel } from "../types";

export const LIBRARY_KEY = "smashmatch.library.v1";
export const LIBRARY_VERSION = 1;

/** Someone who comes to the night. `id` is also their `Player.id` in every session they join. */
export interface Regular {
  id: string;
  name: string;
  tier: SkillLevel;
  /** False while the tier is a guess (a new player's self-rating). */
  tierConfirmed: boolean;
  isHost: boolean;
  /** False for someone who plays but shouldn't compete for a place. */
  inRankings: boolean;
  /** When they last played a finished match in a saved night (ms); null before that. Derived from the saved nights. */
  lastPlayedAt: number | null;
  /** How many saved nights they played a finished match in. Derived from the saved nights. */
  nightsPlayed: number;
  /** Hidden from the "Who's coming" list but kept. */
  archived: boolean;
  createdAt: number;
  updatedAt: number;
  /** Set when deleted. The item stays, so a sync can't bring it back. */
  deletedAt: number | null;
  /** Set when this entry was merged into another (the same person entered twice): the id kept. Such an entry is not
   * offered in "Recently deleted". */
  mergedInto?: string;
}

/** A player as they were on a night. */
export interface PastPlayer {
  id: string;
  name: string;
  /** The tier that night. */
  tier: SkillLevel;
  /** Whether that tier was confirmed by then. */
  confirmed: boolean;
  host: boolean;
  /** Only when false (not competing for a place). */
  inRankings?: false;
  /** The Rankings score (0–100) they ended the night with. Saved with the night from now on; older nights don't have it and
   * the app doesn't work one out for them. */
  score?: number;
}

export interface PastMatch {
  id: string;
  num: number;
  courtId: string;
  status: MatchStatus;
  t1: [string, string];
  t2: [string, string];
  s1: number;
  s2: number;
  /** When it started (ms), from the match id; null when unknown. */
  startedAt: number | null;
  /** When it ended, if known. The live session doesn't record it, so mostly null. */
  endedAt: number | null;
  pointsTo: number;
  resultMode: ResultMode;
  /** Who chose the four: the app, the app after a shuffle, or by hand. Null on old matches. */
  madeBy: MadeBy | null;
  counted?: false;
  endedEarly?: true;
  scorePending?: true;
}

/** What an old `history` entry kept: enough for a line in the list, no matches. */
export interface PastSummary {
  completedCount: number;
  playersCount: number;
  courtsCount: number;
  topRankings: { rank: number; name: string; wins: number; losses: number }[];
}

export interface PastSession {
  /** This record's own id. */
  id: string;
  /** The live link the night ran on; null for a summary-only item, which never had one we know of. */
  sessionId: string | null;
  name: string;
  schedule: string;
  startedAt: number | null;
  endedAt: number;
  resultMode: ResultMode;
  pointsTo: number;
  courts: { id: string; name: string }[];
  players: PastPlayer[];
  matches: PastMatch[];
  /** "full" has every match; "summary" is an old history entry (summary only). */
  kind: "full" | "summary";
  summary?: PastSummary;
  /** How it was saved: starting a new session, erasing the results, or carried over from the old history. */
  savedFrom: "new" | "erase" | "legacy";
  /** The link now shows a later night (the results were erased and the link kept), so it no longer shows this one. */
  linkMoved?: true;
  updatedAt: number;
  deletedAt: number | null;
}

export interface Library {
  version: number;
  regulars: Regular[];
  sessions: PastSession[];
  /** Items that didn't look right when read. Kept and written back untouched. */
  rejected: { regulars: unknown[]; sessions: unknown[] };
}

export function emptyLibrary(): Library {
  return { version: LIBRARY_VERSION, regulars: [], sessions: [], rejected: { regulars: [], sessions: [] } };
}

/** A name for comparing: trimmed, inner spaces collapsed, lower case. */
export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** The name as it is kept: trimmed, inner spaces collapsed. */
export function tidyName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

export function newId(prefix: string, now: number): string {
  return prefix + now.toString(36) + Math.random().toString(36).slice(2, 6);
}

// ---- reading what is saved -------------------------------------------------

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const LEVELS: readonly string[] = ["A", "B", "C", "D"];
const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const str = (x: unknown, fallback = ""): string => (typeof x === "string" ? x : fallback);
const num = (x: unknown, fallback = 0): number => (typeof x === "number" && Number.isFinite(x) ? x : fallback);
const numOrNull = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

export function parseRegular(x: unknown): Regular | null {
  if (!isObject(x) || typeof x.id !== "string" || !x.id || typeof x.name !== "string" || typeof x.tier !== "string" || !LEVELS.includes(x.tier)) return null;
  const updatedAt = num(x.updatedAt);
  return {
    id: x.id,
    name: x.name,
    tier: x.tier as SkillLevel,
    tierConfirmed: x.tierConfirmed === true,
    isHost: x.isHost === true,
    inRankings: x.inRankings !== false,
    lastPlayedAt: numOrNull(x.lastPlayedAt),
    nightsPlayed: num(x.nightsPlayed),
    archived: x.archived === true,
    createdAt: num(x.createdAt, updatedAt),
    updatedAt,
    deletedAt: numOrNull(x.deletedAt),
    ...(typeof x.mergedInto === "string" && x.mergedInto ? { mergedInto: x.mergedInto } : {}),
  };
}

function parsePastPlayer(x: unknown): PastPlayer | null {
  if (!isObject(x) || typeof x.id !== "string" || typeof x.name !== "string" || typeof x.tier !== "string" || !LEVELS.includes(x.tier)) return null;
  const score = typeof x.score === "number" && Number.isFinite(x.score) && x.score >= 0 && x.score <= 100 ? Math.round(x.score) : null;
  return { id: x.id, name: x.name, tier: x.tier as SkillLevel, confirmed: x.confirmed === true, host: x.host === true, ...(x.inRankings === false ? { inRankings: false as const } : {}), ...(score !== null ? { score } : {}) };
}

function parsePair(x: unknown): [string, string] | null {
  return Array.isArray(x) && x.length === 2 && typeof x[0] === "string" && typeof x[1] === "string" ? [x[0], x[1]] : null;
}

function parsePastMatch(x: unknown): PastMatch | null {
  if (!isObject(x) || typeof x.id !== "string") return null;
  const t1 = parsePair(x.t1);
  const t2 = parsePair(x.t2);
  if (!t1 || !t2) return null;
  const mode = x.resultMode === "winner" || x.resultMode === "none" ? x.resultMode : "score";
  const madeBy = x.madeBy === "app" || x.madeBy === "shuffled" || x.madeBy === "edited" ? x.madeBy : null;
  return {
    id: x.id,
    num: num(x.num),
    courtId: str(x.courtId),
    status: x.status === "in_progress" ? "in_progress" : "completed",
    t1,
    t2,
    s1: num(x.s1),
    s2: num(x.s2),
    startedAt: numOrNull(x.startedAt),
    endedAt: numOrNull(x.endedAt),
    pointsTo: num(x.pointsTo, 21),
    resultMode: mode,
    madeBy,
    ...(x.counted === false ? { counted: false as const } : {}),
    ...(x.endedEarly === true ? { endedEarly: true as const } : {}),
    ...(x.scorePending === true ? { scorePending: true as const } : {}),
  };
}

function parseSummary(x: unknown): PastSummary | undefined {
  if (!isObject(x)) return undefined;
  const top = Array.isArray(x.topRankings) ? x.topRankings : [];
  return {
    completedCount: num(x.completedCount),
    playersCount: num(x.playersCount),
    courtsCount: num(x.courtsCount),
    topRankings: top.flatMap((t) => (isObject(t) && typeof t.name === "string" ? [{ rank: num(t.rank), name: t.name, wins: num(t.wins), losses: num(t.losses) }] : [])),
  };
}

export function parsePastSession(x: unknown): PastSession | null {
  if (!isObject(x) || typeof x.id !== "string" || !x.id || !Array.isArray(x.players) || !Array.isArray(x.matches)) return null;
  const players = x.players.map(parsePastPlayer);
  const matches = x.matches.map(parsePastMatch);
  // a night with a player or match that can't be read is kept as it was, not trimmed to what could be
  if (players.some((p) => !p) || matches.some((m) => !m)) return null;
  const mode = x.resultMode === "winner" || x.resultMode === "none" ? x.resultMode : "score";
  const courts = Array.isArray(x.courts) ? x.courts.flatMap((c) => (isObject(c) && typeof c.id === "string" ? [{ id: c.id, name: str(c.name) }] : [])) : [];
  const updatedAt = num(x.updatedAt);
  const summary = parseSummary(x.summary);
  return {
    id: x.id,
    sessionId: typeof x.sessionId === "string" ? x.sessionId : null,
    name: str(x.name),
    schedule: str(x.schedule),
    startedAt: numOrNull(x.startedAt),
    endedAt: num(x.endedAt, updatedAt),
    resultMode: mode,
    pointsTo: num(x.pointsTo, 21),
    courts,
    players: players as PastPlayer[],
    matches: matches as PastMatch[],
    kind: x.kind === "summary" ? "summary" : "full",
    ...(summary ? { summary } : {}),
    savedFrom: x.savedFrom === "erase" || x.savedFrom === "legacy" ? x.savedFrom : "new",
    ...(x.linkMoved === true ? { linkMoved: true as const } : {}),
    updatedAt,
    deletedAt: numOrNull(x.deletedAt),
  };
}

/** A library from parsed JSON: the items that look right, and the rest kept aside. Null when it isn't a library at all. */
export function parseLibraryValue(value: unknown): { library: Library; newerVersion?: number } | null {
  if (!isObject(value) || typeof value.version !== "number" || !Array.isArray(value.regulars) || !Array.isArray(value.sessions)) return null;
  if (value.version < 1) return null;
  if (value.version > LIBRARY_VERSION) return { library: emptyLibrary(), newerVersion: value.version };
  const library = emptyLibrary();
  for (const r of value.regulars) {
    const parsed = parseRegular(r);
    if (parsed) library.regulars.push(parsed);
    else library.rejected.regulars.push(r);
  }
  for (const s of value.sessions) {
    const parsed = parsePastSession(s);
    if (parsed) library.sessions.push(parsed);
    else library.rejected.sessions.push(s);
  }
  const kept = isObject(value.rejected) ? value.rejected : {};
  if (Array.isArray(kept.regulars)) library.rejected.regulars.push(...kept.regulars);
  if (Array.isArray(kept.sessions)) library.rejected.sessions.push(...kept.sessions);
  return { library };
}

export type LibraryRead =
  | { status: "ok"; library: Library }
  | { status: "empty" }
  | { status: "unreadable"; raw: string }
  | { status: "newer"; version: number }
  | { status: "unavailable" };

export function readLibrary(storage: StorageLike = localStorage): LibraryRead {
  let raw: string | null;
  try {
    raw = storage.getItem(LIBRARY_KEY);
  } catch {
    return { status: "unavailable" };
  }
  if (raw === null) return { status: "empty" };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { status: "unreadable", raw };
  }
  const parsed = parseLibraryValue(value);
  if (!parsed) return { status: "unreadable", raw };
  if (parsed.newerVersion !== undefined) return { status: "newer", version: parsed.newerVersion };
  return { status: "ok", library: parsed.library };
}

export type SaveResult = { ok: true } | { ok: false; reason: "full" | "blocked" | "unavailable" };

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const { name, code } = err as { name?: unknown; code?: unknown };
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED" || code === 22 || code === 1014;
}

/** Saves the library, merged with whatever is saved now (another tab may have added to it), so nothing saved
 * is ever left out. Never overwrites a copy it can't read or one a newer app wrote. */
export function writeLibrary(library: Library, opts: { storage?: StorageLike; replaceUnreadable?: boolean; drop?: { regulars: Iterable<string>; sessions: Iterable<string> } } = {}): SaveResult {
  const storage = opts.storage ?? localStorage;
  const disk = readLibrary(storage);
  if (disk.status === "newer" || (disk.status === "unreadable" && !opts.replaceUnreadable)) return { ok: false, reason: "blocked" };
  if (disk.status === "unavailable") return { ok: false, reason: "unavailable" };
  let merged = disk.status === "ok" ? mergeLibraries(disk.library, library) : library;
  if (opts.drop) {
    // items deleted for good (30 days passed): taken out of what is on disk too, which a merge alone would keep
    const regulars = new Set(opts.drop.regulars);
    const sessions = new Set(opts.drop.sessions);
    merged = { ...merged, regulars: merged.regulars.filter((r) => !regulars.has(r.id)), sessions: merged.sessions.filter((s) => !sessions.has(s.id)) };
  }
  try {
    storage.setItem(LIBRARY_KEY, JSON.stringify(merged));
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: isQuotaError(err) ? "full" : "unavailable" };
  }
}

export type LibraryNotice = "unreadable-kept" | "unreadable-blocked" | "newer" | "unavailable";

export interface OpenedLibrary {
  library: Library;
  /** False when saving would be refused (a newer app's copy, an unreadable one that couldn't be kept aside, no storage). */
  writable: boolean;
  /** Something the person should be told. */
  notice: LibraryNotice | null;
  /** Nothing was saved yet: the first run on this phone. */
  firstRun: boolean;
  /** An unreadable copy was kept aside, so the next save may replace it (pass to `writeLibrary`). */
  replaceUnreadable: boolean;
}

/** A short fingerprint of some text, to name the kept copy of an unreadable library (same text, same key). */
function fingerprint(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + "-" + text.length.toString(36);
}

/** The library as the app starts with it. A copy that can't be read is first kept under another key (the same
 * copy is never kept twice, so opening twice is harmless); only then may the next save replace it. If it can't
 * be kept, saving is blocked and the main key is left alone. */
export function openLibrary(storage: StorageLike = localStorage): OpenedLibrary {
  const read = readLibrary(storage);
  const base = { library: emptyLibrary(), writable: false, notice: null, firstRun: false, replaceUnreadable: false };
  if (read.status === "ok") return { ...base, library: read.library, writable: true };
  if (read.status === "empty") return { ...base, writable: true, firstRun: true };
  if (read.status === "newer") return { ...base, notice: "newer" };
  if (read.status === "unavailable") return { ...base, notice: "unavailable" };
  const keptAs = `${LIBRARY_KEY}.unreadable.${fingerprint(read.raw)}`;
  try {
    if (storage.getItem(keptAs) !== read.raw) storage.setItem(keptAs, read.raw);
    if (storage.getItem(keptAs) !== read.raw) throw new Error("copy differs");
  } catch {
    return { ...base, notice: "unreadable-blocked" };
  }
  return { ...base, writable: true, notice: "unreadable-kept", replaceUnreadable: true };
}

/** Empties the library on this phone: what was on disk is replaced, not merged. */
export function clearLibraryStorage(storage: StorageLike = localStorage): SaveResult {
  try {
    storage.setItem(LIBRARY_KEY, JSON.stringify(emptyLibrary()));
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: isQuotaError(err) ? "full" : "unavailable" };
  }
}

// ---- merging copies --------------------------------------------------------

/** One item per id: the one changed last; at a tie a delete wins; at a tie after that, `b` (so a save, which passes
 * the copy being written second, is never undone by an older copy on disk changed in the same instant). */
function newest<T extends { id: string; updatedAt: number; deletedAt: number | null }>(a: T[], b: T[]): T[] {
  const out = new Map<string, T>();
  for (const item of a) out.set(item.id, item);
  for (const item of b) {
    const have = out.get(item.id);
    if (!have || item.updatedAt > have.updatedAt || (item.updatedAt === have.updatedAt && !(have.deletedAt !== null && item.deletedAt === null))) out.set(item.id, item);
  }
  return [...out.values()];
}

function unionRaw(a: unknown[], b: unknown[]): unknown[] {
  const seen = new Set(a.map((x) => JSON.stringify(x)));
  return [...a, ...b.filter((x) => !seen.has(JSON.stringify(x)))];
}

/** Two copies of a library as one: everything either has, once; the newest change wins; a delete stays deleted. */
export function mergeLibraries(a: Library, b: Library): Library {
  return {
    version: LIBRARY_VERSION,
    regulars: newest(a.regulars, b.regulars),
    sessions: newest(a.sessions, b.sessions),
    rejected: { regulars: unionRaw(a.rejected.regulars, b.rejected.regulars), sessions: unionRaw(a.rejected.sessions, b.rejected.sessions) },
  };
}

// ---- regulars --------------------------------------------------------------

export interface NewRegular {
  id?: string;
  name: string;
  tier: SkillLevel;
  tierConfirmed: boolean;
  isHost?: boolean;
  inRankings?: boolean;
}

export function addRegular(lib: Library, input: NewRegular, now: number): Library {
  const regular: Regular = {
    id: input.id ?? newId("r", now),
    name: tidyName(input.name),
    tier: input.tier,
    tierConfirmed: input.tierConfirmed,
    isHost: input.isHost ?? false,
    inRankings: input.inRankings ?? true,
    lastPlayedAt: null,
    nightsPlayed: 0,
    archived: false,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  return { ...lib, regulars: [...lib.regulars.filter((r) => r.id !== regular.id), regular] };
}

/** The regular with this name (case and extra spaces ignored), archived or not, never a deleted one. */
export function findRegularByName(lib: Library, name: string): Regular | undefined {
  const key = normalizeName(name);
  return lib.regulars.find((r) => r.deletedAt === null && normalizeName(r.name) === key);
}

export function findRegular(lib: Library, id: string): Regular | undefined {
  return lib.regulars.find((r) => r.id === id && r.deletedAt === null);
}

export type RegularPatch = Partial<Pick<Regular, "name" | "tier" | "tierConfirmed" | "isHost" | "inRankings" | "archived">>;

/** The same library when nothing in the patch differs from what is saved, so a no-op never stamps a change. */
export function updateRegular(lib: Library, id: string, patch: RegularPatch, now: number): Library {
  const current = lib.regulars.find((r) => r.id === id);
  if (!current) return lib;
  const next = { ...patch, ...(patch.name !== undefined ? { name: tidyName(patch.name) } : {}) };
  const changed = (Object.keys(next) as (keyof RegularPatch)[]).some((k) => next[k] !== current[k]);
  if (!changed) return lib;
  return { ...lib, regulars: lib.regulars.map((r) => (r.id === id ? { ...r, ...next, updatedAt: now } : r)) };
}

export function archiveRegular(lib: Library, id: string, archived: boolean, now: number): Library {
  return updateRegular(lib, id, { archived }, now);
}

export function deleteRegular(lib: Library, id: string, now: number): Library {
  return { ...lib, regulars: lib.regulars.map((r) => (r.id === id ? { ...r, deletedAt: now, updatedAt: now } : r)) };
}

/** Who to offer for tonight: not archived, not deleted, most recent first (last played, else when they were added). */
export function regularsByRecency(lib: Library): Regular[] {
  return lib.regulars
    .filter((r) => r.deletedAt === null && !r.archived)
    .sort((a, b) => (b.lastPlayedAt ?? b.createdAt) - (a.lastPlayedAt ?? a.createdAt) || a.name.localeCompare(b.name));
}

/** Saved nights, newest first, not deleted. */
export function pastSessionsByDate(lib: Library): PastSession[] {
  return lib.sessions.filter((s) => s.deletedAt === null).sort((a, b) => b.endedAt - a.endedAt);
}

// ---- past sessions ---------------------------------------------------------

export function addPastSession(lib: Library, session: PastSession): Library {
  return { ...lib, sessions: [...lib.sessions.filter((s) => s.id !== session.id), session] };
}

export function deletePastSession(lib: Library, id: string, now: number): Library {
  return { ...lib, sessions: lib.sessions.map((s) => (s.id === id ? { ...s, deletedAt: now, updatedAt: now } : s)) };
}

/** Who played a finished match on a night. */
function playedIn(session: PastSession): Set<string> {
  const ids = new Set<string>();
  for (const m of session.matches) if (m.status === "completed") for (const id of [...m.t1, ...m.t2]) ids.add(id);
  return ids;
}

/** `lastPlayedAt` and `nightsPlayed` counted again from the saved nights. They are worked out, not stamped as
 * changes, so they never outrank a change another phone made to the same person. */
export function recomputeRegularStats(lib: Library): Library {
  const nights = lib.sessions.filter((s) => s.deletedAt === null && s.kind === "full").map((s) => ({ endedAt: s.endedAt, played: playedIn(s) }));
  let changed = false;
  const regulars = lib.regulars.map((r) => {
    const mine = nights.filter((n) => n.played.has(r.id));
    const lastPlayedAt = mine.length ? Math.max(...mine.map((n) => n.endedAt)) : null;
    if (r.nightsPlayed === mine.length && r.lastPlayedAt === lastPlayedAt) return r;
    changed = true;
    return { ...r, nightsPlayed: mine.length, lastPlayedAt };
  });
  return changed ? { ...lib, regulars } : lib;
}

/** Everywhere `fromId` appears in a night, `toId` in its place with `name`. */
function renamePlayerIn(session: PastSession, fromId: string, toId: string, name: string, now: number): PastSession | null {
  const inPlayers = session.players.some((p) => p.id === fromId || p.id === toId);
  const inMatches = session.matches.some((m) => [...m.t1, ...m.t2].some((id) => id === fromId));
  if (!inPlayers && !inMatches) return null;
  const hasKept = session.players.some((p) => p.id === toId);
  const players: PastPlayer[] = [];
  for (const p of session.players) {
    if (p.id === toId) players.push({ ...p, name });
    else if (p.id === fromId) {
      if (!hasKept) players.push({ ...p, id: toId, name });
    } else players.push(p);
  }
  const swap = (id: string) => (id === fromId ? toId : id);
  const matches = session.matches.map((m) => ({ ...m, t1: [swap(m.t1[0]), swap(m.t1[1])] as [string, string], t2: [swap(m.t2[0]), swap(m.t2[1])] as [string, string] }));
  return { ...session, players, matches, updatedAt: now };
}

export type MergeRegularsResult = { ok: true; library: Library } | { ok: false; reason: "missing" | "same" | "same-match" };

/** One person entered twice: `removeId` becomes `keepId`, in every saved night too. The one removed is marked deleted. */
export function mergeRegulars(lib: Library, keepId: string, removeId: string, now: number): MergeRegularsResult {
  if (keepId === removeId) return { ok: false, reason: "same" };
  const keep = findRegular(lib, keepId);
  const remove = findRegular(lib, removeId);
  if (!keep || !remove) return { ok: false, reason: "missing" };
  const together = lib.sessions.some((s) => s.matches.some((m) => [...m.t1, ...m.t2].includes(keepId) && [...m.t1, ...m.t2].includes(removeId)));
  if (together) return { ok: false, reason: "same-match" };
  const sessions = lib.sessions.map((s) => renamePlayerIn(s, removeId, keepId, keep.name, now) ?? s);
  const regulars = lib.regulars.map((r) => (r.id === removeId ? { ...r, deletedAt: now, updatedAt: now, mergedInto: keepId } : r));
  return { ok: true, library: recomputeRegularStats({ ...lib, regulars, sessions }) };
}
