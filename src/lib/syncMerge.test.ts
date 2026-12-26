import { describe, expect, it } from "vitest";
import type { Match, Player } from "../types";
import type { PersistedState } from "./persistence";
import { makeBlankPlayer } from "./session";
import { mergeSessions, sameSync } from "./syncMerge";

const T0 = 1_798_000_000_000;
const player = (id: string, name: string, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, name, "B", "ready"), ...over });
const match = (n: number, courtId: string, over: Partial<Match> = {}): Match => ({
  id: "m" + (T0 + n * 1000),
  round: 0,
  num: n,
  courtId,
  status: "in_progress",
  t1: ["a", "b"],
  t2: ["c", "d"],
  s1: 0,
  s2: 0,
  elapsedAtTick0: 0,
  ...over,
});
const doc = (over: Partial<PersistedState> = {}): PersistedState => ({
  players: ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => player(id, id.toUpperCase())),
  matches: [],
  courts: [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }],
  completedCount: 0,
  totalEstimate: 0,
  sessionName: "Night",
  sessionSchedule: "",
  sessionEnded: false,
  sessionResultMode: "score",
  requestedPairs: [],
  history: [],
  photoReminderShown: false,
  queue: [],
  planAhead: true,
  ...over,
});

describe("mergeSessions", () => {
  it("takes whichever side changed when only one did", () => {
    const base = doc();
    const mine = doc({ sessionName: "Mine" });
    expect(mergeSessions(base, mine, base).merged.sessionName).toBe("Mine");
    expect(mergeSessions(base, base, mine).merged.sessionName).toBe("Mine");
  });

  it("keeps a match started on one device and a result saved on the other", () => {
    const live1 = match(1, "1");
    const base = doc({ matches: [live1] });
    const mine = doc({ matches: [{ ...live1, status: "completed", s1: 21, s2: 17 }], completedCount: 1 }); // the umpire saved Court 1
    const theirs = doc({ matches: [live1, match(2, "2", { t1: ["e", "f"], t2: ["g", "h"] })] }); // the host started Court 2
    const { merged } = mergeSessions(base, mine, theirs);
    expect(merged.matches.map((m) => `${m.num}:${m.courtId}:${m.status}:${m.s1}-${m.s2}`)).toEqual(["1:1:completed:21-17", "2:2:in_progress:0-0"]);
    expect(merged.completedCount).toBe(1);
  });

  it("keeps both new matches when two devices each start one, numbering them apart", () => {
    const base = doc();
    const mine = doc({ matches: [match(1, "2", { id: "m" + (T0 + 5000), t1: ["e", "f"], t2: ["g", "h"] })] });
    const theirs = doc({ matches: [match(1, "1")] });
    const { merged } = mergeSessions(base, mine, theirs);
    expect(merged.matches.map((m) => `${m.num}:${m.courtId}`)).toEqual(["1:1", "2:2"]);
  });

  it("prefers the finished version when both devices changed the same match", () => {
    const live = match(1, "1");
    const base = doc({ matches: [live] });
    const mine = doc({ matches: [{ ...live, s1: 5, s2: 3 }] });
    const theirs = doc({ matches: [{ ...live, status: "completed", s1: 21, s2: 15 }], completedCount: 1 });
    expect(mergeSessions(base, mine, theirs).merged.matches[0]).toMatchObject({ status: "completed", s1: 21, s2: 15 });
  });

  it("keeps a match one device scored even if the other deleted it, but deletes an untouched one", () => {
    const live = match(1, "1");
    const base = doc({ matches: [live] });
    const deleted = doc({ matches: [] });
    expect(mergeSessions(base, deleted, base).merged.matches).toEqual([]);
    const scored = doc({ matches: [{ ...live, status: "completed", s1: 21, s2: 9 }] });
    expect(mergeSessions(base, deleted, scored).merged.matches).toHaveLength(1);
  });

  it("drops the later of two live matches that ended up on the same court, and says so", () => {
    const base = doc();
    const mine = doc({ matches: [match(1, "1", { id: "m" + (T0 + 9000), t1: ["e", "f"], t2: ["g", "h"] })] });
    const theirs = doc({ matches: [match(1, "1")] });
    const { merged, dropped } = mergeSessions(base, mine, theirs);
    expect(merged.matches.map((m) => m.id)).toEqual(["m" + (T0 + 1000)]);
    expect(dropped.map((m) => m.id)).toEqual(["m" + (T0 + 9000)]);
  });

  it("drops the later of two live matches that share a player", () => {
    const base = doc();
    const mine = doc({ matches: [match(1, "2", { id: "m" + (T0 + 9000), t1: ["a", "f"], t2: ["g", "h"] })] });
    const theirs = doc({ matches: [match(1, "1")] });
    expect(mergeSessions(base, mine, theirs).dropped).toHaveLength(1);
  });

  it("merges player changes field by field, and keeps players added on either side", () => {
    const base = doc();
    const mine = doc({ players: [...doc().players.map((p) => (p.id === "a" ? { ...p, status: "paused" as const, pauseReason: "rest" as const } : p)), player("x", "Xena")] });
    const theirs = doc({ players: [...doc().players.map((p) => (p.id === "a" ? { ...p, level: "A" as const } : p)), player("y", "Yogi")] });
    const { merged } = mergeSessions(base, mine, theirs);
    const a = merged.players.find((p) => p.id === "a")!;
    expect([a.status, a.pauseReason, a.level]).toEqual(["paused", "rest", "A"]);
    expect(merged.players.map((p) => p.name)).toEqual(expect.arrayContaining(["Xena", "Yogi"]));
    expect(merged.players).toHaveLength(10);
  });

  it("counts the finished matches in the merged list", () => {
    const base = doc();
    const mine = doc({ matches: [match(1, "1", { status: "completed", s1: 21, s2: 9 })], completedCount: 1 });
    const theirs = doc({ matches: [match(2, "2", { status: "completed", s1: 21, s2: 7, t1: ["e", "f"], t2: ["g", "h"] })], completedCount: 1 });
    expect(mergeSessions(base, mine, theirs).merged.completedCount).toBe(2);
  });

  it("changes nothing when a device's own save comes back to it (merging is idempotent)", () => {
    const base = doc();
    const mine = doc({ sessionName: "Mine", matches: [match(1, "1", { status: "completed", s1: 21, s2: 9 })], completedCount: 1, requestedPairs: [["a", "b"]] });
    const once = mergeSessions(base, mine, mine).merged;
    expect(sameSync(once, mine)).toBe(true);
    expect(sameSync(mergeSessions(base, once, mine).merged, mine)).toBe(true);
  });

  it("merges partner requests as a set: additions from both, removals from both", () => {
    const base = doc({ requestedPairs: [["a", "b"], ["c", "d"]] });
    const mine = doc({ requestedPairs: [["a", "b"], ["e", "f"]] }); // removed c+d, added e+f
    const theirs = doc({ requestedPairs: [["c", "d"], ["b", "a"], ["g", "h"]] }); // added g+h (a+b written the other way round)
    const pairs = mergeSessions(base, mine, theirs).merged.requestedPairs.map((p) => [...p].sort().join("+")).sort();
    expect(pairs).toEqual(["a+b", "e+f", "g+h"]);
  });

  it("no longer carries the old history list: it lives in the phone's library, not in a shared session", () => {
    const h = (id: string) => ({ id, name: id, schedule: "", endedAt: "", completedCount: 0, playersCount: 0, courtsCount: 0, topRankings: [] });
    const merged = mergeSessions(doc(), doc({ history: [h("s1")] }), doc({ history: [h("s2")] })).merged;
    expect(merged).not.toHaveProperty("history");
    // and a copy that still has one counts as the same session as one without
    expect(sameSync(doc({ history: [h("s1")] }), doc())).toBe(true);
  });

  it("with no common copy, keeps everything from both sides and the other side's settings", () => {
    const mine = doc({ sessionName: "Mine", matches: [match(1, "1")] });
    const theirs = doc({ sessionName: "Theirs", matches: [match(2, "2", { t1: ["e", "f"], t2: ["g", "h"] })] });
    const { merged } = mergeSessions(null, mine, theirs);
    expect(merged.sessionName).toBe("Theirs");
    expect(merged.matches).toHaveLength(2);
  });
});

describe("sameSync", () => {
  it("ignores key order, Firebase dropping empty lists, and live points on a match in progress", () => {
    const local = doc({ matches: [match(1, "1", { s1: 7, s2: 5 })] });
    const fromFirebase = JSON.parse(JSON.stringify({ ...local, requestedPairs: undefined, history: undefined, queue: undefined, matches: [{ ...local.matches[0], s1: 0, s2: 0 }] }));
    expect(sameSync(local, fromFirebase)).toBe(true);
    expect(sameSync(local, doc())).toBe(false);
  });
});
