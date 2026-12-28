// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeBlankPlayer } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

const KEY = "smashmatch.v1";
const T = Date.UTC(2026, 11, 25, 19, 0, 0);
function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}

describe("F15: the tie reason is its own field, not the row's note", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("two players with identical records get a plain-words tieNote and no note", () => {
    const players = ["Ana", "Budi", "Citra", "Dewi"].map((n, i) => makeBlankPlayer("p" + i, n, "B", "ready"));
    const done = (n: number) => ({ id: "m" + (T + n * 60000), round: 0, num: n, courtId: "1", status: "completed", t1: ["p0", "p1"], t2: ["p2", "p3"], s1: 21, s2: 10, elapsedAtTick0: 0 });
    localStorage.setItem(
      KEY,
      JSON.stringify({
        players,
        matches: [done(1), done(2), done(3), done(4)],
        courts: [{ id: "1", name: "Court 1" }],
        completedCount: 4,
        totalEstimate: 0,
        sessionName: "T",
        sessionSchedule: "",
        sessionEnded: false,
        sessionResultMode: "winner",
        requestedPairs: [],
        history: [],
        photoReminderShown: false,
        queue: [],
        planAhead: true,
        hardGames: true,
        hardEvery: 2,
      }),
    );
    const { result } = renderHook(() => useSessionStore());
    const vm = result.current.rankings.rankingsVM;
    const ana = vm.find((r) => r.name === "Ana")!;
    const budi = vm.find((r) => r.name === "Budi")!;
    expect(ana.section).toBe("ranked");
    expect(ana.note).toBeNull();
    expect(ana.tieNote).toContain("Budi");
    expect(budi.tieNote).toContain("Ana");
    expect(ana.tieNote).not.toMatch(/ahead on|exact score/i);
  });
});
