import { describe, expect, it } from "vitest";
import type { Court, Player, SkillLevel } from "../types";
import { bestSplitGap, buildSuggestion, courtSuggestions, handPickWarnings, makeBlankPlayer, teamGap } from "./session";

// A host is a rotation helper, not a competitor: when they step in they fill a place and play to whoever
// they are with and against, within their own level. So (1) a four with a host counts as balanced when the
// host can make it so, and (2) a host steps in when the others would otherwise play a third in a row.
const mk = (id: string, level: SkillLevel, extra: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id, level, "ready"), ...extra });
const host = (id: string, level: SkillLevel = "A", extra: Partial<Player> = {}) => mk(id, level, { isHost: true, ...extra });
const tired = { consecutiveGames: 2, maxConsecutive: 2 } as const;
const idsOf = (four: Player[] | undefined) => (four ?? []).map((p) => p.id).sort();

describe("a host adapts to the four they play in", () => {
  it("counts teams without a host as before", () => {
    expect(teamGap([mk("a", "A"), mk("c", "C")], [mk("b1", "B"), mk("b2", "B")])).toBe(0);
    expect(teamGap([mk("a1", "A"), mk("a2", "A")], [mk("c1", "C"), mk("c2", "C")])).toBe(4);
  });

  it("lets a host play down to the team they are with: an A host and a C against C+C", () => {
    expect(teamGap([host("h", "A"), mk("c1", "C")], [mk("c2", "C"), mk("c3", "C")])).toBe(0);
  });

  it("never plays above their own level: a C host and a C against A+A", () => {
    // C+host is at most 1+1 = 2, A+A is 6
    expect(teamGap([host("h", "C"), mk("c1", "C")], [mk("a1", "A"), mk("a2", "A")])).toBe(4);
  });

  it("counts the gap only for the part the host can't cover: an A host and an A against C+C", () => {
    // the host can drop to D (0): A+D = 3 against C+C = 2, one point apart
    expect(teamGap([host("h", "A"), mk("a", "A")], [mk("c1", "C"), mk("c2", "C")])).toBe(1);
  });

  it("two hosts on opposite teams each adapt", () => {
    expect(teamGap([host("h1", "A"), mk("c1", "C")], [host("h2", "A"), mk("a", "A")])).toBe(0);
  });

  it("makes a four no split could even out splittable when a host is in it", () => {
    expect(bestSplitGap([mk("c1", "C"), mk("c2", "C"), mk("c3", "C"), mk("a", "A")])).toBe(2);
    expect(bestSplitGap([mk("c1", "C"), mk("c2", "C"), mk("c3", "C"), host("h", "A")])).toBe(0);
  });

  it("does not warn about uneven teams for a hand-picked match a host can even out", () => {
    // the app's split of these four is A+C against B+C; the hand-picked A+B against C+C is lopsided by tier,
    // but the A host can play down to it
    const players = [host("h", "A"), mk("b", "B"), mk("c1", "C"), mk("c2", "C")];
    const baseline = { t1: ["h", "c1"] as [string, string], t2: ["b", "c2"] as [string, string] };
    const chosen = { t1: ["h", "b"] as [string, string], t2: ["c1", "c2"] as [string, string] };
    expect(handPickWarnings(players, [], chosen, baseline).map((w) => w.kind)).not.toContain("uneven");
    // the same teams without a host are flagged
    const noHost = players.map((p) => ({ ...p, isHost: undefined }));
    expect(handPickWarnings(noHost, [], chosen, baseline).map((w) => w.kind)).toContain("uneven");
  });
});

describe("a host steps in so the others get a rest", () => {
  const others = (n: number, extra: Partial<Player> = {}) => Array.from({ length: n }, (_, i) => mk(`o${i + 1}`, i % 3 === 0 ? "A" : i % 3 === 1 ? "B" : "C", extra));

  it("stays on standby while four others are rested", () => {
    const players = [host("h1", "A", { skipped: 6 }), host("h2", "A", { skipped: 6 }), ...others(4), ...others(4, tired).map((p) => ({ ...p, id: "t" + p.id }))];
    expect(idsOf(buildSuggestion(players, [], [], [], 0)?.four).filter((id) => id.startsWith("h"))).toEqual([]);
  });

  it("steps in, both hosts, when every other would play a third in a row", () => {
    const players = [host("h1", "A", { skipped: 2 }), host("h2", "A", { skipped: 3 }), ...others(8, tired)];
    const four = idsOf(buildSuggestion(players, [], [], [], 0)?.four);
    expect(four).toContain("h1");
    expect(four).toContain("h2");
  });

  it("steps in only as many hosts as there are places the rested others can't fill", () => {
    // three rested others and five tired: one place needs a host, the one who has waited longest
    const rested = others(3).map((p) => ({ ...p, id: "r" + p.id }));
    const players = [host("h1", "A", { skipped: 2 }), host("h2", "A", { skipped: 5 }), ...rested, ...others(5, tired)];
    const four = idsOf(buildSuggestion(players, [], [], [], 0)?.four);
    expect(four).toEqual(["h2", "ro1", "ro2", "ro3"]);
  });

  it("does not bring in a host who is on a third in a row themselves", () => {
    const players = [host("h1", "A", tired), host("h2", "A", tired), ...others(8, tired)];
    expect(idsOf(buildSuggestion(players, [], [], [], 0)?.four).filter((id) => id.startsWith("h"))).toEqual([]);
  });

  it("gives both courts' plan a host or two instead of a whole four of third-in-a-rows", () => {
    const players = [host("h1", "A", { skipped: 2 }), host("h2", "A", { skipped: 3 }), ...others(8, tired)];
    const courts: Court[] = [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }];
    const s = courtSuggestions(courts, players, [], [], {}, new Date(2026, 11, 26, 20, 0));
    const played = [...s["1"]!.four, ...s["2"]!.four].map((p) => p.id);
    expect(new Set(played).size).toBe(8);
    expect(played).toContain("h1");
    expect(played).toContain("h2");
  });
});
