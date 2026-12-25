import { describe, expect, it } from "vitest";
import type { Court, Match, Player, SkillLevel } from "../types";
import { applyMatchStart, buildSuggestion, courtSuggestions, makeBlankPlayer, offeredElsewhere, pickFour, startsAtSameMoment, typicalMatchMinutes } from "./session";

const playedOnce = (four: string[]) => new Set([[...four].sort().join("|")]);

const LEVELS: SkillLevel[] = ["A", "C", "B", "D", "A", "C", "B", "D", "B", "C"];
const roster = (n: number, levels: SkillLevel[] = LEVELS): Player[] => Array.from({ length: n }, (_, i) => makeBlankPlayer("p" + i, "P" + i, levels[i % levels.length], "ready"));
const match = (id: string, courtId: string, four: string[], status: Match["status"]): Match => ({
  id, round: 0, num: 1, courtId, status, t1: [four[0], four[1]], t2: [four[2], four[3]], s1: status === "completed" ? 21 : 0, s2: status === "completed" ? 15 : 0, elapsedAtTick0: 0,
});
const courts: Court[] = [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }];
const NOW = new Date(2026, 11, 25, 19, 30);
const ids = (ps: Player[]) => ps.map((p) => p.id).sort();

describe("the four another free court is offering keep their games in a row", () => {
  it("the four listed keep them and still count the sit-out; everyone else free starts fresh", () => {
    const players = roster(9).map((p) => ({ ...p, consecutiveGames: 2 }));
    const out = applyMatchStart(players, [], ["p0", "p1", "p2", "p3"], ["p4", "p5", "p6", "p7"]);
    expect(out.slice(0, 4).map((p) => p.consecutiveGames)).toEqual([3, 3, 3, 3]);
    expect(out.slice(4, 8).map((p) => [p.skipped, p.consecutiveGames])).toEqual([[1, 2], [1, 2], [1, 2], [1, 2]]);
    expect([out[8].skipped, out[8].consecutiveGames]).toEqual([1, 0]);
  });

  it("the plan, which doesn't know whom the next slot takes, keeps it for everyone free", () => {
    const out = applyMatchStart(roster(9).map((p) => ({ ...p, consecutiveGames: 2 })), [], ["p0", "p1", "p2", "p3"], true);
    expect(out.slice(4).map((p) => p.consecutiveGames)).toEqual([2, 2, 2, 2, 2]);
  });

  it("with no other court free, whoever sits out starts a fresh streak", () => {
    const out = applyMatchStart(roster(9).map((p) => ({ ...p, consecutiveGames: 2 })), [], ["p0", "p1", "p2", "p3"]);
    expect([out[8].skipped, out[8].consecutiveGames]).toEqual([1, 0]);
  });

  it("only another free court that offers a match (and isn't waiting to mix) counts", () => {
    const sug = courtSuggestions(courts, roster(8), [], [], {}, NOW);
    expect(startsAtSameMoment(sug, "1")).toBe(true);
    expect(startsAtSameMoment({ ...sug, "2": { ...sug["2"]!, waitFor: "1" } }, "1")).toBe(false);
    expect(startsAtSameMoment({ ...sug, "2": null }, "1")).toBe(false);
    expect(offeredElsewhere(sug, "1").sort()).toEqual(sug["2"]!.four.map((p) => p.id).sort());
    expect(offeredElsewhere({ ...sug, "2": { ...sug["2"]!, waitFor: "1" } }, "1")).toEqual([]);
  });
});

/** A match id as the store makes it: "m" + the epoch ms it started at. */
const at = (minutesBeforeNow: number) => "m" + (NOW.getTime() - Math.round(minutesBeforeNow * 60000));
const free = (n: number, since: number) => roster(n).map((p) => ({ ...p, idleSince: NOW.getTime() - since * 60000 }));

describe("wait to mix", () => {
  // Court 1's four just finished together; Court 2 started `ago` minutes ago with the other four
  const pair = (ago: number) => [match("m" + (NOW.getTime() - 40 * 60000), "1", ["p0", "p1", "p2", "p3"], "completed"), match(at(ago), "2", ["p4", "p5", "p6", "p7"], "in_progress")];

  it("a free court whose only choice is the four who just played together waits for a court about to finish", () => {
    const sug = courtSuggestions(courts, free(8, 1), pair(12), [], {}, NOW)["1"]!;
    expect(ids(sug.four)).toEqual(["p0", "p1", "p2", "p3"]);
    expect(sug.waitFor).toBe("2");
  });

  it("not when the other court has a whole match to go: it started 3 seconds ago (QA TC-40)", () => {
    const sug = courtSuggestions(courts, free(8, 1), pair(0.05), [], {}, NOW)["1"]!;
    expect(sug.waitFor).toBeUndefined();
  });

  it("waits only if the other court should finish within 10 minutes of tonight's typical match", () => {
    // 15 minutes until 3 matches count: started 4 min ago -> 11 to go (no), 6 min ago -> 9 to go (yes)
    expect(courtSuggestions(courts, free(8, 1), pair(4), [], {}, NOW)["1"]!.waitFor).toBeUndefined();
    expect(courtSuggestions(courts, free(8, 1), pair(6), [], {}, NOW)["1"]!.waitFor).toBe("2");
    // a match that has run past its usual length is about to end: still worth a short wait
    expect(courtSuggestions(courts, free(8, 1), pair(19), [], {}, NOW)["1"]!.waitFor).toBe("2");
  });

  it("after 10 minutes of waiting the normal Start comes back", () => {
    expect(courtSuggestions(courts, free(8, 9), pair(12), [], {}, NOW)["1"]!.waitFor).toBe("2");
    expect(courtSuggestions(courts, free(8, 11), pair(12), [], {}, NOW)["1"]!.waitFor).toBeUndefined();
  });

  it("no wait once nobody else is playing: then the eight mix", () => {
    const done = pair(12).map((m) => ({ ...m, status: "completed" as const }));
    const sugs = courtSuggestions(courts, free(8, 1), done, [], {}, NOW);
    expect(sugs["1"]!.waitFor).toBeUndefined();
    expect(sugs["2"]!.waitFor).toBeUndefined();
  });

  it("no wait when the four are a new group", () => {
    const sug = courtSuggestions(courts, free(9, 1), pair(12), [], {}, NOW)["1"]!;
    if (ids(sug.four).join() === "p0,p1,p2,p3") expect(sug.waitFor).toBe("2");
    else expect(sug.waitFor).toBeUndefined();
  });

  it("a match whose start isn't known can't be judged, so nobody waits for it", () => {
    const odd = [match("m1", "1", ["p0", "p1", "p2", "p3"], "completed"), match("m2", "2", ["p4", "p5", "p6", "p7"], "in_progress")];
    expect(courtSuggestions(courts, free(8, 1), odd, [], {}, NOW)["1"]!.waitFor).toBeUndefined();
  });
});

describe("tonight's typical match length", () => {
  const start = (minAgo: number) => NOW.getTime() - minAgo * 60000;
  const m = (minAgo: number, courtId = "1") => match("m" + start(minAgo), courtId, ["p0", "p1", "p2", "p3"], "completed");

  it("is 15 minutes until 3 matches count", () => {
    expect(typicalMatchMinutes([])).toBe(15);
    expect(typicalMatchMinutes([m(60), m(40), m(25)])).toBe(15); // 2 gaps (20, 15) only
  });

  it("is the median time between a court's starts once 3 count", () => {
    expect(typicalMatchMinutes([m(100), m(80), m(55), m(30)])).toBe(25); // gaps 20, 25, 25 -> 25
  });

  it("ignores gaps under 5 or over 40 minutes (results entered late, or a court that sat idle)", () => {
    // gaps 40, 40, 20, 20 and 1: the 1 is dropped, the median of the rest is 30; a 41 is dropped too
    expect(typicalMatchMinutes([m(200), m(160), m(120), m(100), m(80), m(79)])).toBe(30);
    expect(typicalMatchMinutes([m(200), m(159), m(139), m(119), m(99)])).toBe(20);
  });

  it("reads each court on its own", () => {
    const ms = [m(90, "1"), m(70, "1"), m(50, "1"), m(85, "2"), m(66, "2"), m(46, "2")];
    expect(typicalMatchMinutes(ms)).toBe(20);
  });
});

describe("hard games when everyone has played two in a row", () => {
  it("eight on two courts, all free and all on a streak: the hard game still comes", () => {
    const levels: SkillLevel[] = ["A", "C", "B", "D", "A", "C", "B", "D"];
    // two mixed rounds played, everyone on 2 in a row, so a hard game is due
    const players = roster(8, levels).map((p) => ({ ...p, consecutiveGames: 2, games: 2 }));
    const matches = [
      match("m1", "1", ["p0", "p1", "p2", "p3"], "completed"),
      match("m2", "2", ["p4", "p5", "p6", "p7"], "completed"),
      match("m3", "1", ["p0", "p5", "p2", "p7"], "completed"),
      match("m4", "2", ["p4", "p1", "p6", "p3"], "completed"),
    ];
    const sug = buildSuggestion(players, matches, [], [], 0, { hardGames: true, openCourts: 2 })!;
    expect(sug.hard).toBe(true);
    expect(ids(sug.four)).toEqual(["p0", "p2", "p4", "p6"]);
  });
});

describe("ten on two courts", () => {
  it("when the rested picks would repeat a group exactly, one player may play a third in a row", () => {
    // free: p0-p3 just finished; p0,p1 had played two in a row, p2,p3 one; p4,p5 waited one match
    const pool = roster(6).map((p, i) => ({ ...p, consecutiveGames: i < 2 ? 2 : i < 4 ? 1 : 0, skipped: i >= 4 ? 1 : 0, games: 3 }));
    // p2,p3,p4,p5 have already played together twice as this exact four
    const meet = new Map<string, number>();
    const four = ["p2", "p3", "p4", "p5"];
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) meet.set([four[i], four[j]].sort().join("|"), 2);
    const picked = pickFour(pool, meet, 0, false, 0, { played: playedOnce(four) })!;
    expect(ids(picked)).not.toEqual(four);
    expect(picked.filter((p) => p.consecutiveGames >= 2)).toHaveLength(1);
    // the two who waited still play
    expect(ids(picked)).toEqual(expect.arrayContaining(["p4", "p5"]));
  });

  it("never a fourth in a row, and a third only once a night each", () => {
    const pool = roster(6).map((p, i) => ({ ...p, consecutiveGames: i < 2 ? 2 : i < 4 ? 1 : 0, skipped: i >= 4 ? 1 : 0, games: 3, maxConsecutive: i < 2 ? 3 : 2 }));
    const meet = new Map<string, number>();
    const four = ["p2", "p3", "p4", "p5"];
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) meet.set([four[i], four[j]].sort().join("|"), 2);
    expect(ids(pickFour(pool, meet, 0, false, 0, { played: playedOnce(four) })!)).toEqual(four);
  });
});

describe("wait to mix with too few players", () => {
  it("a court with no suggestion is left alone", () => {
    const matches = [match("m1", "1", ["p0", "p1", "p2", "p3"], "in_progress")];
    expect(courtSuggestions(courts, roster(6), matches, [], {}, NOW)["2"]).toBeNull();
  });
});
