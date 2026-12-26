import { describe, expect, it } from "vitest";
import type { Match, Player, PlayerStatus, SkillLevel } from "../types";
import { bestSplitGap, buildSuggestion, handPickWarnings, makeBlankPlayer, pickBalancedFoursome, recomputePlayerStats, setTier, splitPoints, teamGap } from "./session";

// TC-41 / TC-08: every added player starts as "new" (tier a guess), and a new player counts as half their tier for team
// balance. With a few new players that guards against over-rated guests; when half the group or more is new it halves
// nearly everyone, so the gaps halve too and uneven matches look balanced. From half the group on, listed tiers count in full.
const mk = (id: string, level: SkillLevel, opts: { isNew?: boolean; host?: boolean; status?: PlayerStatus } = {}): Player => ({
  ...makeBlankPlayer(id, id, level, opts.status ?? "ready"),
  ...(opts.isNew ? { tierUnconfirmed: true as const } : {}),
  ...(opts.host ? { isHost: true } : {}),
});
/** The group as the planner sees it (derived stats attached), and one player's points for balance. */
const live = (players: Player[], matches: Match[] = []) => recomputePlayerStats(players, matches);
const points = (players: Player[], id: string, matches: Match[] = []) => splitPoints(live(players, matches).find((p) => p.id === id)!);

describe("a new player counts as half their tier only while few are new", () => {
  // six checked-in players, the first `n` of them new
  const six = (n: number) => (["A", "A", "B", "B", "C", "C"] as SkillLevel[]).map((l, i) => mk("p" + i, l, { isNew: i < n }));

  it("just below half (2 of 6): a new A counts 1.5", () => {
    expect(points(six(2), "p0")).toBe(1.5);
  });

  it("exactly half (3 of 6): a new A counts 3, the listed tier", () => {
    expect(points(six(3), "p0")).toBe(3);
  });

  it("everyone new: the listed tier counts", () => {
    const players = six(6);
    expect(points(players, "p0")).toBe(3);
    expect(points(players, "p4")).toBe(1);
  });

  it("a confirmed player always counts their tier", () => {
    expect(points(six(2), "p5")).toBe(1);
    expect(points(six(4), "p5")).toBe(1);
  });

  it("hosts are not counted: 2 new of 4 others is half, though the hosts make it 2 of 8", () => {
    const others = (["A", "B", "B", "C"] as SkillLevel[]).map((l, i) => mk("o" + i, l, { isNew: i < 2 }));
    const hosts = [0, 1, 2, 3].map((i) => mk("h" + i, "A", { host: true }));
    expect(points([...others, ...hosts], "o0")).toBe(3);
  });

  it("a new host is not counted either: 1 new of 3 others is below half", () => {
    const others = (["A", "B", "C"] as SkillLevel[]).map((l, i) => mk("o" + i, l, { isNew: i === 0 }));
    const host = mk("h", "A", { host: true, isNew: true });
    expect(points([...others, host], "o0")).toBe(1.5);
  });

  it("players not here yet or gone are not counted", () => {
    const here = (["A", "B", "B", "C"] as SkillLevel[]).map((l, i) => mk("p" + i, l, { isNew: i === 0 }));
    const notHere = [mk("e0", "C", { isNew: true, status: "expected" }), mk("e1", "C", { isNew: true, status: "expected" }), mk("g0", "C", { isNew: true, status: "left" })];
    expect(points([...here, ...notHere], "p0")).toBe(1.5);
  });

  it("confirming players mid-session brings a mostly new group back below half", () => {
    const players = six(3);
    expect(points(players, "p0")).toBe(3);
    // the umpire confirms one of the three: 2 of 6 are new again
    const confirmed = setTier(players, "p1", "A");
    expect(points(confirmed, "p0")).toBe(1.5);
    expect(points(confirmed, "p1")).toBe(3);
  });
});

describe("the same answer everywhere team balance is judged", () => {
  // four new players, A A A C, in an all-new group: 6 against 4 is a gap of 2 whichever way they are split
  const four = (extra: Player[] = []) => live([mk("a1", "A", { isNew: true }), mk("a2", "A", { isNew: true }), mk("a3", "A", { isNew: true }), mk("c", "C", { isNew: true }), ...extra]);

  it("a four no split can even out is still seen as one when everyone is new", () => {
    expect(bestSplitGap(four().slice(0, 4))).toBe(2);
  });

  it("the same four in a mostly confirmed group is judged on halved points, as before", () => {
    const group = live([mk("a1", "A", { isNew: true }), mk("a2", "A", { isNew: true }), mk("a3", "A", { isNew: true }), mk("c", "C", { isNew: true }), ...["x", "y", "z", "w", "v", "u", "t"].map((id) => mk(id, "B"))]);
    expect(bestSplitGap(group.slice(0, 4))).toBe(1);
  });

  it("the split picked, the gap of a pair of teams and a hand pick's warning agree on full tiers", () => {
    const players = live([mk("a", "A", { isNew: true }), mk("b1", "B", { isNew: true }), mk("b2", "B", { isNew: true }), mk("c", "C", { isNew: true })]);
    const byId = (id: string) => players.find((p) => p.id === id)!;
    const split = pickBalancedFoursome(players);
    expect(teamGap(split.team1, split.team2)).toBe(0);
    // A+B against B+C is 5 against 3 on listed tiers: lopsided, and the warning says so; on halved points it was 2.5 against 1.5
    const chosen = { t1: ["a", "b1"] as [string, string], t2: ["b2", "c"] as [string, string] };
    const baseline = { t1: ["a", "c"] as [string, string], t2: ["b1", "b2"] as [string, string] };
    expect(handPickWarnings(players, [], chosen, baseline).map((w) => w.kind)).toContain("uneven");
    expect(teamGap([byId("a"), byId("b1")], [byId("b2"), byId("c")])).toBe(2);
  });

  it("a suggested four in an all-new group is split by listed tiers", () => {
    const players = live([mk("a", "A", { isNew: true }), mk("b1", "B", { isNew: true }), mk("b2", "B", { isNew: true }), mk("c", "C", { isNew: true })]);
    const s = buildSuggestion(players, [], [], [], 0)!;
    const sum = (team: Player[]) => team.reduce((t, p) => t + { A: 3, B: 2, C: 1, D: 0 }[p.level], 0);
    expect(Math.abs(sum(s.team1) - sum(s.team2))).toBe(0);
  });
});
