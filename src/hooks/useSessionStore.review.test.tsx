// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeBlankPlayer } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
  };
}

const endedNight = {
  players: ["Ana", "Budi", "Citra", "Dewi"].map((n, i) => makeBlankPlayer("p" + i, n, "B", "ready")),
  matches: [{ id: "m1798000000000", round: 0, num: 1, courtId: "1", status: "completed", t1: ["p0", "p1"], t2: ["p2", "p3"], s1: 21, s2: 15, elapsedAtTick0: 0 }],
  courts: [{ id: "1", name: "Court 1" }],
  completedCount: 1,
  totalEstimate: 0,
  sessionName: "QA night",
  sessionSchedule: "",
  sessionEnded: true,
  sessionResultMode: "score",
  requestedPairs: [],
  history: [],
  photoReminderShown: false,
  queue: [],
  planAhead: true,
};

describe("New session from the Session complete screen", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem("smashmatch.v1", JSON.stringify(endedNight));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("opens the wizard over a fresh session", () => {
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.isReviewMode).toBe(true);
    act(() => result.current.review.onStartNew());
    expect(result.current.setup.open).toBe(true);
    expect(result.current.isReviewMode).toBe(false);
  });

  it("goes back to the finished night, still ended, when the wizard is closed", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.review.onStartNew());
    act(() => result.current.setup.close());
    expect(result.current.setup.open).toBe(false);
    expect(result.current.isReviewMode).toBe(true);
    expect(result.current.manage.players.map((p) => p.name)).toEqual(["Ana", "Budi", "Citra", "Dewi"]);
  });
});
