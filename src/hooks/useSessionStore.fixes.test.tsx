// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../lib/copy";
import { makeBlankPlayer } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

const KEY = "smashmatch.v1";
const T0 = Date.UTC(2026, 11, 25, 19, 0, 0);
const saved = () => ({
  players: ["Ana", "Budi", "Cici", "Dedi", "Eka", "Fajar", "Gita", "Hadi"].map((n, i) => makeBlankPlayer("p" + i, n, "B", "ready")),
  matches: [],
  courts: [{ id: "1", name: "Court 1" }],
  completedCount: 0,
  totalEstimate: 0,
  sessionName: "Fixes",
  sessionSchedule: "",
  sessionEnded: false,
  sessionResultMode: "score",
  requestedPairs: [],
  history: [],
  photoReminderShown: false,
  queue: [],
  planAhead: true,
});

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}

type R = { current: ReturnType<typeof useSessionStore> };
const court = (r: R) => r.current.session.courtsVM[0];
const waiter = (r: R, name: string) => r.current.session.waitingVM.find((w) => w.name === name)!;
const toast = (r: R) => r.current.toast.message;
const at = (ms: number) => vi.setSystemTime(T0 + ms);

describe("small fixes from the audit", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    at(0);
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem(KEY, JSON.stringify(saved()));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("Back to queue right after a mistaken Rest keeps the player's place", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => court(result).suggestion!.onStart());
    const name = result.current.session.waitingVM[0].name;
    expect(waiter(result, name).skipped).toBe(1);
    at(5_000);
    act(() => waiter(result, name).onPause());
    act(() => result.current.session.notInRotationVM[0].onAction());
    expect(waiter(result, name).skipped).toBe(1);
    expect(result.current.session.waitingVM[0].name).toBe(name);
  });

  it("a player who rested through a match still rejoins with a fresh wait count", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => court(result).suggestion!.onStart());
    const name = result.current.session.waitingVM[0].name;
    at(5_000);
    act(() => waiter(result, name).onPause());
    at(60_000);
    act(() => court(result).match!.onWinT1());
    act(() => court(result).suggestion!.onStart());
    act(() => result.current.session.notInRotationVM[0].onAction());
    expect(waiter(result, name).skipped).toBe(0);
  });

  it("says 'Match cancelled' for a live match and 'Match deleted' for a finished one", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => court(result).suggestion!.onStart());
    act(() => result.current.matches.matchLogVM[0].onDelete());
    act(() => result.current.confirm.onConfirm());
    expect(toast(result)).toBe(copy.toast.matchCancelled);

    act(() => court(result).suggestion!.onStart());
    at(60_000);
    act(() => court(result).match!.onWinT1());
    act(() => result.current.matches.matchLogVM[0].onDelete());
    act(() => result.current.confirm.onConfirm());
    expect(toast(result)).toBe(copy.toast.matchDeleted);
  });

  it("a result tap in the first moment of a match is held back, with a message saying why", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => court(result).suggestion!.onStart());
    at(300);
    act(() => court(result).match!.onWinT1());
    expect(court(result).state).toBe("playing");
    expect(toast(result)).toBe(copy.toast.resultTooSoon);
    at(700);
    act(() => court(result).match!.onWinT1());
    expect(result.current.header.matchesCompleted).toBe(1);
  });

  it("Keep on a guessed tier says so when it re-picks the planned match", () => {
    const state = saved();
    // enough people waiting that the plan is locked (a preview re-picks on any change anyway)
    state.players.push(...["Ika", "Joko", "Kiki", "Lala", "Mira"].map((n, i) => makeBlankPlayer("q" + i, n, "B", "ready")));
    state.players[0] = { ...state.players[0], tierUnconfirmed: true };
    const played = { id: "m" + (T0 - 600_000), round: 0, num: 1, courtId: "1", status: "completed", t1: ["p0", "p1"], t2: ["p2", "p3"], s1: 21, s2: 15, elapsedAtTick0: 0 };
    const planned = { team1: ["p0", "p4"], team2: ["p5", "p6"], seed: 0, reasons: [], balanceNote: null };
    localStorage.setItem(KEY, JSON.stringify({ ...state, matches: [played], completedCount: 1, queue: [planned] }));
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.session.tierChecks[0].onKeep());
    expect(toast(result)).toBe(copy.toast.tierKeptReplanned);
  });
});
