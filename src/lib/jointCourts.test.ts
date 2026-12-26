import { describe, expect, it } from "vitest";
import type { Court, Match, Player, SkillLevel } from "../types";
import { applyAfterMatch, applyMatchStart, bestSplitGap, courtSuggestions, groupCost, makeBlankPlayer, markReady, pairCounts, planQueue, recomputePlayerStats, regroupFours, rotationGames, splitPoints } from "./session";

// Follow-up to the matchmaking audit (design note, "Known exceptions"): with every player free, the first
// court used to take the best four and the second whoever was left. Free courts now share one partition.
const courts: Court[] = [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }];
const NOW = new Date(2026, 11, 25, 19, 30);

/** A night replayed round by round: both courts start together and finish together, as 8 players on 2 courts do. */
function replay(levels: string, rounds: string[]): { players: Player[]; matches: Match[] } {
  let players = [...levels].map((l, i) => markReady(makeBlankPlayer("p" + i, "P" + i, l as SkillLevel, "ready"), 1000));
  let matches: Match[] = [];
  rounds.forEach((round, r) => {
    const added = round.split("|").map((four, c): Match => {
      const ids = four.split(",");
      return { id: `m${r}-${c}`, round: r, num: matches.length + c + 1, courtId: String(c + 1), status: "completed", t1: [ids[0], ids[1]], t2: [ids[2], ids[3]], s1: 21, s2: 10, elapsedAtTick0: 0 };
    });
    for (const m of added) players = applyMatchStart(players, matches, [...m.t1, ...m.t2], true, m.id);
    matches = [...matches, ...added];
    for (const m of added) players = applyAfterMatch(players, m, 2000 + r);
  });
  return { players: recomputePlayerStats(players, matches), matches };
}

// three 8-player nights (3 A or B, 3 A or B, 2 C) after four rounds, found by searching random nights for the next pair of matches having
// a four no split can even out (A+A+A+C style) when picked one court at a time, though two even fours existed. (The first versions of
// these nights came from games where a streak had moved players half a tier; with that gone they were searched for again.)
const NIGHTS: { levels: string; rounds: string[] }[] = [
  { levels: "BCCBAAAB", rounds: ["p4,p6,p3,p0|p5,p7,p2,p1", "p5,p7,p4,p3|p0,p1,p6,p2", "p4,p0,p1,p6|p7,p3,p2,p5", "p5,p3,p1,p0|p7,p4,p2,p6"] },
  { levels: "ACCBAABB", rounds: ["p2,p3,p4,p1|p5,p6,p0,p7", "p7,p1,p3,p5|p4,p0,p2,p6", "p4,p7,p6,p1|p5,p3,p0,p2", "p5,p7,p2,p6|p1,p4,p3,p0"] },
  { levels: "ABCBBACA", rounds: ["p2,p7,p4,p6|p5,p1,p3,p0", "p0,p4,p2,p1|p7,p3,p6,p5", "p2,p7,p6,p1|p3,p0,p4,p5", "p4,p1,p6,p0|p2,p5,p3,p7"] },
];

const fourOf = (item: { team1: readonly string[]; team2: readonly string[] }, players: Player[]) => [...item.team1, ...item.team2].map((id) => players.find((p) => p.id === id)!);

/** Every way of splitting eight players into two fours (35). */
function partitions(players: Player[]): [Player[], Player[]][] {
  const out: [Player[], Player[]][] = [];
  const [first, ...rest] = players;
  for (let a = 0; a < rest.length; a++)
    for (let b = a + 1; b < rest.length; b++)
      for (let c = b + 1; c < rest.length; c++) {
        const one = [first, rest[a], rest[b], rest[c]];
        out.push([one, rest.filter((p) => !one.includes(p))]);
      }
  return out;
}

describe("free courts share one partition", () => {
  for (const night of NIGHTS) {
    const { players, matches } = replay(night.levels, night.rounds);
    const meet = pairCounts(matches).meet;
    const minGames = Math.min(...players.map(rotationGames));
    const cost = (four: Player[]) => groupCost(four, meet, minGames, 1).cost;

    it(`${night.levels}: the plan has no four that no split can even out while a partition without one exists`, () => {
      expect(partitions(players).some(([x, y]) => bestSplitGap(x) <= 1 && bestSplitGap(y) <= 1)).toBe(true);
      const plan = planQueue({ players, matches, courts, requestedPairs: [], existing: [], now: NOW, enabled: true });
      expect(plan).toHaveLength(2);
      for (const item of plan) expect(bestSplitGap(fourOf(item, players))).toBeLessThanOrEqual(1);
    });

    it(`${night.levels}: the plan costs no more than any other partition of the same eight`, () => {
      const plan = planQueue({ players, matches, courts, requestedPairs: [], existing: [], now: NOW, enabled: true });
      const planned = plan.reduce((sum, item) => sum + cost(fourOf(item, players)), 0);
      const best = Math.min(...partitions(players).map(([x, y]) => cost(x) + cost(y)));
      expect(planned).toBeLessThanOrEqual(best);
    });

    it(`${night.levels}: the courts' own offers (no plan) are the same kind of partition`, () => {
      const offers = courtSuggestions(courts, players, matches, [], {}, NOW);
      const planned = Object.values(offers).reduce((sum, s) => sum + cost(s!.four), 0);
      const best = Math.min(...partitions(players).map(([x, y]) => cost(x) + cost(y)));
      expect(planned).toBeLessThanOrEqual(best);
      for (const s of Object.values(offers)) expect(bestSplitGap(s!.four)).toBeLessThanOrEqual(1);
    });
  }
});

const fresh = (levels: string): Player[] => [...levels].map((l, i) => markReady(makeBlankPlayer("p" + i, "P" + i, l as SkillLevel, "ready"), 1000));
const gapOf = (item: { team1: readonly string[]; team2: readonly string[] }, players: Player[]) => {
  const pts = (ids: readonly string[]) => ids.reduce((sum, id) => sum + splitPoints(players.find((p) => p.id === id)!), 0);
  return Math.abs(pts(item.team1) - pts(item.team2));
};

describe("what the shared partition leaves alone", () => {
  it("12 players on 3 courts free together: nobody is left with a four whose teams are 2 points apart", () => {
    // three fours picked one after the other from this roster order leave A+A+A+C style groups for the last court
    const players = fresh("AAAABBBBCCCC");
    const threeCourts: Court[] = [...courts, { id: "3", name: "Court 3" }];
    const plan = planQueue({ players, matches: [], courts: threeCourts, requestedPairs: [], existing: [], now: NOW, enabled: true });
    expect(plan).toHaveLength(3);
    expect(new Set(plan.flatMap((item) => [...item.team1, ...item.team2])).size).toBe(12);
    for (const item of plan) expect(gapOf(item, players)).toBeLessThanOrEqual(1);
  });

  it("a requested pair still plays on one team", () => {
    const players = fresh("AAABBBCC");
    const offers = courtSuggestions(courts, players, [], [["p0", "p7"]], {}, NOW);
    const on = Object.values(offers).find((s) => s!.four.some((p) => p.id === "p0"))!;
    const team = [on!.team1, on!.team2].find((t) => t.some((p) => p.id === "p0"))!;
    expect(team.map((p) => p.id)).toContain("p7");
  });

  it("a Shuffle on one court keeps that court's pick", () => {
    const players = fresh("AAABBBCC");
    const plain = courtSuggestions(courts, players, [], [], {}, NOW);
    const shuffled = courtSuggestions(courts, players, [], [], { "1": 1 }, NOW);
    const ids = (s: (typeof plain)[string]) => s!.four.map((p) => p.id).sort().join();
    // court 1 took the shuffled pick as it stands, so it no longer has the first court's plain pick
    expect(ids(shuffled["1"])).not.toBe(ids(plain["1"]));
  });

  it("only who is on which court changes: the same eight play", () => {
    const { players, matches } = replay(NIGHTS[0].levels, NIGHTS[0].rounds);
    const plan = planQueue({ players, matches, courts, requestedPairs: [], existing: [], now: NOW, enabled: true, hardGames: true });
    expect(new Set(plan.flatMap((item) => [...item.team1, ...item.team2])).size).toBe(8);
  });

  it("more than 12 players (4 courts free) are improved by swaps and never end up costing more", () => {
    // two fours no split can even out (A+A+A+C) among four
    const players = fresh("AAACAAACBBBBBBBB");
    const meet = new Map<string, number>();
    const fours = [players.slice(0, 4), players.slice(4, 8), players.slice(8, 12), players.slice(12)];
    expect(fours.filter((four) => bestSplitGap(four) >= 2)).toHaveLength(2);
    const ctx = { players, matches: [] as Match[], meet, partner: new Map<string, number>() };
    const cost = (all: Player[][]) => all.reduce((sum, four) => sum + groupCost(four, meet, 0, 0).cost, 0);
    const after = regroupFours(fours, ctx, false);
    expect(after).not.toBeNull();
    expect(after!.flat().map((p) => p.id).sort()).toEqual(players.map((p) => p.id).sort());
    expect(after!.every((four) => four.length === 4)).toBe(true);
    expect(cost(after!)).toBeLessThan(cost(fours));
    expect(after!.every((four) => bestSplitGap(four) <= 1)).toBe(true);
  });

  it("a partition that is already the best is left as it is", () => {
    const players = fresh("AABBCCBB");
    const ctx = { players, matches: [] as Match[], meet: new Map<string, number>(), partner: new Map<string, number>() };
    const best = regroupFours([players.slice(0, 4), players.slice(4)], ctx, false);
    const again = best && regroupFours(best, ctx, false);
    expect(again).toBeNull();
  });
});

describe("a run of plan slots is only the courts that start together", () => {
  // 12 players on 3 courts, all free at once after ten matches (a night from the simulator, 2026-12-26). The plan looks further
  // ahead than the three courts free now: its later slots start after a court finishes, so they must not be re-split with the first three.
  const levels: [string, SkillLevel, number, number, number, number, number][] = [
    ["p9", "C", 3, 0, 1, 2, 1790773800000], ["p5", "B", 3, 0, 1, 2, 1790773800000], ["p3", "A", 4, 0, 2, 2, 1790774280000],
    ["p10", "C", 3, 0, 1, 2, 1790773800000], ["p6", "B", 3, 0, 1, 2, 1790773800000], ["p1", "A", 4, 0, 2, 2, 1790774280000],
    ["p7", "B", 3, 0, 1, 2, 1790774280000], ["p8", "C", 4, 0, 2, 2, 1790774280000], ["p0", "A", 3, 0, 1, 2, 1790774280000],
    ["p2", "A", 3, 0, 1, 2, 1790774280000], ["p4", "B", 3, 0, 1, 2, 1790774280000], ["p11", "C", 4, 0, 2, 2, 1790774280000],
  ];
  const players = levels.map(([id, level, games, skipped, consecutiveGames, maxConsecutive, idleSince]) => ({
    ...makeBlankPlayer(id, id.toUpperCase(), level, "ready"), games, skipped, consecutiveGames, maxConsecutive, idleSince,
  }));
  const done = (id: string, courtId: string, t1: string[], t2: string[]): Match => ({ id, round: 0, num: 1, courtId, status: "completed", t1: [t1[0], t1[1]], t2: [t2[0], t2[1]], s1: 21, s2: 10, elapsedAtTick0: 0 });
  const matches: Match[] = [
    done("m1790769600000", "1", ["p3", "p6"], ["p1", "p5"]), done("m1790769600001", "2", ["p9", "p11"], ["p10", "p8"]), done("m1790769600002", "3", ["p0", "p4"], ["p2", "p7"]),
    done("m1790770620003", "1", ["p5", "p10"], ["p6", "p9"]), done("m1790770620004", "2", ["p3", "p11"], ["p1", "p8"]), done("m1790771460005", "2", ["p0", "p7"], ["p2", "p4"]),
    done("m1790771940006", "1", ["p3", "p8"], ["p1", "p11"]), done("m1790772540007", "3", ["p5", "p9"], ["p6", "p10"]), done("m1790773200008", "1", ["p3", "p11"], ["p1", "p8"]),
    done("m1790773260009", "2", ["p0", "p4"], ["p2", "p7"]),
  ];
  const threeCourts: Court[] = ["1", "2", "3"].map((id) => ({ id, name: "Court " + id, closesAt: "21:50" }));
  const now = new Date(1790774280000);

  it("every planned match has four different players", () => {
    const plan = planQueue({ players, matches, courts: threeCourts, requestedPairs: [], existing: [], now, enabled: true, hardGames: true, hardEvery: 2 });
    expect(plan).toHaveLength(3);
    for (const item of plan) expect(new Set([...item.team1, ...item.team2]).size).toBe(4);
  });

  it("the offers for the three courts are twelve different players", () => {
    const plan = planQueue({ players, matches, courts: threeCourts, requestedPairs: [], existing: [], now, enabled: true, hardGames: true, hardEvery: 2 });
    const offers = courtSuggestions(threeCourts, players, matches, [], {}, now, plan, true, 2);
    const ids = Object.values(offers).flatMap((s) => (s ? s.four.map((p) => p.id) : []));
    expect(ids).toHaveLength(12);
    expect(new Set(ids).size).toBe(12);
  });
});
