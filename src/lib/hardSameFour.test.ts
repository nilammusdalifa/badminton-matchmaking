import { describe, expect, it } from "vitest";
import type { Match, Player, PlayerStatus, SkillLevel } from "../types";
import { effectiveHardEvery, hardRepeatsSameFour } from "./hardGames";
import { buildSuggestion, makeBlankPlayer, recomputePlayerStats } from "./session";

// TC-44: with 8 players and exactly four confirmed A/B, every hard match is those same four, so 10 different groups in 17
// matches against 16-17 with hard matches off. With 8 or fewer checked in and exactly four at A or B, hard matches come at most
// every 3rd round (never more often than the setting says), so the four meet the others in between. Decided with the organizer:
// every 3rd round, not none (none left an A/B player carrying a C/D up to 7 times).
const mk = (id: string, level: SkillLevel, opts: { isNew?: boolean; host?: boolean; status?: PlayerStatus } = {}): Player => ({
  ...makeBlankPlayer(id, id, level, opts.status ?? "ready"),
  ...(opts.isNew ? { tierUnconfirmed: true as const } : {}),
  ...(opts.host ? { isHost: true } : {}),
});
const group = (levels: string) => [...levels].map((l, i) => mk("p" + i, l as SkillLevel));
const done = (id: string, ids: string[]): Match => ({ id, round: 0, num: 1, courtId: "1", status: "completed", t1: [ids[0], ids[1]], t2: [ids[2], ids[3]], s1: 21, s2: 15, elapsedAtTick0: 0 });

describe("when a hard match would be the same four every time", () => {
  it("is when 8 are here and exactly four are A or B", () => {
    expect(hardRepeatsSameFour(group("AABBCCDD"))).toBe(true);
    expect(hardRepeatsSameFour(group("AAABCCDD"))).toBe(true); // A, A, A, B are four too
    expect(hardRepeatsSameFour(group("ABCD"))).toBe(false); // two A/B only
  });

  it("holds for fewer than 8 too, and not for 9 or more", () => {
    expect(hardRepeatsSameFour(group("AABBCCD"))).toBe(true);
    expect(hardRepeatsSameFour(group("AABBCCDDD"))).toBe(false);
  });

  it("is not when there are five or more A/B, or fewer than four", () => {
    expect(hardRepeatsSameFour(group("AABBBCCD"))).toBe(false);
    expect(hardRepeatsSameFour(group("AABCCCDD"))).toBe(false);
  });

  it("leaves hosts out of both counts", () => {
    expect(hardRepeatsSameFour([...group("AABBCCDD"), mk("h1", "A", { host: true }), mk("h2", "A", { host: true })])).toBe(true);
    expect(hardRepeatsSameFour([...group("AABBCCDDD"), mk("h", "A", { host: true })])).toBe(false);
  });

  it("counts only confirmed A/B players, so a guessed A is not one", () => {
    expect(hardRepeatsSameFour([...group("AABBCCD"), mk("g", "A", { isNew: true })])).toBe(true);
    expect(hardRepeatsSameFour([...group("AABBCCD"), mk("g", "B")])).toBe(false);
  });

  it("counts only players who are here: not those expected or gone", () => {
    expect(hardRepeatsSameFour([...group("AABBCCDD"), mk("e", "D", { status: "expected" }), mk("g", "C", { status: "left" })])).toBe(true);
    expect(hardRepeatsSameFour([...group("AABBCCDD"), mk("e", "A", { status: "expected" })])).toBe(true);
  });
});

describe("how often a hard match comes for it", () => {
  it("is every 3rd round whatever the setting says, for such a group", () => {
    for (const setting of [1, 2, 3, undefined]) expect(effectiveHardEvery(group("AABBCCDD"), setting)).toBe(3);
  });

  it("is the setting for any other group", () => {
    expect(effectiveHardEvery(group("AABBBCCD"), 1)).toBe(1);
    expect(effectiveHardEvery(group("AABBBCCD"), 2)).toBe(2);
    expect(effectiveHardEvery(group("AABBCCDDD"), undefined)).toBe(2);
  });

  // a hard match, then three matches without one: with 2 courts every 2nd round the next is due, every 3rd round it is not yet
  const history = [done("m0", ["p0", "p1", "p2", "p3"]), done("m1", ["p4", "p5", "p6", "p7"]), done("m2", ["p0", "p4", "p1", "p5"]), done("m3", ["p2", "p6", "p3", "p7"])];
  const opts = { hardGames: true, hardEvery: 2 as const, openCourts: 2 };

  it("a ninth player: the hard match is due every 2nd round as the setting says", () => {
    const players = recomputePlayerStats(group("AABBCCDDC"), history);
    expect(buildSuggestion(players, history, [], [], 0, opts)!.hard).toBe(true);
  });

  it("8 with exactly four A/B: the same history is not yet due", () => {
    const players = recomputePlayerStats(group("AABBCCDD"), history);
    expect(buildSuggestion(players, history, [], [], 0, opts)!.hard).toBeUndefined();
  });

  it("8 with exactly four A/B: it comes after 5 matches since the last", () => {
    const longer = [...history, done("m4", ["p4", "p0", "p5", "p1"]), done("m5", ["p6", "p2", "p7", "p3"])];
    const players = recomputePlayerStats(group("AABBCCDD"), longer);
    expect(buildSuggestion(players, longer, [], [], 0, opts)!.hard).toBe(true);
  });

  it("the first hard match still comes at the start", () => {
    const players = recomputePlayerStats(group("AABBCCDD"), []);
    expect(buildSuggestion(players, [], [], [], 0, opts)!.hard).toBe(true);
  });
});
