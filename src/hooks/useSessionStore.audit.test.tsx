// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../lib/copy";
import { makeBlankPlayer } from "../lib/session";
import type { SkillLevel } from "../types";
import { useSessionStore } from "./useSessionStore";

// Findings from the matchmaking audit (2026-12-25), tested through the store as the umpire uses it.
const KEY = "smashmatch.v1";
const T0 = Date.UTC(2026, 11, 25, 19, 0, 0);
const LEVELS: SkillLevel[] = ["A", "B", "C", "A", "B", "C", "A", "B", "C", "A", "B", "C"];
const saved = (n: number, extra: Record<string, unknown> = {}) => ({
  players: Array.from({ length: n }, (_, i) => makeBlankPlayer("p" + i, "P" + String(i).padStart(2, "0"), LEVELS[i % LEVELS.length], "ready")),
  matches: [],
  courts: [
    { id: "1", name: "Court 1" },
    { id: "2", name: "Court 2" },
  ],
  completedCount: 0,
  totalEstimate: 0,
  sessionName: "Audit",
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
  ...extra,
});

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}

type R = { current: ReturnType<typeof useSessionStore> };
const court = (r: R, name: string) => r.current.session.courtsVM.find((c) => c.name === name)!;
const offered = (r: R, name: string) => {
  const s = court(r, name).suggestion;
  return s ? `${s.team1Label} vs ${s.team2Label}` : "none";
};
let clock = T0;
const tick = (ms: number) => {
  clock += ms;
  vi.setSystemTime(clock);
};

describe("audit findings", () => {
  beforeEach(() => {
    clock = T0;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    vi.stubGlobal("localStorage", memoryStorage());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("finding 1: with both courts free, starting Court 1 never changes Court 2's four (12 players, 10 rounds)", () => {
    localStorage.setItem(KEY, JSON.stringify(saved(12)));
    const { result } = renderHook(() => useSessionStore());
    const changes: string[] = [];
    for (let round = 1; round <= 10; round++) {
      const before = offered(result, "Court 2");
      act(() => court(result, "Court 1").suggestion!.onStart());
      tick(1000);
      const after = offered(result, "Court 2");
      if (before !== after) changes.push(`round ${round}: ${before} -> ${after}`);
      act(() => court(result, "Court 2").suggestion!.onStart());
      tick(15 * 60000);
      act(() => court(result, "Court 1").match!.onWinT1());
      act(() => court(result, "Court 2").match!.onWinT1());
      tick(1000);
    }
    expect(changes).toEqual([]);
  });

  it("finding 2: Skip next sits a player out of one whole match and doesn't count as waiting (QA TC-14, TC-15)", () => {
    localStorage.setItem(KEY, JSON.stringify(saved(12)));
    const { result } = renderHook(() => useSessionStore());
    const waiting = (name: string) => result.current.session.waitingVM.find((w) => w.name === name);
    const onCard = (name: string, who: string) => offered(result, name).includes(who);
    // pick someone Court 2 would otherwise take
    const s2 = court(result, "Court 2").suggestion!;
    const who = s2.team1Label.split(" & ")[0];
    const sat = waiting(who)!.skipped;
    act(() => waiting(who)!.onSkip());
    expect(onCard("Court 1", who) || onCard("Court 2", who)).toBe(false);
    act(() => court(result, "Court 1").suggestion!.onStart());
    tick(1000);
    expect(onCard("Court 2", who)).toBe(false);
    act(() => court(result, "Court 2").suggestion!.onStart());
    tick(15 * 60000);
    // still skipping until Court 1's match (the one they sat out) finishes, and no wait counted
    const resting = result.current.session.notInRotationVM.find((n) => n.name === who);
    expect(resting).toBeDefined();
    act(() => court(result, "Court 1").match!.onWinT1());
    expect(waiting(who)).toBeDefined();
    expect(waiting(who)!.skipped).toBe(sat);
  });

  it("finding 3: a new night is set up to 30 points, and the next one starts with that choice (QA TC-24)", () => {
    localStorage.setItem(KEY, JSON.stringify(saved(8, { sessionResultMode: "score" })));
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.manage.pointsTo).toBe(21);
    act(() => result.current.manage.onOpenSetup());
    expect(result.current.setup.pointsTo).toBe(21);
    act(() => result.current.setup.onSetPointsTo(30));
    act(() => result.current.setup.finish());
    expect(result.current.manage.pointsTo).toBe(30);
    expect(result.current.manage.rulesText).toBe(copy.manage.rulesScore(30));
    act(() => result.current.manage.onOpenSetup());
    expect(result.current.setup.pointsTo).toBe(30);
  });

  it("finding 3: a match to 30 isn't over at 21-15, and keeps its rule when the setting changes", () => {
    localStorage.setItem(KEY, JSON.stringify(saved(8, { sessionResultMode: "score", pointsTo: 30 })));
    const { result } = renderHook(() => useSessionStore());
    act(() => court(result, "Court 1").suggestion!.onStart());
    // the setting changes mid-match: the match keeps the rule it started with
    act(() => result.current.manage.onSetPointsTo(21));
    act(() => court(result, "Court 1").match!.onEnterScore());
    for (let i = 0; i < 21; i++) act(() => result.current.scorekeeper.addT1());
    for (let i = 0; i < 15; i++) act(() => result.current.scorekeeper.addT2());
    expect(result.current.scorekeeper.isGameOver).toBe(false);
    expect(result.current.scorekeeper.isLikelyIncomplete).toBe(true);
    expect(court(result, "Court 1").state).toBe("playing");
    for (let i = 0; i < 9; i++) act(() => result.current.scorekeeper.addT1());
    expect(result.current.scorekeeper.isGameOver).toBe(true);
    expect(court(result, "Court 1").state).toBe("scoreNeeded");
  });
});
