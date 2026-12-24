import { describe, expect, it } from "vitest";
import type { Match } from "../types";
import { formatElapsed, matchElapsedSeconds } from "./session";

const START = Date.UTC(2026, 11, 24, 15, 59, 0);
const live = (over: Partial<Match> = {}): Match => ({
  id: "m" + START,
  round: 0,
  num: 1,
  courtId: "1",
  status: "in_progress",
  t1: ["a", "b"],
  t2: ["c", "d"],
  s1: 0,
  s2: 0,
  // started 167 ticks into the page that created it
  elapsedAtTick0: -167,
  ...over,
});

describe("match timer", () => {
  it("counts from the match's start time, so a reload (tick back to 0) keeps the time", () => {
    expect(formatElapsed(live(), START + 125_000, 0)).toBe("02:05");
    expect(matchElapsedSeconds(live(), START + 125_000, 0)).toBe(125);
  });

  it("reads the same on another device whose page tick is different", () => {
    expect(formatElapsed(live(), START + 61_400, 9_000)).toBe("01:01");
  });

  it("never shows a negative time when this device's clock is behind the starter's", () => {
    expect(formatElapsed(live(), START - 5_000, 0)).toBe("00:00");
  });

  it("falls back to the page tick for a match whose id carries no start time", () => {
    expect(formatElapsed(live({ id: "v1", elapsedAtTick0: -10 }), START, 70)).toBe("01:00");
  });
});
