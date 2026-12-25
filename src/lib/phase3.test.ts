import { describe, expect, it } from "vitest";
import type { Court, Match } from "../types";
import { pickSummary, backFromLeft, buildTierChecks, canUndoLeave, courtSuggestions, formOf, leavePlayer, makeBlankPlayer, markReady, matchesSinceTier, nextMatchNumber, planQueue, restoreRequests, setTier, takeRequests } from "./session";

// Phase 3 of the matchmaking audit (2026-12-25).
const m = (id: string, num: number, courtId = "1"): Match => ({ id, round: 0, num, courtId, status: "completed", t1: ["a", "b"], t2: ["c", "d"], s1: 21, s2: 10, elapsedAtTick0: 0 });

describe("finding 11: match numbers", () => {
  it("is the highest number plus one, so a deleted match never leaves two with the same number (QA TC-32)", () => {
    expect(nextMatchNumber([])).toBe(1);
    expect(nextMatchNumber([m("m1", 1), m("m2", 2), m("m3", 3)])).toBe(4);
    // match 2 deleted: 1, 3 -> the next is 4, not 3
    expect(nextMatchNumber([m("m1", 1), m("m3", 3)])).toBe(4);
  });
});

describe("finding 9: partner requests used by a match", () => {
  const pairs: [string, string][] = [["a", "b"], ["b", "a"], ["c", "d"], ["a", "c"]];

  it("takes the requests with both on the same team, in either order, and keeps the rest", () => {
    const { kept, used } = takeRequests(pairs, ["a", "b"], ["x", "y"]);
    expect(used).toEqual([["a", "b"], ["b", "a"]]);
    expect(kept).toEqual([["c", "d"], ["a", "c"]]);
  });

  it("puts back what a cancelled match used, once, without duplicating one that was added again", () => {
    const used: [string, string][] = [["a", "b"], ["b", "a"]];
    expect(restoreRequests([["c", "d"]], used)).toEqual([["c", "d"], ["a", "b"]]);
    // the umpire added the same pair again (either order) after the match started: no second copy
    expect(restoreRequests([["c", "d"], ["b", "a"]], used)).toEqual([["c", "d"], ["b", "a"]]);
    expect(restoreRequests([["c", "d"]], undefined)).toEqual([["c", "d"]]);
  });
});

describe("finding 15: reasons are about what has really happened (QA TC-13)", () => {
  it("before any match has started nobody has waited and nobody is playing back-to-back", () => {
    const players = Array.from({ length: 8 }, (_, i) => markReady(makeBlankPlayer("p" + i, "P" + i, "B", "ready"), 0));
    const courts: Court[] = [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }];
    const now = new Date(2026, 11, 25, 19, 0);
    const plan = planQueue({ players, matches: [], courts, requestedPairs: [], existing: [], now, enabled: true });
    const sugs = courtSuggestions(courts, players, [], [], {}, now, plan);
    for (const id of ["1", "2"]) {
      const text = sugs[id]!.reasons.join(" | ");
      expect(text).not.toMatch(/waited/);
      expect(text).not.toMatch(/back-to-back/);
      expect(text).toMatch(/is first in line/);
    }
  });
});

describe("finding 10: Leave can be undone (QA TC-05)", () => {
  const ready = () => [{ ...markReady(makeBlankPlayer("a", "A", "B", "ready"), 1000), skipped: 2, consecutiveGames: 0 }, markReady(makeBlankPlayer("b", "B", "B", "ready"), 1000)];
  const started = (n: number): Match[] => Array.from({ length: n }, (_, i) => ({ ...m("m" + (5_000_000_000_000 + i * 60000), i + 1), status: "completed" as const }));

  it("leaving then rejoining before another match starts puts them back exactly where they were", () => {
    const left = leavePlayer(ready(), "a", 2_000_000_000_000);
    expect(left[0].status).toBe("left");
    expect(canUndoLeave(left[0], [])).toBe(true);
    const back = backFromLeft(left, [], "a", 2_000_000_100_000);
    expect(back[0]).toMatchObject({ status: "ready", skipped: 2, idleSince: 1000 });
    expect(back[0].restUndo).toBeUndefined();
  });

  it("once a match has started since, they join the rotation afresh and the undo is gone", () => {
    const left = leavePlayer(ready(), "a", 2_000_000_000_000);
    expect(canUndoLeave(left[0], started(1))).toBe(false);
    const back = backFromLeft(left, started(1), "a", 6_000_000_000_000);
    expect(back[0].status).toBe("ready");
    expect(back[0].skipped).toBe(0);
    expect(back[0].restUndo).toBeUndefined();
  });

  it("someone who wasn't waiting (resting) has nothing to undo, and rejoins as before", () => {
    const resting = ready().map((p) => (p.id === "a" ? { ...p, status: "paused" as const } : p));
    const left = leavePlayer(resting, "a", 2_000_000_000_000);
    expect(left[0].status).toBe("left");
    expect(canUndoLeave(left[0], [])).toBe(false);
  });
});

describe("finding 12: the tier mark is a time, not a place in the match list (QA TC-28)", () => {
  const T0 = 1_798_000_000_000;
  const at = (min: number, n: number): Match => ({ ...m("m" + (T0 + min * 60000), n), t1: ["me", "p"], t2: ["x", "y"] });
  const players = () => [makeBlankPlayer("me", "me", "B", "ready"), makeBlankPlayer("p", "p", "B", "ready")];

  it("setTier saves when the tier was set, not how many matches had started", () => {
    const moved = setTier(players(), "me", "A", [at(0, 1), at(10, 2), at(20, 3), at(30, 4)], T0 + 35 * 60000)[0];
    expect(moved.tierSetAt).toBe(T0 + 35 * 60000);
    expect("tierSince" in moved).toBe(false);
    const fresh = setTier(players(), "me", "A", [], T0)[0];
    expect("tierSetAt" in fresh).toBe(false);
  });

  it("deleting a match from before the change keeps every result after it", () => {
    const early = [at(0, 1), at(10, 2), at(20, 3), at(30, 4)];
    const moved = setTier(players(), "me", "A", early, T0 + 35 * 60000)[0];
    const later = [at(40, 5), at(50, 6), at(60, 7)];
    // match 2 is deleted afterwards: a position (4) would now skip the first of the three
    const after = [early[0], early[2], early[3], ...later];
    expect(matchesSinceTier("me", moved, after).map((x) => x.num)).toEqual([5, 6, 7]);
    expect(matchesSinceTier("me", moved, [...after, at(70, 8)]).map((x) => x.num)).toEqual([5, 6, 7, 8]);
  });

  it("form and the tier suggestion count the same later matches", () => {
    const early = [at(0, 1), at(10, 2)];
    const moved = setTier(players(), "me", "A", early, T0 + 15 * 60000)[0];
    const later = [at(20, 3), at(30, 4), at(40, 5)];
    expect(formOf("me", moved, [early[1], ...later])).toBe("streak");
  });

  it("still reads a session saved with the old count", () => {
    const old = { tierSince: 2 };
    expect(matchesSinceTier("me", old, [at(0, 1), at(10, 2), at(20, 3)]).map((x) => x.num)).toEqual([3]);
    expect(matchesSinceTier("me", 2, [at(0, 1), at(10, 2), at(20, 3)]).map((x) => x.num)).toEqual([3]);
    expect(buildTierChecks).toBeTypeOf("function");
  });
});

describe("finding 13: how each match was made (QA TC-34)", () => {
  const by = (madeBy?: "app" | "shuffled" | "edited"): Match => ({ ...m("x", 1), ...(madeBy ? { madeBy } : {}) });

  it("counts picks as the app made them, shuffled, and changed by hand", () => {
    const s = pickSummary([by("app"), by("app"), by("app"), by("shuffled"), by("edited")])!;
    expect(s).toMatchObject({ total: 5, app: 3, shuffled: 1, edited: 1 });
    expect(s.changedShare).toBeCloseTo(0.4);
  });

  it("leaves out matches saved before this was recorded, and says nothing when none were", () => {
    expect(pickSummary([by(), by()])).toBeNull();
    expect(pickSummary([by(), by("app"), by("edited")])).toMatchObject({ total: 2, app: 1, edited: 1 });
  });
});

describe("review fixes (2026-12-26)", () => {
  it("a Rest-then-Leave leftover can't bring someone back resting or skipping", () => {
    const base = { ...markReady(makeBlankPlayer("a", "A", "B", "ready"), 1000), skipped: 1 };
    const left = leavePlayer([base], "a", 2_000_000_000_000).map((p) => ({ ...p, pauseReason: "rest" as const, skipNextRound: true }));
    const back = backFromLeft(left, [], "a", 2_000_000_100_000)[0];
    expect(back).toMatchObject({ status: "ready", pauseReason: null, skipNextRound: false });
  });
});
