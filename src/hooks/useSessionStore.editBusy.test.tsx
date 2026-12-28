// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../lib/copy";
import { makeBlankPlayer } from "../lib/session";
import type { Match } from "../types";
import { useSessionStore } from "./useSessionStore";

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}

const ids = "abcdefghijklmnop".split("");
const T0 = Date.now() - 600_000;
const running = (n: number, courtId: string, four: string[]): Match => ({ id: "m" + (T0 + n), round: 0, num: n, courtId, status: "in_progress", t1: [four[0], four[1]], t2: [four[2], four[3]], s1: 0, s2: 0, elapsedAtTick0: 0 });
const night = () => ({
  players: ids.map((id) => makeBlankPlayer(id, id.toUpperCase(), "B", "ready")),
  matches: [running(1, "1", ["a", "b", "c", "d"]), running(2, "2", ["e", "f", "g", "h"])],
  courts: [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }],
  completedCount: 0, totalEstimate: 0, sessionName: "Night", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score" as const,
  requestedPairs: [], history: [], photoReminderShown: false, planAhead: true,
  queue: [{ team1: ["i", "j"], team2: ["k", "l"], seed: 0, reasons: [], balanceNote: null }],
});

describe("Edit match on a planned match", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
    localStorage.setItem("smashmatch.v1", JSON.stringify(night()));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("lists players who are on a court now as 'Still playing', each with its court, and keeps the free ones pickable", () => {
    const { result } = renderHook(() => useSessionStore());
    const entry = result.current.session.queueVM.find((q) => q.index === 0)!;
    act(() => entry.onEdit!());
    const players = result.current.editMatch.editablePlayers;
    const busy = players.filter((p) => p.busy);
    expect(busy.map((p) => p.id).sort()).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
    expect(players.find((p) => p.id === "a")?.busy).toBe(copy.editMatch.busyCourt("1"));
    expect(players.find((p) => p.id === "g")?.busy).toBe(copy.editMatch.busyCourt("2"));
    // the four already in this match and the ones waiting can all be picked
    expect(players.filter((p) => !p.busy).map((p) => p.id).sort()).toEqual(["i", "j", "k", "l", "m", "n", "o", "p"]);
    // the busy ones come last
    expect(players.slice(-8).every((p) => p.busy)).toBe(true);
  });

  it("the match after the next: the court that finishes first is free by then, so its four can be picked", () => {
    const night2 = { ...night(), queue: [night().queue[0], { team1: ["m", "n"], team2: ["o", "p"], seed: 0, reasons: [], balanceNote: null }] };
    localStorage.setItem("smashmatch.v1", JSON.stringify(night2));
    const { result } = renderHook(() => useSessionStore());
    const entry = result.current.session.queueVM.find((q) => q.index === 1)!;
    act(() => entry.onEdit!());
    const players = result.current.editMatch.editablePlayers;
    expect(players.find((p) => p.id === "a")?.busy).toBeUndefined();
    expect(players.find((p) => p.id === "e")?.busy).toBe(copy.editMatch.busyCourt("2"));
    expect(players.find((p) => p.id === "i")?.busy).toBe(copy.editMatch.busyPlanned);
  });
});
