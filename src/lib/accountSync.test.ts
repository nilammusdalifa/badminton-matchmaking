import { describe, expect, it } from "vitest";
import { addPastSession, addRegular, deletePastSession, deleteRegular, emptyLibrary, mergeLibraries, mergeRegulars, type Library, type PastSession } from "./library";
import {
  DELETED_KEEP_MS,
  reconcile,
  dedupeByName,
  itemsToUpload,
  parseRemoteLibrary,
  purgeDeleted,
  recentlyDeleted,
  restoreDeleted,
  safeKey,
  serializeForRemote,
} from "./accountSync";

// Sync with the owner's account: both copies end up the same, nothing is duplicated or lost, a delete stays deleted.
const NOW = 1_798_000_000_000;
const DAY = 86_400_000;

const night = (id: string, over: Partial<PastSession> = {}): PastSession => ({
  id, sessionId: "s-" + id, name: "Night " + id, schedule: "", startedAt: NOW, endedAt: NOW + 1000, resultMode: "score", pointsTo: 21, courts: [{ id: "1", name: "Court 1" }],
  players: [{ id: "a", name: "Andi", tier: "A", confirmed: true, host: false }, { id: "b", name: "Budi", tier: "B", confirmed: true, host: false }],
  matches: [{ id: "m1", num: 1, courtId: "1", status: "completed", t1: ["a", "b"], t2: ["c", "d"], s1: 21, s2: 10, startedAt: NOW, endedAt: null, pointsTo: 21, resultMode: "score", madeBy: "app" }],
  kind: "full", savedFrom: "new", updatedAt: NOW, deletedAt: null, ...over,
});
const lib = (build: (l: Library) => Library) => build(emptyLibrary());

describe("what Firebase stores", () => {
  it("drops nulls and empty lists, so reading it back needs defaults", () => {
    const sent = serializeForRemote(night("n1", { matches: [], players: [] }));
    expect(sent).not.toHaveProperty("deletedAt");
    expect(JSON.stringify(sent)).not.toContain("null");
  });

  it("reads items back whole, including a night with no players or matches (Firebase keeps no empty list)", () => {
    const original = night("n1", { matches: [], players: [], courts: [] });
    const remote = JSON.parse(JSON.stringify(serializeForRemote(original)));
    delete remote.players;
    delete remote.matches;
    delete remote.courts;
    const parsed = parseRemoteLibrary({}, { n1: remote });
    expect(parsed.sessions).toEqual([original]);
  });

  it("reads regulars back whole", () => {
    const l = lib((x) => addRegular(x, { id: "r1", name: "Andi", tier: "A", tierConfirmed: true, isHost: true }, NOW));
    const remote = JSON.parse(JSON.stringify(serializeForRemote(l.regulars[0])));
    expect(parseRemoteLibrary({ r1: remote }, {}).regulars).toEqual(l.regulars);
  });

  it("leaves out an item it can't read instead of failing the whole read", () => {
    const out = parseRemoteLibrary({ bad: { id: "bad", name: 5 }, ok: serializeForRemote(addRegular(emptyLibrary(), { id: "ok", name: "Andi", tier: "A", tierConfirmed: true }, NOW).regulars[0]) }, null);
    expect(out.regulars.map((r) => r.id)).toEqual(["ok"]);
  });

  it("keeps every id usable as a Firebase key", () => {
    expect(safeKey("r1abc-2_X")).toBe("r1abc-2_X");
    for (const odd of ["a.b", "a/b", "a$b", "a#b", "a[b]", "é"]) expect(safeKey(odd)).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(safeKey("a.b")).not.toBe(safeKey("a_b"));
  });
});

describe("what to send", () => {
  const a = lib((x) => addRegular(addRegular(x, { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW), { id: "r2", name: "Budi", tier: "B", tierConfirmed: true }, NOW));

  it("is nothing when the account already has everything", () => {
    expect(itemsToUpload(a, a)).toEqual({ regulars: [], sessions: [] });
  });

  it("is what the account lacks or has older", () => {
    const remote = lib((x) => addRegular(x, { id: "r1", name: "Andy", tier: "A", tierConfirmed: true }, NOW - 5));
    const up = itemsToUpload(a, remote);
    expect(up.regulars.map((r) => r.id).sort()).toEqual(["r1", "r2"]);
  });

  it("never sends an item the account has newer", () => {
    const remote = lib((x) => addRegular(x, { id: "r1", name: "Andi W", tier: "A", tierConfirmed: true }, NOW + 50));
    expect(itemsToUpload(a, remote).regulars.map((r) => r.id)).toEqual(["r2"]);
  });

  it("does not count nights played or last played as a change (they are counted from the nights on each phone)", () => {
    const withStats = { ...a, regulars: a.regulars.map((r) => ({ ...r, nightsPlayed: 9, lastPlayedAt: NOW })) };
    expect(itemsToUpload(withStats, a)).toEqual({ regulars: [], sessions: [] });
  });

  it("sends a delete", () => {
    const deleted = deleteRegular(a, "r1", NOW + 10);
    expect(itemsToUpload(deleted, a).regulars.map((r) => [r.id, r.deletedAt])).toEqual([["r1", NOW + 10]]);
  });

  it("sends nights too", () => {
    const withNight = addPastSession(a, night("n1"));
    expect(itemsToUpload(withNight, a).sessions.map((s) => s.id)).toEqual(["n1"]);
  });
});

describe("first sign-in with data on both phones", () => {
  it("keeps everything from both, once", () => {
    const phoneA = lib((x) => addPastSession(addRegular(x, { id: "ra1", name: "Andi", tier: "A", tierConfirmed: true }, NOW), night("na")));
    const phoneB = lib((x) => addPastSession(addRegular(x, { id: "rb1", name: "Citra", tier: "C", tierConfirmed: false }, NOW), night("nb")));
    const merged = dedupeByName(mergeLibraries(phoneA, phoneB), NOW + 1);
    expect(merged.regulars.filter((r) => r.deletedAt === null).map((r) => r.name).sort()).toEqual(["Andi", "Citra"]);
    expect(merged.sessions.map((s) => s.id).sort()).toEqual(["na", "nb"]);
  });

  it("makes one person of the same name entered on both phones, in their nights too, the same way on every phone", () => {
    const phoneA = lib((x) => addPastSession(addRegular(x, { id: "ra1", name: "Andi", tier: "A", tierConfirmed: true }, NOW - 100), night("na", { players: [{ id: "ra1", name: "Andi", tier: "A", confirmed: true, host: false }], matches: [{ id: "m", num: 1, courtId: "1", status: "completed", t1: ["ra1", "x"], t2: ["y", "z"], s1: 21, s2: 5, startedAt: NOW, endedAt: null, pointsTo: 21, resultMode: "score", madeBy: "app" }] })));
    const phoneB = lib((x) => addRegular(x, { id: "rb1", name: " andi ", tier: "B", tierConfirmed: false }, NOW - 50));
    const one = dedupeByName(mergeLibraries(phoneA, phoneB), NOW + 1);
    const other = dedupeByName(mergeLibraries(phoneB, phoneA), NOW + 1);
    const alive = (l: Library) => l.regulars.filter((r) => r.deletedAt === null);
    expect(alive(one)).toHaveLength(1);
    expect(alive(one)[0].id).toBe("ra1"); // the one entered first stays
    expect(alive(other).map((r) => r.id)).toEqual(["ra1"]);
    expect(one.regulars.find((r) => r.id === "rb1")).toMatchObject({ deletedAt: NOW + 1, mergedInto: "ra1" });
    expect(one.sessions[0].players.map((p) => p.id)).toEqual(["ra1"]);
  });

  it("prefers the one playing tonight, so the live session never loses its player", () => {
    const l = lib((x) => addRegular(addRegular(x, { id: "r-old", name: "Andi", tier: "A", tierConfirmed: true }, NOW - 100), { id: "r-tonight", name: "Andi", tier: "B", tierConfirmed: false }, NOW - 10));
    const out = dedupeByName(l, NOW, new Set(["r-tonight"]));
    expect(out.regulars.filter((r) => r.deletedAt === null).map((r) => r.id)).toEqual(["r-tonight"]);
  });

  it("leaves two of the same name alone when they played in one match (they can't be one person)", () => {
    const l = lib((x) => addPastSession(addRegular(addRegular(x, { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW), { id: "r2", name: "Andi", tier: "B", tierConfirmed: true }, NOW + 1), night("n1", { matches: [{ id: "m", num: 1, courtId: "1", status: "completed", t1: ["r1", "r2"], t2: ["y", "z"], s1: 21, s2: 5, startedAt: NOW, endedAt: null, pointsTo: 21, resultMode: "score", madeBy: "app" }] })));
    expect(dedupeByName(l, NOW + 5).regulars.filter((r) => r.deletedAt === null)).toHaveLength(2);
  });

  it("does nothing when nobody shares a name", () => {
    const l = lib((x) => addRegular(x, { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW));
    expect(dedupeByName(l, NOW)).toBe(l);
  });
});

describe("recently deleted", () => {
  const base = lib((x) => addPastSession(addRegular(addRegular(addRegular(x, { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW), { id: "r2", name: "Budi", tier: "B", tierConfirmed: true }, NOW), { id: "r3", name: "Citra", tier: "C", tierConfirmed: true }, NOW), night("n1")));

  it("keeps deleted regulars and nights for 30 days, newest first, and hides a person merged into another", () => {
    let l = deleteRegular(base, "r1", NOW + 1 * DAY);
    l = deleteRegular(l, "r2", NOW + 2 * DAY);
    l = deletePastSession(l, "n1", NOW + 3 * DAY);
    const merged = mergeRegulars(l, "r3", "r2", NOW + 4 * DAY); // r2 was deleted: not mergeable
    expect(merged.ok).toBe(false);
    const list = recentlyDeleted(l, NOW + 5 * DAY);
    expect(list.regulars.map((r) => r.id)).toEqual(["r2", "r1"]);
    expect(list.sessions.map((s) => s.id)).toEqual(["n1"]);
    const fused = { ...l, regulars: l.regulars.map((r) => (r.id === "r2" ? { ...r, mergedInto: "r3" } : r)) };
    expect(recentlyDeleted(fused, NOW + 5 * DAY).regulars.map((r) => r.id)).toEqual(["r1"]);
  });

  it("drops what was deleted more than 30 days ago, and says which", () => {
    const l = deleteRegular(deletePastSession(base, "n1", NOW + 1 * DAY), "r1", NOW + 2 * DAY);
    const out = purgeDeleted(l, NOW + 1 * DAY + DELETED_KEEP_MS + 1);
    expect(out.purged).toEqual({ regulars: [], sessions: ["n1"] });
    expect(out.library.sessions).toEqual([]);
    expect(out.library.regulars.map((r) => r.id).sort()).toEqual(["r1", "r2", "r3"]);
    expect(purgeDeleted(l, NOW + 3 * DAY).purged).toEqual({ regulars: [], sessions: [] });
  });

  it("brings one back, as it was, as the newest change", () => {
    const l = deleteRegular(base, "r1", NOW + DAY);
    const back = restoreDeleted(l, { kind: "regular", id: "r1" }, NOW + 2 * DAY);
    expect(back.ok && back.library.regulars.find((r) => r.id === "r1")).toMatchObject({ deletedAt: null, updatedAt: NOW + 2 * DAY, name: "Andi" });
    const night1 = restoreDeleted(deletePastSession(base, "n1", NOW + DAY), { kind: "session", id: "n1" }, NOW + 2 * DAY);
    expect(night1.ok && night1.library.sessions[0]).toMatchObject({ deletedAt: null, updatedAt: NOW + 2 * DAY });
  });

  it("won't bring someone back under a name another regular has taken since", () => {
    let l = deleteRegular(base, "r1", NOW + DAY);
    l = addRegular(l, { id: "r9", name: "andi", tier: "B", tierConfirmed: true }, NOW + 2 * DAY);
    expect(restoreDeleted(l, { kind: "regular", id: "r1" }, NOW + 3 * DAY)).toEqual({ ok: false, reason: "name-taken" });
  });
});

describe("one round of syncing", () => {
  const remoteOf = (l: Library) => ({ regulars: l.regulars, sessions: l.sessions });

  it("brings in what the account has and sends what it lacks, in one go", () => {
    const phone = lib((x) => addRegular(x, { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW));
    const account = lib((x) => addPastSession(addRegular(x, { id: "r2", name: "Budi", tier: "B", tierConfirmed: true }, NOW), night("n1")));
    const out = reconcile(phone, remoteOf(account), NOW + 1);
    expect(out.library.regulars.map((r) => r.id).sort()).toEqual(["r1", "r2"]);
    expect(out.library.sessions.map((s) => s.id)).toEqual(["n1"]);
    expect(out.upload.regulars.map((r) => r.id)).toEqual(["r1"]);
    expect(out.upload.sessions).toEqual([]);
  });

  it("settles: running it again on its own result has nothing left to do", () => {
    const phone = lib((x) => addRegular(x, { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW));
    const account = lib((x) => addRegular(x, { id: "r2", name: "andi", tier: "B", tierConfirmed: true }, NOW + 5));
    const first = reconcile(phone, remoteOf(account), NOW + 10);
    // the account then holds what was sent
    const sent = { regulars: [...account.regulars.filter((r) => !first.upload.regulars.some((u) => u.id === r.id)), ...first.upload.regulars], sessions: first.upload.sessions };
    const second = reconcile(first.library, sent, NOW + 20);
    expect(second.upload).toEqual({ regulars: [], sessions: [] });
    expect(second.library).toEqual(first.library);
  });

  it("two phones that sync one after the other end with the same library", () => {
    const a = lib((x) => addPastSession(addRegular(x, { id: "ra", name: "Andi", tier: "A", tierConfirmed: true }, NOW), night("na")));
    const b = lib((x) => addPastSession(addRegular(x, { id: "rb", name: "Andi", tier: "B", tierConfirmed: false }, NOW + 5), night("nb")));
    let account = lib((x) => x);
    let phoneA = a;
    let phoneB = b;
    for (let round = 0; round < 3; round++) {
      for (const who of ["a", "b"] as const) {
        const out = reconcile(who === "a" ? phoneA : phoneB, remoteOf(account), NOW + 100 + round);
        if (who === "a") phoneA = out.library;
        else phoneB = out.library;
        const byId = <T extends { id: string }>(old: T[], add: T[]) => [...old.filter((o) => !add.some((n) => n.id === o.id)), ...add];
        account = { ...account, regulars: byId(account.regulars, out.upload.regulars), sessions: byId(account.sessions, out.upload.sessions) };
      }
    }
    const view = (l: Library) => JSON.stringify({ r: l.regulars.map((r) => [r.id, r.deletedAt, r.mergedInto ?? null]).sort(), s: l.sessions.map((s) => s.id).sort() });
    expect(view(phoneA)).toBe(view(phoneB));
    expect(view(phoneA)).toBe(view(account));
    expect(phoneA.regulars.filter((r) => r.deletedAt === null)).toHaveLength(1);
  });

  it("drops what was deleted more than 30 days ago, here and in the account", () => {
    const old = deleteRegular(lib((x) => addRegular(x, { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW)), "r1", NOW + 1);
    const out = reconcile(old, remoteOf(old), NOW + 1 + DELETED_KEEP_MS + 5);
    expect(out.library.regulars).toEqual([]);
    expect(out.remove).toEqual({ regulars: ["r1"], sessions: [] });
  });

  it("does not bring back a regular deleted here while the account still has the old copy", () => {
    const base = lib((x) => addRegular(x, { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW));
    const phone = deleteRegular(base, "r1", NOW + 10);
    const out = reconcile(phone, remoteOf(base), NOW + 20);
    expect(out.library.regulars[0].deletedAt).toBe(NOW + 10);
    expect(out.upload.regulars.map((r) => r.id)).toEqual(["r1"]);
  });
});
