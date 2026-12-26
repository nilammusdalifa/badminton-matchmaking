import { describe, expect, it } from "vitest";
import type { Match, Player, SkillLevel } from "../types";
import { applyAfterMatch, applyMatchStart, buildSuggestion, makeBlankPlayer, markReady, recomputePlayerStats } from "./session";

// Players meet different people: after a group has played, the next match mixes players from the groups that played before
// (a/b/c/d, then e/f/g/h, then a/d with b/f), even if someone plays twice in a row to do it. It used to hand the same four
// the court again as soon as they had waited longest (a/b/c/d, e/f/g/h, a/b/c/d), hard and lower matches included.
function playRounds(levels: string, fours: string[]): { players: Player[]; matches: Match[] } {
  let players = [...levels].map((l, i) => markReady(makeBlankPlayer("p" + i, "P" + i, l as SkillLevel, "ready"), 1000));
  let matches: Match[] = [];
  fours.forEach((four, r) => {
    const ids = four.split(",");
    const m: Match = { id: "m" + (1_800_000_000_000 + r * 900_000), round: r, num: r + 1, courtId: "1", status: "completed", t1: [ids[0], ids[1]], t2: [ids[2], ids[3]], s1: 21, s2: 15, elapsedAtTick0: 0 };
    players = applyMatchStart(players, matches, ids, false, m.id);
    matches = [...matches, m];
    players = applyAfterMatch(players, m, 2000 + r);
  });
  return { players: recomputePlayerStats(players, matches), matches };
}
const idsOf = (s: { four: Player[] }) => s.four.map((p) => p.id).sort();

describe("the next group mixes the groups that played before", () => {
  it("8 players on one court: after abcd and efgh the next four is neither of them", () => {
    const { players, matches } = playRounds("AABBCCDD", ["p0,p1,p2,p3", "p4,p5,p6,p7"]);
    const four = idsOf(buildSuggestion(players, matches, [], [], 0, { singleCourt: true })!);
    expect(four).not.toEqual(["p0", "p1", "p2", "p3"]);
    expect(four).not.toEqual(["p4", "p5", "p6", "p7"]);
    expect(four.some((id) => ["p0", "p1", "p2", "p3"].includes(id))).toBe(true);
    expect(four.some((id) => ["p4", "p5", "p6", "p7"].includes(id))).toBe(true);
  });

  it("the same with hard matches on", () => {
    const { players, matches } = playRounds("AABBCCDD", ["p0,p1,p2,p3", "p4,p5,p6,p7"]);
    const four = idsOf(buildSuggestion(players, matches, [], [], 0, { singleCourt: true, hardGames: true, hardEvery: 2 })!);
    expect(four).not.toEqual(["p0", "p1", "p2", "p3"]);
    expect(four).not.toEqual(["p4", "p5", "p6", "p7"]);
  });

  it("a hard match is not the same four as the last one when another four of upper players exists", () => {
    // p0..p4 are A or B: a hard match took p0..p3, then a mixed match with p4 and the lower players
    const { players, matches } = playRounds("AABBBCCD", ["p0,p1,p2,p3", "p4,p5,p6,p7"]);
    const sug = buildSuggestion(players, matches, [], [], 0, { singleCourt: true, hardGames: true, hardEvery: 2 })!;
    if (sug.hard) {
      expect(idsOf(sug)).not.toEqual(["p0", "p1", "p2", "p3"]);
      expect(idsOf(sug)).toContain("p4");
    } else {
      expect(idsOf(sug)).not.toEqual(["p0", "p1", "p2", "p3"]);
    }
  });

  it("a hard match with exactly four upper players is still the only four, and not forced when they have just played", () => {
    // only four are A/B, so a hard match could only be those four again: the next match is a mixed one
    const { players, matches } = playRounds("AABBCCDD", ["p0,p1,p2,p3", "p4,p5,p6,p7"]);
    const sug = buildSuggestion(players, matches, [], [], 0, { singleCourt: true, hardGames: true, hardEvery: 1 })!;
    expect(idsOf(sug)).not.toEqual(["p0", "p1", "p2", "p3"]);
  });

  it("when only one four is possible it is still played (nothing else is left to pick)", () => {
    const { players, matches } = playRounds("AABB", ["p0,p1,p2,p3"]);
    const sug = buildSuggestion(players, matches, [], [], 0, { singleCourt: true })!;
    expect(idsOf(sug)).toEqual(["p0", "p1", "p2", "p3"]);
  });
});
