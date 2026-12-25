import { describe, expect, it } from "vitest";
import type { Player, SkillLevel } from "../types";
import { bestSplitGap, buildSuggestion, makeBlankPlayer } from "./session";

// Finding 4 (audit 2026-12-25, QA TC-06): even teams count for more than a tie-break.
const p = (id: string, level: SkillLevel, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id.toUpperCase(), level, "ready"), skipped: 1, ...over });

describe("balance counts when choosing who plays", () => {
  it("three As and two Ds who all sat out 1: the match is two As and both Ds, not three As and a D", () => {
    // one D has played one more match than the rest
    const players = [p("a1", "A"), p("a2", "A"), p("a3", "A"), p("d1", "D"), p("d2", "D", { games: 1 })];
    const sug = buildSuggestion(players, [], [], [], 0)!;
    expect(sug.four.filter((x) => x.level === "D")).toHaveLength(2);
    expect(bestSplitGap(sug.four)).toBeLessThanOrEqual(1);
  });

  it("balance never makes someone who must play wait longer", () => {
    // 8 ready, a quarter rounded up = 2: anyone who has waited 2 must play, even if that makes a lopsided four
    const players = [p("a1", "A", { skipped: 2 }), p("a2", "A", { skipped: 2 }), p("a3", "A", { skipped: 2 }), p("d1", "D", { skipped: 2 }), p("d2", "D"), p("d3", "D"), p("b1", "B"), p("b2", "B")];
    const four = buildSuggestion(players, [], [], [], 0)!.four.map((x) => x.id);
    for (const id of ["a1", "a2", "a3", "d1"]) expect(four).toContain(id);
  });
});
