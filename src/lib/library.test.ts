import { describe, expect, it } from "vitest";
import {
  addRegular,
  archiveRegular,
  deleteRegular,
  emptyLibrary,
  findRegularByName,
  LIBRARY_KEY,
  mergeLibraries,
  mergeRegulars,
  normalizeName,
  openLibrary,
  readLibrary,
  updateRegular,
  writeLibrary,
  type Library,
  type PastSession,
} from "./library";

// The phone's own library of regulars and past sessions. Its own localStorage key, never part of the live session.
const NOW = 1_798_000_000_000;

function memoryStorage(seed: Record<string, string> = {}) {
  const items = new Map(Object.entries(seed));
  return {
    items,
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
  };
}
const quotaError = () => Object.assign(new Error("full"), { name: "QuotaExceededError" });

const night = (over: Partial<PastSession> = {}): PastSession => ({
  id: "ps1",
  sessionId: "s100",
  name: "Wednesday",
  schedule: "Wed 19:00-22:00",
  startedAt: NOW,
  endedAt: NOW + 3_600_000,
  resultMode: "score",
  pointsTo: 21,
  courts: [{ id: "1", name: "Court 1" }],
  players: [
    { id: "a", name: "Andi", tier: "A", confirmed: true, host: false },
    { id: "b", name: "Budi", tier: "B", confirmed: true, host: false },
    { id: "c", name: "Citra", tier: "C", confirmed: false, host: false },
    { id: "d", name: "Dewi", tier: "C", confirmed: true, host: false },
  ],
  matches: [{ id: "m1", num: 1, courtId: "1", status: "completed", t1: ["a", "b"], t2: ["c", "d"], s1: 21, s2: 15, startedAt: NOW, endedAt: null, pointsTo: 21, resultMode: "score", madeBy: "app" }],
  kind: "full",
  savedFrom: "new",
  updatedAt: NOW,
  deletedAt: null,
  ...over,
});

describe("names", () => {
  it("ignores case and extra spaces", () => {
    expect(normalizeName("  Andi   Wijaya ")).toBe("andi wijaya");
    expect(normalizeName("ANDI wijaya")).toBe(normalizeName("andi  Wijaya"));
  });
});

describe("regulars", () => {
  it("adds a regular with every field a night needs, a stable id and a time stamp", () => {
    const lib = addRegular(emptyLibrary(), { name: "Andi", tier: "A", tierConfirmed: true }, NOW);
    expect(lib.regulars).toHaveLength(1);
    expect(lib.regulars[0]).toMatchObject({ name: "Andi", tier: "A", tierConfirmed: true, isHost: false, inRankings: true, lastPlayedAt: null, nightsPlayed: 0, archived: false, updatedAt: NOW, deletedAt: null });
    expect(lib.regulars[0].id).toMatch(/^r/);
  });

  it("keeps a given id, so a person already on this phone keeps theirs", () => {
    const lib = addRegular(emptyLibrary(), { id: "p123", name: "Andi", tier: "B", tierConfirmed: false }, NOW);
    expect(lib.regulars[0].id).toBe("p123");
    expect(lib.regulars[0].tierConfirmed).toBe(false);
  });

  it("finds a regular by name, ignoring case and extra spaces, even an archived one, never a deleted one", () => {
    let lib = addRegular(emptyLibrary(), { id: "r1", name: "Andi Wijaya", tier: "A", tierConfirmed: true }, NOW);
    expect(findRegularByName(lib, "  andi   WIJAYA ")?.id).toBe("r1");
    lib = archiveRegular(lib, "r1", true, NOW + 1);
    expect(findRegularByName(lib, "andi wijaya")?.id).toBe("r1");
    lib = deleteRegular(lib, "r1", NOW + 2);
    expect(findRegularByName(lib, "andi wijaya")).toBeUndefined();
  });

  it("changes a regular and stamps the change", () => {
    let lib = addRegular(emptyLibrary(), { id: "r1", name: "Andi", tier: "B", tierConfirmed: false }, NOW);
    lib = updateRegular(lib, "r1", { tier: "A", tierConfirmed: true, name: "Andi W" }, NOW + 5);
    expect(lib.regulars[0]).toMatchObject({ tier: "A", tierConfirmed: true, name: "Andi W", updatedAt: NOW + 5 });
  });

  it("does not touch the library when nothing changed", () => {
    const lib = addRegular(emptyLibrary(), { id: "r1", name: "Andi", tier: "B", tierConfirmed: true }, NOW);
    expect(updateRegular(lib, "r1", { tier: "B", tierConfirmed: true }, NOW + 5)).toBe(lib);
  });

  it("deleting keeps a mark (deletedAt) instead of removing the item, so a later sync can't bring it back", () => {
    const lib = deleteRegular(addRegular(emptyLibrary(), { id: "r1", name: "Andi", tier: "B", tierConfirmed: true }, NOW), "r1", NOW + 9);
    expect(lib.regulars[0]).toMatchObject({ id: "r1", deletedAt: NOW + 9, updatedAt: NOW + 9 });
  });
});

describe("saving and reading", () => {
  it("round-trips a library through its own key, separate from the live session's", () => {
    const storage = memoryStorage({ "smashmatch.v1": '{"players":[],"matches":[]}' });
    const lib = addRegular(emptyLibrary(), { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW);
    expect(writeLibrary(lib, { storage })).toEqual({ ok: true });
    expect(LIBRARY_KEY).not.toBe("smashmatch.v1");
    expect(storage.items.get("smashmatch.v1")).toBe('{"players":[],"matches":[]}');
    const read = readLibrary(storage);
    expect(read.status).toBe("ok");
    if (read.status === "ok") expect(read.library.regulars[0]).toMatchObject({ id: "r1", name: "Andi" });
  });

  it("says empty when nothing is saved yet", () => {
    expect(readLibrary(memoryStorage()).status).toBe("empty");
  });

  it("says unreadable for text that is not JSON or not a library, without throwing", () => {
    expect(readLibrary(memoryStorage({ [LIBRARY_KEY]: "{not json" })).status).toBe("unreadable");
    expect(readLibrary(memoryStorage({ [LIBRARY_KEY]: '{"version":1,"regulars":"x"}' })).status).toBe("unreadable");
    expect(readLibrary(memoryStorage({ [LIBRARY_KEY]: "42" })).status).toBe("unreadable");
  });

  it("says unavailable, not a crash, when storage throws", () => {
    const boom = () => {
      throw new Error("denied");
    };
    expect(readLibrary({ getItem: boom, setItem: boom, removeItem: boom }).status).toBe("unavailable");
  });

  it("leaves a library written by a newer version alone: it is not read and not overwritten", () => {
    const raw = JSON.stringify({ version: 2, regulars: [], sessions: [], future: true });
    const storage = memoryStorage({ [LIBRARY_KEY]: raw });
    expect(readLibrary(storage)).toEqual({ status: "newer", version: 2 });
    expect(writeLibrary(addRegular(emptyLibrary(), { name: "Andi", tier: "A", tierConfirmed: true }, NOW), { storage })).toEqual({ ok: false, reason: "blocked" });
    expect(storage.items.get(LIBRARY_KEY)).toBe(raw);
  });

  it("keeps an item it can't read and writes it back as it was", () => {
    const odd = { id: "x", name: 42 };
    const raw = JSON.stringify({ version: 1, regulars: [odd], sessions: [], rejected: { regulars: [], sessions: [] } });
    const storage = memoryStorage({ [LIBRARY_KEY]: raw });
    const read = readLibrary(storage);
    expect(read.status).toBe("ok");
    if (read.status !== "ok") return;
    expect(read.library.regulars).toHaveLength(0);
    expect(read.library.rejected.regulars).toEqual([odd]);
    const lib = addRegular(read.library, { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW);
    expect(writeLibrary(lib, { storage }).ok).toBe(true);
    expect(JSON.parse(storage.items.get(LIBRARY_KEY)!).rejected.regulars).toEqual([odd]);
  });

  it("reports a full phone and keeps the old copy, never a half-written one", () => {
    const base = addRegular(emptyLibrary(), { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW);
    const storage = memoryStorage();
    writeLibrary(base, { storage });
    const before = storage.items.get(LIBRARY_KEY);
    const full = { ...storage, setItem: () => { throw quotaError(); } };
    const result = writeLibrary(addRegular(base, { name: "Budi", tier: "B", tierConfirmed: true }, NOW + 1), { storage: full });
    expect(result).toEqual({ ok: false, reason: "full" });
    expect(storage.items.get(LIBRARY_KEY)).toBe(before);
  });

  it("does not drop what another tab saved meanwhile", () => {
    const storage = memoryStorage();
    writeLibrary(addRegular(emptyLibrary(), { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW), { storage });
    // this tab still has only Budi
    const mine = addRegular(emptyLibrary(), { id: "r2", name: "Budi", tier: "B", tierConfirmed: true }, NOW + 5);
    writeLibrary(mine, { storage });
    const read = readLibrary(storage);
    expect(read.status === "ok" && read.library.regulars.map((r) => r.id).sort()).toEqual(["r1", "r2"]);
  });
});

describe("opening a library that can't be read", () => {
  it("keeps a copy of the bad data under another key before anything is written, and says so", () => {
    const storage = memoryStorage({ [LIBRARY_KEY]: "{broken" });
    const opened = openLibrary(storage);
    expect(opened.library.regulars).toEqual([]);
    expect(opened.notice).toBe("unreadable-kept");
    const kept = [...storage.items.entries()].find(([k]) => k.startsWith(LIBRARY_KEY + ".unreadable."));
    expect(kept?.[1]).toBe("{broken");
    expect(storage.items.get(LIBRARY_KEY)).toBe("{broken"); // nothing is cleared or overwritten by opening
  });

  it("opening twice keeps one copy, and the next save may replace the unreadable one", () => {
    const storage = memoryStorage({ [LIBRARY_KEY]: "{broken" });
    openLibrary(storage);
    const second = openLibrary(storage);
    expect([...storage.items.keys()].filter((k) => k.includes(".unreadable."))).toHaveLength(1);
    expect(second.replaceUnreadable).toBe(true);
    const lib = addRegular(emptyLibrary(), { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW);
    expect(writeLibrary(lib, { storage })).toEqual({ ok: false, reason: "blocked" });
    expect(writeLibrary(lib, { storage, replaceUnreadable: true })).toEqual({ ok: true });
    expect(readLibrary(storage).status).toBe("ok");
  });

  it("blocks writing when the copy can't be kept (nothing is overwritten)", () => {
    const storage = memoryStorage({ [LIBRARY_KEY]: "{broken" });
    const tight = { ...storage, setItem: () => { throw quotaError(); } };
    const opened = openLibrary(tight);
    expect(opened.notice).toBe("unreadable-blocked");
    expect(opened.writable).toBe(false);
    expect(storage.items.get(LIBRARY_KEY)).toBe("{broken");
  });

  it("opens a newer library read-only and says so", () => {
    const storage = memoryStorage({ [LIBRARY_KEY]: JSON.stringify({ version: 9, regulars: [], sessions: [] }) });
    const opened = openLibrary(storage);
    expect(opened.notice).toBe("newer");
    expect(opened.writable).toBe(false);
  });

  it("opens an empty library with no notice on a first run", () => {
    const opened = openLibrary(memoryStorage());
    expect(opened.notice).toBeNull();
    expect(opened.writable).toBe(true);
    expect(opened.firstRun).toBe(true);
  });
});

describe("merging two copies of a library", () => {
  const reg = (over: object) => ({ id: "r1", name: "Andi", tier: "B" as const, tierConfirmed: true, isHost: false, inRankings: true, lastPlayedAt: null, nightsPlayed: 0, archived: false, createdAt: NOW, updatedAt: NOW, deletedAt: null, ...over });
  const lib = (regulars: ReturnType<typeof reg>[], sessions: PastSession[] = []): Library => ({ ...emptyLibrary(), regulars, sessions });

  it("keeps everything either side has, once", () => {
    const merged = mergeLibraries(lib([reg({ id: "r1" })]), lib([reg({ id: "r1" }), reg({ id: "r2", name: "Budi" })]));
    expect(merged.regulars.map((r) => r.id).sort()).toEqual(["r1", "r2"]);
  });

  it("takes the newest change to the same person", () => {
    const merged = mergeLibraries(lib([reg({ tier: "B", updatedAt: NOW })]), lib([reg({ tier: "A", updatedAt: NOW + 10 })]));
    expect(merged.regulars[0].tier).toBe("A");
    const flipped = mergeLibraries(lib([reg({ tier: "A", updatedAt: NOW + 10 })]), lib([reg({ tier: "B", updatedAt: NOW })]));
    expect(flipped.regulars[0].tier).toBe("A");
  });

  it("at the very same instant, the second copy wins, so a save is never undone by an older copy on disk", () => {
    const merged = mergeLibraries(lib([reg({ tier: "B", updatedAt: NOW })]), lib([reg({ tier: "A", updatedAt: NOW })]));
    expect(merged.regulars[0].tier).toBe("A");
    // but a delete at that instant still wins over a copy that wasn't deleted
    const gone = mergeLibraries(lib([reg({ updatedAt: NOW, deletedAt: NOW })]), lib([reg({ tier: "A", updatedAt: NOW })]));
    expect(gone.regulars[0].deletedAt).toBe(NOW);
  });

  it("does not bring back something deleted after the other side last changed it", () => {
    const merged = mergeLibraries(lib([reg({ updatedAt: NOW })]), lib([reg({ updatedAt: NOW + 10, deletedAt: NOW + 10 })]));
    expect(merged.regulars[0].deletedAt).toBe(NOW + 10);
  });

  it("merges past sessions by id too", () => {
    const merged = mergeLibraries(lib([], [night()]), lib([], [night(), night({ id: "ps2" })]));
    expect(merged.sessions.map((s) => s.id).sort()).toEqual(["ps1", "ps2"]);
  });
});

describe("merging two regulars into one person", () => {
  const base = () => {
    let l = addRegular(emptyLibrary(), { id: "a", name: "Andi", tier: "A", tierConfirmed: true }, NOW);
    l = addRegular(l, { id: "a2", name: "Andy", tier: "B", tierConfirmed: false }, NOW);
    l = addRegular(l, { id: "b", name: "Budi", tier: "B", tierConfirmed: true }, NOW);
    return l;
  };

  it("keeps one, marks the other deleted, and moves the other's past games onto the one kept", () => {
    const lib = { ...base(), sessions: [night({ players: [{ id: "a2", name: "Andy", tier: "B", confirmed: false, host: false }, { id: "b", name: "Budi", tier: "B", confirmed: true, host: false }, { id: "c", name: "Citra", tier: "C", confirmed: true, host: false }, { id: "d", name: "Dewi", tier: "C", confirmed: true, host: false }], matches: [{ id: "m1", num: 1, courtId: "1", status: "completed" as const, t1: ["a2", "b"] as [string, string], t2: ["c", "d"] as [string, string], s1: 21, s2: 15, startedAt: NOW, endedAt: null, pointsTo: 21, resultMode: "score" as const, madeBy: "app" as const }] })] };
    const result = mergeRegulars(lib, "a", "a2", NOW + 100);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.library.regulars.find((r) => r.id === "a2")?.deletedAt).toBe(NOW + 100);
    expect(result.library.regulars.find((r) => r.id === "a")).toMatchObject({ name: "Andi", tier: "A", deletedAt: null });
    const s = result.library.sessions[0];
    expect(s.players.map((p) => p.id)).toContain("a");
    expect(s.players.map((p) => p.id)).not.toContain("a2");
    expect(s.matches[0].t1).toEqual(["a", "b"]);
    expect(s.players.find((p) => p.id === "a")?.name).toBe("Andi");
    expect(s.updatedAt).toBe(NOW + 100);
  });

  it("refuses when both were in the same match: that would be one person against themselves", () => {
    const lib = { ...base(), sessions: [night({ players: [{ id: "a", name: "Andi", tier: "A", confirmed: true, host: false }, { id: "a2", name: "Andy", tier: "B", confirmed: true, host: false }, { id: "c", name: "Citra", tier: "C", confirmed: true, host: false }, { id: "d", name: "Dewi", tier: "C", confirmed: true, host: false }], matches: [{ id: "m1", num: 1, courtId: "1", status: "completed" as const, t1: ["a", "a2"] as [string, string], t2: ["c", "d"] as [string, string], s1: 21, s2: 15, startedAt: NOW, endedAt: null, pointsTo: 21, resultMode: "score" as const, madeBy: "app" as const }] })] };
    const result = mergeRegulars(lib, "a", "a2", NOW + 100);
    expect(result).toEqual({ ok: false, reason: "same-match" });
  });

  it("folds two entries of the same night into one player", () => {
    const lib = { ...base(), sessions: [night({ players: [{ id: "a", name: "Andi", tier: "A", confirmed: true, host: false }, { id: "a2", name: "Andy", tier: "B", confirmed: true, host: false }, { id: "c", name: "Citra", tier: "C", confirmed: true, host: false }, { id: "d", name: "Dewi", tier: "C", confirmed: true, host: false }], matches: [] })] };
    const result = mergeRegulars(lib, "a", "a2", NOW + 100);
    expect(result.ok && result.library.sessions[0].players.filter((p) => p.id === "a")).toHaveLength(1);
  });

  it("counts the nights again from the saved sessions after a merge", () => {
    const withNight = (id: string, name: string, at: number) =>
      night({ id: "ps-" + id, endedAt: at, players: [{ id, name, tier: "B", confirmed: true, host: false }, { id: "b", name: "Budi", tier: "B", confirmed: true, host: false }, { id: "c", name: "Citra", tier: "C", confirmed: true, host: false }, { id: "d", name: "Dewi", tier: "C", confirmed: true, host: false }], matches: [{ id: "m" + id, num: 1, courtId: "1", status: "completed", t1: [id, "b"], t2: ["c", "d"], s1: 21, s2: 10, startedAt: at, endedAt: null, pointsTo: 21, resultMode: "score", madeBy: "app" }] });
    const lib = { ...base(), sessions: [withNight("a", "Andi", NOW + 1000), withNight("a2", "Andy", NOW + 5000)] };
    const result = mergeRegulars(lib, "a", "a2", NOW + 9000);
    expect(result.ok && result.library.regulars.find((r) => r.id === "a")).toMatchObject({ nightsPlayed: 2, lastPlayedAt: NOW + 5000 });
  });
});
