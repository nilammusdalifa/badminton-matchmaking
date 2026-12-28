// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeBlankPlayer } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

const night = {
  players: ["Ana", "Budi", "Citra", "Dewi"].map((n, i) => makeBlankPlayer("p" + i, n, "B", "ready")),
  matches: [],
  courts: [{ id: "1", name: "Court 1" }],
  completedCount: 0,
  totalEstimate: 0,
  sessionName: "Toast night",
  sessionSchedule: "",
  sessionEnded: false,
  sessionResultMode: "score",
  requestedPairs: [],
  history: [],
  photoReminderShown: false,
  queue: [],
  planAhead: true,
};

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
  };
}

describe("pop-up messages and open sheets", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem("smashmatch.v1", JSON.stringify(night));
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("clears a message that was already showing when a sheet opens", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.manage.onAddPlayers(["Eka"]));
    expect(result.current.toast.message).not.toBeNull();
    expect(result.current.toast.aboveSheet).toBe(false);
    act(() => result.current.manage.onEndSession());
    expect(result.current.confirm.open).toBe(true);
    expect(result.current.toast.message).toBeNull();
  });

  it("shows a message made while a sheet is open above it", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.manage.onEndSession());
    expect(result.current.toast.aboveSheet).toBe(true);
    act(() => result.current.manage.onAddPlayers(["Eka"]));
    expect(result.current.toast.message).not.toBeNull();
    expect(result.current.toast.aboveSheet).toBe(true);
  });
});
