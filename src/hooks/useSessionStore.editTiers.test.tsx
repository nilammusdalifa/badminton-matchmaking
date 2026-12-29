// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../lib/copy";
import { makeBlankPlayer } from "../lib/session";
import type { Player } from "../types";
import { useSessionStore } from "./useSessionStore";

// TC-62: the Edit match sheet shows each player's tier, and under the teams both sides' tiers and whether they are balanced
// or uneven, in the same words as the court card.
function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}
const mk = (id: string, name: string, level: Player["level"], extra: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, name, level, "ready"), ...extra });
const players = [
  mk("a", "Budi", "A"),
  mk("b", "Citra", "C"),
  mk("c", "Dewi", "B"),
  mk("d", "Eko", "B"),
  mk("e", "Gina", "A", { tierUnconfirmed: true }),
  mk("f", "Hana", "C"),
  mk("g", "Indra", "B"),
  mk("h", "Joko", "D"),
  mk("i", "Alexandria Montgomery-Smith", "B"),
  // enough people waiting (8 or more) for the planned matches to stay as shown
  mk("j", "Kirana", "B"),
  mk("k", "Lina", "C"),
  mk("l", "Maya", "B"),
  mk("m", "Nando", "A"),
];
const T0 = Date.now() - 600_000;
// Court 1 is busy with a match of others, so the planned matches show as planned (not as the court's own offer)
const busyMatch = { id: "m" + T0, round: 0, num: 1, courtId: "1", status: "in_progress" as const, t1: ["f", "g"], t2: ["h", "i"], s1: 0, s2: 0, elapsedAtTick0: 0 };
const night = (queue: { team1: [string, string]; team2: [string, string] }[], matches: unknown[] = [busyMatch]) => ({
  players,
  matches,
  courts: [{ id: "1", name: "Court 1" }],
  completedCount: 0, totalEstimate: 0, sessionName: "Night", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score" as const,
  requestedPairs: [], history: [], photoReminderShown: false, planAhead: true,
  queue: queue.map((q) => ({ ...q, seed: 0, reasons: [], balanceNote: null })),
});

describe("Edit match shows tiers (TC-62)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());
  const open = (queue: { team1: [string, string]; team2: [string, string] }[], index = 0) => {
    localStorage.setItem("smashmatch.v1", JSON.stringify(night(queue)));
    const hook = renderHook(() => useSessionStore());
    act(() => hook.result.current.session.queueVM.find((q) => q.index === index)!.onEdit!());
    return hook;
  };

  it("each player on the list has a tier, 'A?' while it is still a guess", () => {
    const { result } = open([{ team1: ["a", "b"], team2: ["c", "d"] }]);
    const tier = (id: string) => result.current.editMatch.editablePlayers.find((p) => p.id === id)!.tier;
    expect(tier("a")).toBe("A");
    expect(tier("b")).toBe("C");
    expect(tier("e")).toBe("A?");
    expect(tier("h")).toBe("D");
  });

  it("a planned match: both sides' tiers, and 'balanced', in the court card's words", () => {
    const { result } = open([{ team1: ["a", "b"], team2: ["c", "d"] }]); // A+C against B+B
    expect(result.current.editMatch.teamNote).toBe(copy.reason.balanced("", "A+C", "B+B"));
  });

  it("a planned match the host makes uneven says so, with a guess marked", () => {
    const { result } = open([{ team1: ["a", "b"], team2: ["c", "d"] }]);
    for (const [slot, id] of [["t1B", "e"], ["t2A", "h"], ["t2B", "f"]] as const) {
      act(() => result.current.editMatch.onClearSlot(slot));
      act(() => result.current.editMatch.onPickPlayer(id));
    }
    expect(result.current.editMatch.teamNote).toBe(copy.reason.uneven("", "A+A?", "D+C"));
  });

  it("changes as the four are changed, and is empty until all four are chosen", () => {
    const { result } = open([{ team1: ["a", "b"], team2: ["c", "d"] }]);
    act(() => result.current.editMatch.onClearSlot("t2B"));
    expect(result.current.editMatch.teamNote).toBeNull();
    act(() => result.current.editMatch.onPickPlayer("h")); // D in place of Eko: A+C against B+D
    expect(result.current.editMatch.teamNote).toBe(copy.reason.uneven("", "A+C", "B+D"));
  });

  it("a court's own Edit match shows it too", () => {
    localStorage.setItem("smashmatch.v1", JSON.stringify(night([], [])));
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.session.courtsVM.find((c) => c.id === "1")!.onEdit!());
    // the sheet opens with the court's own suggestion: clear it and choose four
    for (const slot of ["t1A", "t1B", "t2A", "t2B"] as const) act(() => result.current.editMatch.onClearSlot(slot));
    for (const id of ["a", "b", "c", "d"]) act(() => result.current.editMatch.onPickPlayer(id));
    expect(result.current.editMatch.teamNote).toBe(copy.reason.balanced("", "A+C", "B+B"));
  });

  it("not shown while the sheet is closed", () => {
    localStorage.setItem("smashmatch.v1", JSON.stringify(night([{ team1: ["a", "b"], team2: ["c", "d"] }])));
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.editMatch.teamNote).toBeNull();
  });
});
