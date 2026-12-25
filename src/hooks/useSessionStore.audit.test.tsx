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

  it("finding 5: Confirm all keeps the listed tier of the newcomers who played as expected (QA TC-27)", () => {
    const names = ["P00", "P01", "P02", "P03", "P04", "P05", "P06", "P07"];
    const players = names.map((n, i) => ({ ...makeBlankPlayer("p" + i, n, "B", "ready"), ...(i < 4 ? { tierUnconfirmed: true as const } : {}) }));
    localStorage.setItem(KEY, JSON.stringify(saved(8, { players })));
    const { result } = renderHook(() => useSessionStore());
    act(() => court(result, "Court 1").suggestion!.onStart());
    tick(1000);
    act(() => court(result, "Court 2").suggestion!.onStart());
    tick(15 * 60000);
    act(() => court(result, "Court 1").match!.onWinT1());
    act(() => court(result, "Court 2").match!.onWinT1());
    const checks = result.current.session.tierChecks;
    expect(checks.length).toBeGreaterThan(0);
    const ids = checks.map((c) => c.id);
    act(() => result.current.session.onConfirmAllTiers(ids));
    expect(result.current.session.tierChecks).toHaveLength(0);
    expect(result.current.manage.players.find((p) => p.name === "P00")).toBeDefined();
  });

  it("finding 7: Manage says where each partner request stands, and why it waits (QA TC-18/19/20)", () => {
    localStorage.setItem(KEY, JSON.stringify(saved(8, { requestedPairs: [["p0", "p3"], ["p1", "p2"]] })));
    const { result } = renderHook(() => useSessionStore());
    const rows = () => result.current.manage.requestedPairsVM;
    // both courts free and nothing in the way: the first request goes into the next match
    expect(rows()[0].waiting).toBe(false);
    expect(rows()[0].status).toBe(copy.manage.requestNext);
    // a player who is resting: the request is kept and says so
    act(() => result.current.session.waitingVM.find((w) => w.name === "P03")!.onPause());
    expect(rows()).toHaveLength(2);
    expect(rows()[0].waiting).toBe(true);
    expect(rows()[0].status).toBe(copy.manage.requestWait.resting);
  });

  it("finding 7: a locked planned match goes before a request that isn't in it", () => {
    const names = Array.from({ length: 16 }, (_, i) => "P" + String(i).padStart(2, "0"));
    const players = names.map((n, i) => makeBlankPlayer("p" + i, n, LEVELS[i % LEVELS.length], "ready"));
    localStorage.setItem(KEY, JSON.stringify(saved(16, { players })));
    const { result } = renderHook(() => useSessionStore());
    act(() => court(result, "Court 1").suggestion!.onStart());
    tick(1000);
    act(() => court(result, "Court 2").suggestion!.onStart());
    tick(1000);
    // 8 wait with both courts playing, so the plan is locked: ask for two who are not in the first locked match
    const locked = result.current.session.queueVM[0];
    expect(locked.locked).toBe(true);
    const inFirst = [...locked.team1Label.split(" & "), ...locked.team2Label.split(" & ")];
    const waiting = result.current.session.waitingVM.map((w) => w.name).filter((n) => !inFirst.includes(n));
    const [x, y] = waiting.slice(0, 2).map((n) => result.current.manage.players.find((pl) => pl.name === n)!.id);
    act(() => {
      result.current.manage.onRequestAChange({ target: { value: x } } as never);
      result.current.manage.onRequestBChange({ target: { value: y } } as never);
    });
    act(() => result.current.manage.onAddPartnerRequest());
    expect(result.current.manage.requestedPairsVM).toHaveLength(1);
    expect(result.current.manage.requestedPairsVM[0].status).toBe(copy.manage.requestWait.locked);
  });

  it("finding 8: Manage says when there are too few confirmed A and B players for hard matches (QA TC-30)", () => {
    const mk = (levels: SkillLevel[], unconfirmed: number[] = []) =>
      levels.map((lv, i) => ({ ...makeBlankPlayer("p" + i, "P0" + i, lv, "ready"), ...(unconfirmed.includes(i) ? { tierUnconfirmed: true as const } : {}) }));
    // 4 confirmed upper players: nothing to say
    localStorage.setItem(KEY, JSON.stringify(saved(8, { players: mk(["A", "B", "A", "B", "C", "C", "D", "D"]) })));
    const first = renderHook(() => useSessionStore());
    expect(first.result.current.manage.hardNote).toBeNull();
    first.unmount();
    // 3 confirmed (a fourth is still a guess, a host doesn't count): the note says how many there are
    const players = mk(["A", "B", "A", "A", "C", "C", "D", "D"], [3]);
    players[2] = { ...players[2], isHost: true };
    localStorage.setItem(KEY, JSON.stringify(saved(8, { players })));
    const second = renderHook(() => useSessionStore());
    expect(second.result.current.manage.hardNote).toBe(copy.manage.hardFew(2));
  });
});
