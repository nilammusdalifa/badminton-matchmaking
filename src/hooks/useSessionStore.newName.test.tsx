// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../lib/copy";
import { makeBlankPlayer } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

// Polish: a new session whose name is left empty takes the last session's name, not "New session".
function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}
const night = (sessionName: string) => ({
  players: ["a", "b", "c", "d", "e", "f"].map((id) => ({ ...makeBlankPlayer(id, "Player " + id.toUpperCase(), "B", "ready"), games: 3 })),
  matches: [],
  courts: [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }],
  completedCount: 3, totalEstimate: 0, sessionName, sessionSchedule: "19:00–21:00", sessionEnded: false, sessionResultMode: "score" as const,
  pointsTo: 21, requestedPairs: [], history: [], photoReminderShown: false, queue: [], planAhead: true,
});

describe("a new session's name", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());
  const start = (last: string, typed?: string) => {
    localStorage.setItem("smashmatch.v1", JSON.stringify(night(last)));
    const hook = renderHook(() => useSessionStore());
    act(() => hook.result.current.header.onOpenSetup());
    if (typed !== undefined) act(() => hook.result.current.setup.onNameChange({ target: { value: typed } } as never));
    return hook;
  };

  it("left empty, it is last session's name", () => {
    const { result } = start("Wednesday night");
    act(() => result.current.setup.finish());
    expect(result.current.header.sessionName).toBe("Wednesday night");
  });

  it("the review step already shows that name", () => {
    const { result } = start("Wednesday night");
    expect(result.current.setup.reviewName).toBe("Wednesday night");
  });

  it("the name box hints at it: last session's name where there is one, the example otherwise", () => {
    expect(start("Wednesday night").result.current.setup.namePlaceholder).toBe("Wednesday night");
    expect(start(copy.defaultSessionName).result.current.setup.namePlaceholder).toBe(copy.setup.namePlaceholder);
  });

  it("a name typed in wins, and spaces only count as empty", () => {
    const a = start("Wednesday night", "Friday fun");
    expect(a.result.current.setup.reviewName).toBe("Friday fun");
    act(() => a.result.current.setup.finish());
    expect(a.result.current.header.sessionName).toBe("Friday fun");
    const b = start("Wednesday night", "   ");
    expect(b.result.current.setup.reviewName).toBe("Wednesday night");
  });

  it("if last session never had a name of its own it stays 'New session'", () => {
    const { result } = start(copy.defaultSessionName);
    expect(result.current.setup.reviewName).toBe(copy.defaultSessionName);
    act(() => result.current.setup.finish());
    expect(result.current.header.sessionName).toBe(copy.defaultSessionName);
  });

  it("a first run (nothing before it) is 'New session' too", () => {
    localStorage.removeItem("smashmatch.v1");
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.header.onOpenSetup());
    expect(result.current.setup.reviewName).toBe(copy.defaultSessionName);
  });
});
