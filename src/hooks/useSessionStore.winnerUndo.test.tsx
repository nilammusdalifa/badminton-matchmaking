// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../lib/copy";
import { makeBlankPlayer } from "../lib/session";
import type { Match } from "../types";
import { useSessionStore } from "./useSessionStore";

// "Winner only" nights: one tap on "Team A won" saves the result. A wrong tap can be undone for a few seconds,
// and a saved winner can be changed later without deleting the match.
const KEY = "smashmatch.v1";
const names = ["Ana", "Budi", "Citra", "Dewi"];

const running = (over: Partial<Match> = {}): Match => ({
  id: "m1798000000000",
  round: 0,
  num: 1,
  courtId: "1",
  status: "in_progress",
  t1: ["p0", "p1"],
  t2: ["p2", "p3"],
  s1: 0,
  s2: 0,
  elapsedAtTick0: 0,
  resultMode: "winner",
  ...over,
});

function save(matches: Match[], completedCount = 0, mode: "winner" | "score" = "winner") {
  localStorage.setItem(
    KEY,
    JSON.stringify({
      players: names.map((n, i) => makeBlankPlayer("p" + i, n, "B", "ready")),
      matches,
      courts: [{ id: "1", name: "Court 1" }],
      completedCount,
      totalEstimate: 0,
      sessionName: "Winner night",
      sessionSchedule: "",
      sessionEnded: false,
      sessionResultMode: mode,
      requestedPairs: [],
      history: [],
      photoReminderShown: false,
      queue: [],
      planAhead: true,
    }),
  );
}

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}

type R = { current: ReturnType<typeof useSessionStore> };
const match = (r: R) => r.current.session.courtsVM[0].match!;
const logged = (r: R) => r.current.matches.matchLogVM[0];

describe("winner only: a wrong tap", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("offers Undo with the saved message", () => {
    save([running()]);
    const { result } = renderHook(() => useSessionStore());
    act(() => match(result).onWinT1());
    expect(logged(result).status).toBe("completed");
    expect(result.current.toast.message).toBe(copy.toast.resultSaved);
    expect(result.current.toast.undo?.label).toBe(copy.toast.undo);
  });

  it("Undo puts the match back on the court, as if the tap never happened", () => {
    save([running()]);
    const { result } = renderHook(() => useSessionStore());
    act(() => match(result).onWinT1());
    expect(result.current.session.courtsVM[0].match).toBeFalsy();
    act(() => result.current.toast.undo!.run());
    expect(match(result).matchNumber).toBe(1);
    expect(logged(result).status).toBe("in_progress");
    expect(logged(result).winner).toBeNull();
    expect(result.current.toast.message).toBeNull();
    expect(result.current.toast.undo).toBeNull();
    // and it can be finished again, correctly
    act(() => match(result).onWinT2());
    expect(logged(result).winner).toBe("t2");
  });

  it("Undo is there for 6 seconds, then the result stands", () => {
    save([running()]);
    const { result } = renderHook(() => useSessionStore());
    act(() => match(result).onWinT1());
    act(() => void vi.advanceTimersByTime(5900));
    expect(result.current.toast.undo).not.toBeNull();
    act(() => void vi.advanceTimersByTime(200));
    expect(result.current.toast.undo).toBeNull();
    expect(result.current.toast.message).toBeNull();
    expect(logged(result).status).toBe("completed");
  });

  it("another message takes Undo away, so it can never undo something older than the screen shows", () => {
    save([running()]);
    const { result } = renderHook(() => useSessionStore());
    act(() => match(result).onWinT1());
    act(() => result.current.manage.onAddPlayers(["Eka"]));
    expect(result.current.toast.undo).toBeNull();
  });

  it("a score-mode result has no Undo", () => {
    save([running({ resultMode: "score" })], 0, "score");
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.toast.undo).toBeNull();
  });
});

describe("winner only: changing a saved winner", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("flips the winner and keeps the match, so the rankings follow", () => {
    save([running({ status: "completed", s1: 1, s2: 0 })], 1);
    const { result } = renderHook(() => useSessionStore());
    expect(logged(result).winner).toBe("t1");
    expect(logged(result).onChangeWinner).toBeTypeOf("function");
    const wins = (name: string) => result.current.rankings.rankingsVM.find((r) => r.name === name)?.wins;
    expect(wins("Ana")).toBe(1);
    act(() => logged(result).onChangeWinner!());
    expect(result.current.matches.matchLogVM).toHaveLength(1);
    expect(logged(result).winner).toBe("t2");
    expect(wins("Ana")).toBe(0);
    expect(wins("Citra")).toBe(1);
    expect(result.current.toast.message).toBe(copy.toast.winnerChanged);
  });

  it("is only offered for a counted winner-only result", () => {
    save([running({ status: "completed", s1: 21, s2: 10, resultMode: "score" })], 1, "score");
    const { result } = renderHook(() => useSessionStore());
    expect(logged(result).onChangeWinner).toBeUndefined();
  });
});
