import { describe, expect, it } from "vitest";
import type { Match, Player, SkillLevel } from "../types";
import { bestSplitGap, buildSuggestion, makeBlankPlayer, planQueue } from "./session";

// TC-45: with 2 to 5 A/B players, 19% to 50% of no-D matches (a C who carried a D twice is due one) were uneven: the pool
// without Ds is mostly Cs plus one or two A/B players, and A+C+C+C splits no better than 4 against 2. A no-D match is now
// made only from a four that can be split evenly (`bestSplitGap` 1 or less); another four with the due C is used if there
// is one, otherwise the match is a normal one.
const P = (id: string, level: SkillLevel, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id, level, "ready"), ...over });
const done = (id: string, t1: [string, string], t2: [string, string]): Match => ({ id, round: 0, num: 1, courtId: "1", status: "completed", t1, t2, s1: 21, s2: 15, elapsedAtTick0: 0 });
// c1 carried a D twice (d1, then d2): due a match with no D
const history = [done("h1", ["c1", "d1"], ["c2", "d2"]), done("h2", ["c1", "d2"], ["c3", "d3"])];
const opts = { hardGames: true };

describe("a no-D match is made only from a four that can be split evenly", () => {
  it("is skipped when the only D-free four holds A+C+C+C", () => {
    const players = [P("a1", "A"), P("c1", "C"), P("c2", "C"), P("c3", "C"), P("d1", "D"), P("d2", "D"), P("d3", "D"), P("d4", "D")];
    const sug = buildSuggestion(players, history, [], [], 0, opts)!;
    expect(sug.noD).toBeFalsy();
    expect(sug.four.map((p) => p.id).length).toBe(4);
  });

  it("uses another four with the due C when one can be split evenly", () => {
    // a1+c1+c2+c3 holds the players who have waited longest, and a1, b1 and c2 have met twice already, so on cost the
    // A+C+C+C four (4 against 2) wins; b1 makes a1+b1+c1+c2 (A+C v B+C) possible
    const met = [done("h3", ["a1", "c2"], ["b1", "d4"]), done("h4", ["a1", "c2"], ["b1", "d4"])];
    const players = [P("a1", "A", { skipped: 1 }), P("b1", "B"), P("c1", "C"), P("c2", "C", { skipped: 1 }), P("c3", "C", { skipped: 1 }), P("d1", "D"), P("d2", "D"), P("d3", "D"), P("d4", "D")];
    const sug = buildSuggestion(players, [...history, ...met], [], [], 0, opts)!;
    expect(sug.noD).toBe(true);
    expect(sug.four.map((p) => p.id)).toContain("c1");
    expect(sug.four.map((p) => p.level)).not.toContain("D");
    expect(bestSplitGap(sug.four)).toBeLessThanOrEqual(1);
  });

  it("still makes the no-D match when the four splits evenly, as before", () => {
    const players = [P("a1", "A"), P("b1", "B"), P("b2", "B"), P("c1", "C"), P("c2", "C"), P("c3", "C"), P("d1", "D"), P("d2", "D"), P("d3", "D")];
    const sug = buildSuggestion(players, history, [], [], 0, opts)!;
    expect(sug.noD).toBe(true);
    expect(bestSplitGap(sug.four)).toBeLessThanOrEqual(1);
  });

  it("goes by the listed tiers too: a streak moving two Cs half a tier does not make A+C+C+C even", () => {
    // with form counted a1+c1 (4) against c2+c3 on a streak (3) is one point apart, but as listed it is 4 against 2
    const players = [P("a1", "A"), P("c1", "C"), P("c2", "C", { form: "streak" }), P("c3", "C", { form: "streak" }), P("d1", "D"), P("d2", "D"), P("d3", "D"), P("d4", "D")];
    const sug = buildSuggestion(players, history, [], [], 0, opts)!;
    expect(sug.noD).toBeFalsy();
  });

  it("applies to a planned match too", () => {
    const players = [P("a1", "A"), P("c1", "C"), P("c2", "C"), P("c3", "C"), P("d1", "D"), P("d2", "D"), P("d3", "D"), P("d4", "D")];
    const plan = planQueue({ players, matches: history, courts: [{ id: "1", name: "Court 1" }], requestedPairs: [], existing: [], now: new Date(2026, 11, 26, 19, 30), enabled: true, hardGames: true });
    expect(plan.some((q) => q.noD)).toBe(false);
  });
});
