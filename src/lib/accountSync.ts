// Keeping the phone's library and the owner's account (Firebase) the same: what is sent, how it is read back, how two
// phones' copies become one, and the 30 days a deleted item can still be brought back. Pure functions; the Firebase
// calls are in `accountFirebase.ts`.
import {
  findRegularByName,
  mergeLibraries,
  mergeRegulars,
  normalizeName,
  parsePastSession,
  parseRegular,
  recomputeRegularStats,
  type Library,
  type PastSession,
  type Regular,
} from "./library";

/** How long a deleted regular or past session can still be brought back. */
export const DELETED_KEEP_MS = 30 * 86_400_000;

// ---- how items are stored in Firebase -------------------------------------------------

/** An item as Firebase takes it: no nulls (Firebase keeps none). Empty lists vanish on their own, so reading needs defaults. */
export function serializeForRemote<T extends object>(item: T): T {
  return JSON.parse(JSON.stringify(item, (_key, value) => (value === null ? undefined : value)));
}

/** An id as a Firebase key: letters, digits, "_" and "-" as they are; anything else (a "." or "/" from an imported file) encoded. */
export function safeKey(id: string): string {
  if (/^[A-Za-z0-9_-]+$/.test(id)) return id;
  return "x" + Array.from(new TextEncoder().encode(id), (b) => b.toString(16).padStart(2, "0")).join("");
}

const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** The two lists stored under the account, read back. An item that doesn't look right is left out, not fatal. */
export function parseRemoteLibrary(regulars: unknown, sessions: unknown): { regulars: Regular[]; sessions: PastSession[] } {
  const out = { regulars: [] as Regular[], sessions: [] as PastSession[] };
  if (isObject(regulars)) {
    for (const raw of Object.values(regulars)) {
      const parsed = parseRegular(raw);
      if (parsed) out.regulars.push(parsed);
    }
  }
  if (isObject(sessions)) {
    for (const raw of Object.values(sessions)) {
      if (!isObject(raw)) continue;
      // Firebase keeps no empty list: a night with no matches, say, comes back without `matches`
      const parsed = parsePastSession({ ...raw, players: raw.players ?? [], matches: raw.matches ?? [], courts: raw.courts ?? [] });
      if (parsed) out.sessions.push(parsed);
    }
  }
  return out;
}

// ---- what to send ----------------------------------------------------------------------

const canonical = (value: unknown): string => JSON.stringify(value, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y))) : v));
/** Two regulars the same, leaving out what each phone counts for itself from its saved nights. */
const sameRegular = (a: Regular, b: Regular) => canonical({ ...a, nightsPlayed: 0, lastPlayedAt: null }) === canonical({ ...b, nightsPlayed: 0, lastPlayedAt: null });
const sameSession = (a: PastSession, b: PastSession) => canonical(a) === canonical(b);

/** What the account lacks or has older. Run on a library that already has the account's changes merged in, so an equal
 * time with different content can't happen; an item the account has newer is never sent. */
export function itemsToUpload(local: Library, remote: Pick<Library, "regulars" | "sessions">): { regulars: Regular[]; sessions: PastSession[] } {
  const remoteRegulars = new Map(remote.regulars.map((r) => [r.id, r]));
  const remoteSessions = new Map(remote.sessions.map((s) => [s.id, s]));
  return {
    regulars: local.regulars.filter((r) => {
      const there = remoteRegulars.get(r.id);
      return !there || (!sameRegular(r, there) && r.updatedAt > there.updatedAt);
    }),
    sessions: local.sessions.filter((s) => {
      const there = remoteSessions.get(s.id);
      return !there || (!sameSession(s, there) && s.updatedAt > there.updatedAt);
    }),
  };
}

// ---- one person, once ------------------------------------------------------------------

/** The same name entered on two phones is one person: the one entered first is kept (or the one playing tonight, see
 * `keep`), the others are merged into it, in the past sessions too. Every phone makes the same choice, so they agree.
 * Two of the same name that played in one match are left as they are. The same library when there is nothing to do. */
export function dedupeByName(lib: Library, now: number, keep: ReadonlySet<string> = new Set()): Library {
  const groups = new Map<string, Regular[]>();
  for (const r of lib.regulars) {
    if (r.deletedAt !== null) continue;
    const key = normalizeName(r.name);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  let out = lib;
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const kept = [...members].sort((a, b) => Number(keep.has(b.id)) - Number(keep.has(a.id)) || a.createdAt - b.createdAt || a.id.localeCompare(b.id))[0];
    for (const other of members) {
      if (other.id === kept.id) continue;
      const merged = mergeRegulars(out, kept.id, other.id, now);
      if (merged.ok) out = merged.library;
    }
  }
  return out === lib ? lib : recomputeRegularStats(out);
}

// ---- recently deleted ------------------------------------------------------------------

/** Deleted regulars and past sessions still inside their 30 days, newest delete first. A person merged into another
 * isn't listed: they weren't removed, they were joined. */
export function recentlyDeleted(lib: Library, now: number): { regulars: Regular[]; sessions: PastSession[] } {
  const inside = (t: number | null) => t !== null && now - t <= DELETED_KEEP_MS;
  return {
    regulars: lib.regulars.filter((r) => inside(r.deletedAt) && !r.mergedInto).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0)),
    sessions: lib.sessions.filter((s) => inside(s.deletedAt)).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0)),
  };
}

/** The library without what was deleted more than 30 days ago, and the ids dropped (so the account can drop them too). */
export function purgeDeleted(lib: Library, now: number): { library: Library; purged: { regulars: string[]; sessions: string[] } } {
  const old = (t: number | null) => t !== null && now - t > DELETED_KEEP_MS;
  const purged = { regulars: lib.regulars.filter((r) => old(r.deletedAt)).map((r) => r.id), sessions: lib.sessions.filter((s) => old(s.deletedAt)).map((s) => s.id) };
  if (purged.regulars.length === 0 && purged.sessions.length === 0) return { library: lib, purged };
  return { library: { ...lib, regulars: lib.regulars.filter((r) => !old(r.deletedAt)), sessions: lib.sessions.filter((s) => !old(s.deletedAt)) }, purged };
}

export type RestoreResult = { ok: true; library: Library } | { ok: false; reason: "name-taken" | "missing" };

/** Brings a deleted item back, as the newest change to it. A regular whose name someone else has taken since stays deleted. */
export function restoreDeleted(lib: Library, what: { kind: "regular" | "session"; id: string }, now: number): RestoreResult {
  if (what.kind === "regular") {
    const r = lib.regulars.find((x) => x.id === what.id && x.deletedAt !== null);
    if (!r) return { ok: false, reason: "missing" };
    if (findRegularByName(lib, r.name)) return { ok: false, reason: "name-taken" };
    const back: Regular = { ...r, deletedAt: null, updatedAt: now };
    delete back.mergedInto;
    return { ok: true, library: recomputeRegularStats({ ...lib, regulars: lib.regulars.map((x) => (x.id === r.id ? back : x)) }) };
  }
  const n = lib.sessions.find((x) => x.id === what.id && x.deletedAt !== null);
  if (!n) return { ok: false, reason: "missing" };
  return { ok: true, library: recomputeRegularStats({ ...lib, sessions: lib.sessions.map((x) => (x.id === n.id ? { ...x, deletedAt: null, updatedAt: now } : x)) }) };
}

// ---- one round -------------------------------------------------------------------------

export interface Reconciled {
  /** This phone's library with the account's changes merged in, people of one name made one, old deletes dropped. */
  library: Library;
  /** What the account lacks or has older. */
  upload: { regulars: Regular[]; sessions: PastSession[] };
  /** Ids to take out of the account: deleted more than 30 days ago. */
  remove: { regulars: string[]; sessions: string[] };
}

/** What to do after the account changed or this phone did: merge the account's copy in, then work out what to send. Run
 * on its own result it finds nothing more to do, so two phones syncing one after the other end with the same library.
 * `keep` is who is playing tonight (they stay when two entries share a name). */
export function reconcile(local: Library, remote: Pick<Library, "regulars" | "sessions">, now: number, keep: ReadonlySet<string> = new Set()): Reconciled {
  const theirs: Library = { ...local, regulars: remote.regulars, sessions: remote.sessions, rejected: { regulars: [], sessions: [] } };
  const merged = recomputeRegularStats(dedupeByName(mergeLibraries(local, theirs), now, keep));
  const { library, purged } = purgeDeleted(merged, now);
  return { library, upload: itemsToUpload(library, remote), remove: purged };
}
