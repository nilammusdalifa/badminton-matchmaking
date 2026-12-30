// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../lib/copy";
import { makeBlankPlayer } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

// QA TC-69: starting a new session while matches are still on court says how many get cancelled.
function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}
const night = (matches: unknown[]) => ({
  players: ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => ({ ...makeBlankPlayer(id, "Player " + id.toUpperCase(), "B", "ready"), games: 1 })),
  matches,
  courts: [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }],
  completedCount: matches.filter((m) => (m as { status: string }).status === "completed").length,
  totalEstimate: 0, sessionName: "Tuesday", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score" as const,
  pointsTo: 21, requestedPairs: [], history: [], photoReminderShown: false, queue: [], planAhead: true,
});
const m = (num: number, status: "in_progress" | "completed", courtId: string, t1: string[], t2: string[]) => ({
  id: "m" + num, num, courtId, t1, t2, s1: status === "completed" ? 21 : 3, s2: status === "completed" ? 15 : 2, status, startedAt: 1, resultMode: "score", pointsTo: 21,
  ...(status === "completed" ? { winner: "t1", counted: true, madeBy: "scored" } : {}),
});

describe("New session while matches are on court (TC-69)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());
  const open = (matches: unknown[]) => {
    localStorage.setItem("smashmatch.v1", JSON.stringify(night(matches)));
    const hook = renderHook(() => useSessionStore());
    act(() => hook.result.current.header.onOpenSetup());
    return hook;
  };

  it("counts the matches still on court, and says they will be cancelled with no score", () => {
    const { result } = open([m(1, "in_progress", "1", ["a", "b"], ["c", "d"]), m(2, "in_progress", "2", ["e", "f"], ["g", "h"]), m(3, "completed", "1", ["a", "c"], ["b", "d"])]);
    expect(result.current.setup.reviewInProgress).toBe(2);
    expect(result.current.setup.reviewInProgressNote).toBe(copy.setup.inProgress(2));
    expect(copy.setup.inProgress(2)).toMatch(/2 matches/);
    expect(copy.setup.inProgress(2)).toMatch(/cancels them with no score/);
    expect(copy.setup.inProgress(1)).toMatch(/1 match still on court/);
    expect(copy.setup.inProgress(1)).toMatch(/cancels it with no score/);
  });

  it("says nothing when nothing is on court", () => {
    const { result } = open([m(3, "completed", "1", ["a", "c"], ["b", "d"])]);
    expect(result.current.setup.reviewInProgress).toBe(0);
    expect(result.current.setup.reviewInProgressNote).toBe("");
  });

  it("closing setup still brings the matches back, still on court", () => {
    const { result } = open([m(1, "in_progress", "1", ["a", "b"], ["c", "d"])]);
    act(() => result.current.setup.close());
    expect(result.current.session.courtsVM.find((c) => c.name === "Court 1")!.state).toBe("playing");
    expect(JSON.parse(localStorage.getItem("smashmatch.v1")!).matches).toHaveLength(1);
  });

  it("says 'Past sessions', not 'history'", () => {
    expect(copy.setup.consequence(3)).toContain("saved to Past sessions");
    expect(copy.setup.consequence(3)).not.toMatch(/history/i);
  });
});
