import { describe, expect, it } from "vitest";
import type { Player, SessionHistoryEntry } from "../types";
import { addPastSession, addRegular, deleteRegular, emptyLibrary, LIBRARY_VERSION, type Library, type PastSession } from "./library";
import type { CostBook } from "./costs";
import { alignCosts, applyRestore, backupFileName, BACKUP_KIND, buildBackup, migrateSavedState, parseBackup, planRestore, sameNameSwap } from "./libraryImport";
import { makeBlankPlayer } from "./session";

const NOW = 1_798_000_000_000;
const player = (id: string, name: string, level: Player["level"], extra: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, name, level, "ready"), ...extra });
const entry = (id: string, over: Partial<SessionHistoryEntry> = {}): SessionHistoryEntry => ({
  id, name: "Old night", schedule: "Wed", endedAt: new Date(NOW - 86_400_000).toISOString(), completedCount: 9, playersCount: 8, courtsCount: 2,
  topRankings: [{ rank: 1, name: "Andi", wins: 5, losses: 1 }], ...over,
});

describe("first run: the players already on this phone become regulars", () => {
  const saved = {
    players: [
      player("p1", "Andi", "A"),
      player("p2", "Budi", "B", { tierUnconfirmed: true }),
      player("p3", "Citra", "C", { isHost: true, inRankings: false }),
      player("p4", "Eko", "B", { status: "expected" }),
    ],
    history: [entry("s1"), entry("s2", { name: "Older night" })],
  };

  it("keeps their ids, tiers and whether each tier was confirmed", () => {
    const lib = migrateSavedState(emptyLibrary(), saved, NOW);
    expect(lib.regulars.map((r) => [r.id, r.name, r.tier, r.tierConfirmed])).toEqual([
      ["p1", "Andi", "A", true],
      ["p2", "Budi", "B", false],
      ["p3", "Citra", "C", true],
      ["p4", "Eko", "B", true],
    ]);
    expect(lib.regulars[2]).toMatchObject({ isHost: true, inRankings: false });
  });

  it("turns old history items into past sessions marked summary only, without matches", () => {
    const lib = migrateSavedState(emptyLibrary(), saved, NOW);
    expect(lib.sessions).toHaveLength(2);
    expect(lib.sessions[0]).toMatchObject({ kind: "summary", savedFrom: "legacy", name: "Old night", sessionId: null, matches: [], players: [], deletedAt: null });
    expect(lib.sessions[0].summary).toMatchObject({ completedCount: 9, playersCount: 8, courtsCount: 2 });
    expect(lib.sessions[0].endedAt).toBe(NOW - 86_400_000);
  });

  it("can run twice without adding anyone twice", () => {
    const once = migrateSavedState(emptyLibrary(), saved, NOW);
    const twice = migrateSavedState(once, saved, NOW + 1000);
    expect(twice.regulars).toHaveLength(4);
    expect(twice.sessions).toHaveLength(2);
  });

  it("does nothing when there is nothing saved", () => {
    expect(migrateSavedState(emptyLibrary(), null, NOW)).toEqual(emptyLibrary());
    expect(migrateSavedState(emptyLibrary(), { players: [], history: [] }, NOW)).toEqual(emptyLibrary());
  });

  it("skips a player whose name is already a regular", () => {
    const lib = addRegular(emptyLibrary(), { id: "r9", name: "andi", tier: "B", tierConfirmed: true }, NOW);
    const out = migrateSavedState(lib, { players: [player("p1", "Andi", "A")] }, NOW);
    expect(out.regulars).toHaveLength(1);
    expect(out.regulars[0].id).toBe("r9");
  });
});

const night = (id: string, over: Partial<PastSession> = {}): PastSession => ({
  id, sessionId: "s-" + id, name: "Night " + id, schedule: "", startedAt: NOW, endedAt: NOW + 1000, resultMode: "score", pointsTo: 21, courts: [],
  players: [{ id: "a", name: "Andi", tier: "A", confirmed: true, host: false }, { id: "b", name: "Budi", tier: "B", confirmed: true, host: false }],
  matches: [], kind: "full", savedFrom: "new", updatedAt: NOW, deletedAt: null, ...over,
});

describe("backup file", () => {
  const lib = (): Library => addPastSession(addRegular(addRegular(emptyLibrary(), { id: "a", name: "Andi", tier: "A", tierConfirmed: true }, NOW), { id: "b", name: "Budi", tier: "B", tierConfirmed: false }, NOW), night("n1"));

  it("is one JSON file that says what it is", () => {
    const text = buildBackup(lib(), NOW);
    const parsed = JSON.parse(text);
    expect(parsed).toMatchObject({ kind: BACKUP_KIND, version: LIBRARY_VERSION, exportedAt: NOW });
    expect(parsed.library.regulars).toHaveLength(2);
    expect(backupFileName(NOW)).toMatch(/^gobadmin-backup-\d{4}-\d{2}-\d{2}\.json$/);
  });

  it("reads back what it wrote", () => {
    const parsed = parseBackup(buildBackup(lib(), NOW));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.library.regulars.map((r) => r.id).sort()).toEqual(["a", "b"]);
  });

  it("refuses text that is not JSON, JSON that is not a backup, and a backup from a newer app", () => {
    expect(parseBackup("{nope")).toEqual({ ok: false, reason: "not-json" });
    expect(parseBackup('{"hello":1}')).toEqual({ ok: false, reason: "not-backup" });
    expect(parseBackup(JSON.stringify({ kind: BACKUP_KIND, version: 99, library: {} }))).toEqual({ ok: false, reason: "newer" });
    expect(parseBackup(JSON.stringify({ kind: BACKUP_KIND, version: 1, library: { regulars: 3 } }))).toEqual({ ok: false, reason: "not-backup" });
  });

  it("counts items it can't read instead of failing the whole file", () => {
    const raw = JSON.parse(buildBackup(lib(), NOW));
    raw.library.regulars.push({ id: "x", name: 5 });
    const parsed = parseBackup(JSON.stringify(raw));
    expect(parsed.ok && parsed.skipped).toBe(1);
  });
});

describe("restoring from a backup", () => {
  const mine = () => addPastSession(addRegular(addRegular(emptyLibrary(), { id: "a", name: "Andi", tier: "A", tierConfirmed: true }, NOW), { id: "b", name: "Budi", tier: "B", tierConfirmed: true }, NOW), night("n1"));

  it("shows what will change before anything does", () => {
    const incoming = addPastSession(addRegular(addRegular(emptyLibrary(), { id: "b", name: "Budi", tier: "A", tierConfirmed: true }, NOW + 50), { id: "c", name: "Citra", tier: "C", tierConfirmed: false }, NOW), night("n2"));
    const plan = planRestore(mine(), incoming);
    expect(plan.regulars).toEqual({ added: 1, updated: 1, removed: 0, sameByName: 0 });
    expect(plan.sessions).toEqual({ added: 1, updated: 0, removed: 0 });
  });

  it("merges without duplicates: same ids once, and the same person under another id by name", () => {
    const incoming = addPastSession(
      addRegular(addRegular(emptyLibrary(), { id: "a", name: "Andi", tier: "A", tierConfirmed: true }, NOW), { id: "zz", name: "  budi ", tier: "B", tierConfirmed: true }, NOW),
      night("n1"),
    );
    const out = applyRestore(mine(), incoming);
    expect(out.regulars.filter((r) => r.deletedAt === null)).toHaveLength(2);
    expect(out.sessions).toHaveLength(1);
  });

  it("points the restored nights at the person already here when it matched by name", () => {
    const theirs = night("n2", { players: [{ id: "zz", name: "Budi", tier: "B", confirmed: true, host: false }, { id: "c", name: "Citra", tier: "C", confirmed: true, host: false }], matches: [{ id: "m1", num: 1, courtId: "1", status: "completed", t1: ["zz", "c"], t2: ["zz2", "c2"], s1: 21, s2: 10, startedAt: NOW, endedAt: null, pointsTo: 21, resultMode: "score", madeBy: "app" }] });
    const incoming = addPastSession(addRegular(addRegular(emptyLibrary(), { id: "zz", name: "Budi", tier: "B", tierConfirmed: true }, NOW), { id: "c", name: "Citra", tier: "C", tierConfirmed: true }, NOW), theirs);
    const out = applyRestore(mine(), incoming);
    const restored = out.sessions.find((s) => s.id === "n2")!;
    expect(restored.players.map((p) => p.id).sort()).toEqual(["b", "c"]);
    expect(restored.matches[0].t1).toEqual(["b", "c"]);
  });

  it("does not bring back a regular deleted since the backup was made", () => {
    const backup = emptyLibrary();
    const withBudi = addRegular(backup, { id: "b", name: "Budi", tier: "B", tierConfirmed: true }, NOW);
    const current = deleteRegular(withBudi, "b", NOW + 100);
    const out = applyRestore(current, withBudi);
    expect(out.regulars.find((r) => r.id === "b")?.deletedAt).toBe(NOW + 100);
  });

  it("works out nights played again after restoring", () => {
    const played = night("n3", { matches: [{ id: "m1", num: 1, courtId: "1", status: "completed", t1: ["a", "b"], t2: ["a2", "b2"], s1: 21, s2: 5, startedAt: NOW, endedAt: null, pointsTo: 21, resultMode: "score", madeBy: "app" }] });
    const out = applyRestore(mine(), addPastSession(emptyLibrary(), played));
    expect(out.regulars.find((r) => r.id === "a")).toMatchObject({ nightsPlayed: 1, lastPlayedAt: NOW + 1000 });
  });
});

describe("costs in a backup", () => {
  const book = (paid: number | null): CostBook => ({
    n1: {
      details: { nightId: "n1", mode: "fixed", court: 0, shuttle: 0, other: 0, price: 30000, paymentNote: "Bank 123", clearedAt: 0, updatedAt: NOW },
      people: { zz: { id: "zz", name: "Budi", included: true, custom: null, paid, updatedAt: NOW } },
    },
  });
  const lib = (): Library => addRegular(emptyLibrary(), { id: "b", name: "Budi", tier: "B", tierConfirmed: true }, NOW);

  it("carries the costs at the top of the file, and the library version stays the same", () => {
    const parsed = JSON.parse(buildBackup(lib(), NOW, book(30000)));
    expect(parsed.version).toBe(LIBRARY_VERSION);
    expect(parsed.costs.n1.people.zz.paid).toBe(30000);
  });
  it("has no costs key when there are none, so the file is the one older versions make", () => {
    expect("costs" in JSON.parse(buildBackup(lib(), NOW))).toBe(false);
    expect("costs" in JSON.parse(buildBackup(lib(), NOW, {}))).toBe(false);
  });
  it("reads the costs back, and a file from before costs has none", () => {
    const parsed = parseBackup(buildBackup(lib(), NOW, book(30000)));
    expect(parsed.ok && parsed.costs.n1.people.zz.paid).toBe(30000);
    const old = parseBackup(buildBackup(lib(), NOW));
    expect(old.ok && old.costs).toEqual({});
  });
  it("leaves out costs that don't look right instead of refusing the file", () => {
    const raw = JSON.parse(buildBackup(lib(), NOW, book(30000)));
    raw.costs.junk = "text";
    raw.costs.n1.people.bad = { id: 5 };
    const parsed = parseBackup(JSON.stringify(raw));
    expect(parsed.ok && Object.keys(parsed.costs)).toEqual(["n1"]);
    expect(parsed.ok && Object.keys(parsed.costs.n1.people)).toEqual(["zz"]);
  });
});

describe("the same person under another id", () => {
  const mine = () => addRegular(addRegular(emptyLibrary(), { id: "a", name: "Andi", tier: "A", tierConfirmed: true }, NOW), { id: "b", name: "Budi", tier: "B", tierConfirmed: true }, NOW);
  const theirs = () => addRegular(addRegular(emptyLibrary(), { id: "a", name: "Andi", tier: "A", tierConfirmed: true }, NOW), { id: "zz", name: "  budi ", tier: "B", tierConfirmed: true }, NOW);

  it("sameNameSwap points a backup's person at the one already here", () => {
    expect([...sameNameSwap(mine(), theirs())]).toEqual([["zz", { id: "b", name: "Budi" }]]);
  });
  it("leaves out someone who is here under the same id, and two of one name who played in one match", () => {
    expect(sameNameSwap(mine(), mine()).size).toBe(0);
    const together = addPastSession(theirs(), night("n2", { players: [], matches: [{ id: "m1", num: 1, courtId: "1", status: "completed", t1: ["zz", "a"], t2: ["b", "c"], s1: 21, s2: 10, startedAt: NOW, endedAt: null, pointsTo: 21, resultMode: "score", madeBy: "app" }] }));
    expect(sameNameSwap(mine(), together).size).toBe(0);
  });
  it("alignCosts gives the costs of that person to the one here, with their name, and keeps the rest", () => {
    const costs: CostBook = {
      n1: {
        details: { nightId: "n1", mode: "split", court: 0, shuttle: 0, other: 0, price: 0, paymentNote: "", clearedAt: 0, updatedAt: NOW },
        people: {
          zz: { id: "zz", name: "budi", included: true, custom: null, paid: 30000, updatedAt: NOW },
          a: { id: "a", name: "Andi", included: true, custom: 0, paid: null, updatedAt: NOW },
        },
      },
    };
    const out = alignCosts(costs, sameNameSwap(mine(), theirs()));
    expect(Object.keys(out.n1.people).sort()).toEqual(["a", "b"]);
    expect(out.n1.people.b).toMatchObject({ id: "b", name: "Budi", paid: 30000 });
    expect(out.n1.people.a.custom).toBe(0);
  });
  it("alignCosts returns the same book when nobody is swapped", () => {
    const costs: CostBook = { n1: { details: { nightId: "n1", mode: "split", court: 0, shuttle: 0, other: 0, price: 0, paymentNote: "", clearedAt: 0, updatedAt: NOW }, people: {} } };
    expect(alignCosts(costs, new Map())).toBe(costs);
  });
});
