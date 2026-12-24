import { describe, expect, it } from "vitest";
import type { Match } from "../types";
import { canQuickFinish, canStartOnCourt, QUICK_FINISH_GUARD_MS } from "./session";

const START = Date.UTC(2026, 11, 25, 12, 0, 0);
const match = (over: Partial<Match> = {}): Match => ({
  id: "m" + START,
  round: 0,
  num: 1,
  courtId: "1",
  status: "in_progress",
  t1: ["a", "b"],
  t2: ["c", "d"],
  s1: 0,
  s2: 0,
  elapsedAtTick0: 0,
  ...over,
});

describe("double-tap guards", () => {
  it("won't start a second match on a court that already has one, even from the same render", () => {
    expect(canStartOnCourt([match()], "1", ["e", "f", "g", "h"])).toBe(false);
    expect(canStartOnCourt([match()], "2", ["e", "f", "g", "h"])).toBe(true);
  });

  it("won't put a player who is already on court into a new match", () => {
    expect(canStartOnCourt([match()], "2", ["a", "f", "g", "h"])).toBe(false);
    expect(canStartOnCourt([match({ status: "completed" })], "1", ["a", "b", "c", "d"])).toBe(true);
  });

  it("ignores a result tap that lands right after the match started (the second half of a double-tap)", () => {
    expect(canQuickFinish(match(), START + 300)).toBe(false);
    expect(canQuickFinish(match(), START + QUICK_FINISH_GUARD_MS)).toBe(true);
  });

  it("ignores a second result tap on a match that is already finished", () => {
    expect(canQuickFinish(match({ status: "completed" }), START + 60_000)).toBe(false);
    expect(canQuickFinish(undefined, START + 60_000)).toBe(false);
  });

  it("still lets an old match without a start time be finished", () => {
    expect(canQuickFinish(match({ id: "v1" }), START)).toBe(true);
  });
});
