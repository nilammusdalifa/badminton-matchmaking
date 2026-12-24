// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeBlankPlayer } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

const KEY = "smashmatch.v1";
const saved = (names: string[]) => ({
  players: names.map((n, i) => ({ ...makeBlankPlayer("p" + i, n, "B", "ready") })),
  matches: [],
  courts: [{ id: "1", name: "Court 1" }],
  completedCount: 0,
  totalEstimate: 0,
  sessionName: "Two tabs",
  sessionSchedule: "",
  sessionEnded: false,
  sessionResultMode: "score",
  requestedPairs: [],
  history: [],
  photoReminderShown: false,
  queue: [],
  planAhead: true,
});

/** What another tab does: write the save, which fires `storage` in this one. */
function otherTabSaves(value: object | string) {
  const newValue = typeof value === "string" ? value : JSON.stringify(value);
  localStorage.setItem(KEY, newValue);
  window.dispatchEvent(new StorageEvent("storage", { key: KEY, newValue }));
}

const names = (r: { current: ReturnType<typeof useSessionStore> }) => r.current.manage.players.map((p) => p.name);

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
    clear: () => items.clear(),
  };
}

describe("the app open in two tabs", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem(KEY, JSON.stringify(saved(["Ana", "Budi"])));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("picks up a player another tab added", () => {
    const { result } = renderHook(() => useSessionStore());
    expect(names(result)).toEqual(["Ana", "Budi"]);
    act(() => otherTabSaves(saved(["Ana", "Budi", "TabTwo"])));
    expect(names(result)).toEqual(["Ana", "Budi", "TabTwo"]);
  });

  it("keeps the other tab's change when this tab then saves its own", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => otherTabSaves(saved(["Ana", "Budi", "TabTwo"])));
    act(() => result.current.manage.onAddPlayers(["TabOne"]));
    const stored = JSON.parse(localStorage.getItem(KEY)!).players.map((p: { name: string }) => p.name);
    expect(stored).toEqual(["Ana", "Budi", "TabTwo", "TabOne"]);
  });

  it("ignores other keys and a broken save", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "something.else", newValue: "{}" }));
      otherTabSaves("not json");
    });
    expect(names(result)).toEqual(["Ana", "Budi"]);
  });
});
