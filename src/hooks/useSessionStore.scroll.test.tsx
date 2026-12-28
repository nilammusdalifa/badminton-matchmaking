// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeBlankPlayer } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

const KEY = "smashmatch.v1";
const night = (sessionEnded: boolean) => ({
  players: ["Ana", "Budi", "Citra", "Dewi"].map((n, i) => makeBlankPlayer("p" + i, n, "B", "ready")),
  matches: [],
  courts: [{ id: "1", name: "Court 1" }],
  completedCount: 0,
  totalEstimate: 0,
  sessionName: "Scroll night",
  sessionSchedule: "",
  sessionEnded,
  sessionResultMode: "score",
  requestedPairs: [],
  history: [],
  photoReminderShown: false,
  queue: [],
  planAhead: true,
});

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
  };
}

describe("a new screen opens at the top", () => {
  const scrollTo = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem(KEY, JSON.stringify(night(false)));
    scrollTo.mockClear();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("scrolls to the top when another tab is opened", () => {
    const { result } = renderHook(() => useSessionStore());
    scrollTo.mockClear();
    act(() => result.current.tabs.setActiveTab("rankings"));
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it("scrolls to the top when the results screen opens", () => {
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.isReviewMode).toBe(false);
    scrollTo.mockClear();
    const newValue = JSON.stringify(night(true));
    act(() => {
      localStorage.setItem(KEY, newValue);
      window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue }));
    });
    expect(result.current.isReviewMode).toBe(true);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });
});
