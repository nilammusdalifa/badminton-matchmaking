// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CourtCard } from "../components/CourtCard";
import { copy } from "../lib/copy";
import { makeBlankPlayer } from "../lib/session";
import { renderText } from "../test/renderText";
import type { SkillLevel } from "../types";
import { useSessionStore } from "./useSessionStore";

const KEY = "smashmatch.v1";
const T0 = Date.UTC(2026, 11, 25, 19, 0, 0);
const NAMES = ["Ana", "Budi", "Citra", "Dewi", "Eko", "Fajar", "Gita", "Hadi"];
const LEVELS: SkillLevel[] = ["A", "C", "B", "D", "A", "C", "B", "D"];
const saved = () => ({
  players: NAMES.map((n, i) => makeBlankPlayer("p" + i, n, LEVELS[i], "ready")),
  matches: [],
  courts: [
    { id: "1", name: "Court 1" },
    { id: "2", name: "Court 2" },
  ],
  completedCount: 0,
  totalEstimate: 0,
  sessionName: "Rotation",
  sessionSchedule: "",
  sessionEnded: false,
  sessionResultMode: "winner",
  requestedPairs: [],
  history: [],
  photoReminderShown: false,
  queue: [],
  planAhead: true,
  hardGames: false,
});

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}

type R = { current: ReturnType<typeof useSessionStore> };
const court = (r: R, name: string) => r.current.session.courtsVM.find((c) => c.name === name)!;
const onCourt = (r: R, name: string) => {
  const m = court(r, name).match!;
  return [m.t1p1, m.t1p2, m.t2p1, m.t2p2];
};
const waiter = (r: R, name: string) => r.current.session.waitingVM.find((w) => w.name === name);

describe("eight players on two courts keep mixing", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem(KEY, JSON.stringify(saved()));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("starting Court 1 doesn't reset the games in a row of the four Court 2 is offering", () => {
    const { result } = renderHook(() => useSessionStore());
    // round 1 on both courts, both finish
    act(() => court(result, "Court 1").suggestion!.onStart());
    vi.setSystemTime(T0 + 1000);
    act(() => court(result, "Court 2").suggestion!.onStart());
    vi.setSystemTime(T0 + 15 * 60000);
    act(() => court(result, "Court 1").match!.onWinT1());
    act(() => court(result, "Court 2").match!.onWinT1());
    // round 2: everyone has one game in a row; starting Court 1 leaves Court 2's four at one
    const s = court(result, "Court 2").suggestion!;
    const court2 = [...s.team1Label.split(" & "), ...s.team2Label.split(" & ")];
    act(() => court(result, "Court 1").suggestion!.onStart());
    for (const name of court2) expect(waiter(result, name)!.consec).toBe(1);
  });

  it("when Court 1 finishes first it waits for Court 2, and the queue shows the mixed match next", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => court(result, "Court 1").suggestion!.onStart());
    // match ids come from the clock
    vi.setSystemTime(T0 + 1000);
    act(() => court(result, "Court 2").suggestion!.onStart());
    const group1 = onCourt(result, "Court 1");
    const group2 = onCourt(result, "Court 2");
    vi.setSystemTime(T0 + 15 * 60000);
    act(() => court(result, "Court 1").match!.onWinT1());

    const card = court(result, "Court 1");
    expect(card.suggestion!.waitFor).toBe("Court 2");
    expect(renderText(<CourtCard court={card} />)).toContain(copy.court.waitToMix("Court 2"));
    expect(renderText(<CourtCard court={card} readOnly />)).toContain(copy.court.waitToMix("Court 2"));
    // some of Court 2's four are in the mixed next match, and its card says so
    expect(court(result, "Court 2").playsAgain).toBe("next");
    expect(renderText(<CourtCard court={court(result, "Court 2")} />)).toContain(copy.court.playsNext);

    // the next match takes players from both groups, and the queue tags agree
    const next = result.current.session.queueVM[0];
    expect(next.next).toBe(true);
    const nextNames = [...next.team1Label.split(" & "), ...next.team2Label.split(" & ")];
    expect(nextNames.some((n) => group1.includes(n))).toBe(true);
    expect(nextNames.some((n) => group2.includes(n))).toBe(true);
    for (const n of nextNames.filter((x) => group1.includes(x))) expect(waiter(result, n)!.queueTag).toBe(copy.session.upNext);

    // when Court 2 finishes, both courts get mixed groups
    vi.setSystemTime(T0 + 18 * 60000);
    act(() => court(result, "Court 2").match!.onWinT1());
    for (const name of ["Court 1", "Court 2"]) {
      const sg = court(result, name).suggestion!;
      expect(sg.waitFor).toBeUndefined();
      const four = [...sg.team1Label.split(" & "), ...sg.team2Label.split(" & ")];
      expect(four.some((n) => group1.includes(n)) && four.some((n) => group2.includes(n))).toBe(true);
    }
  });

  it("Start anyway starts the same four", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => court(result, "Court 1").suggestion!.onStart());
    // match ids come from the clock
    vi.setSystemTime(T0 + 1000);
    act(() => court(result, "Court 2").suggestion!.onStart());
    const group1 = onCourt(result, "Court 1");
    vi.setSystemTime(T0 + 15 * 60000);
    act(() => court(result, "Court 1").match!.onWinT1());
    act(() => court(result, "Court 1").suggestion!.onStart());
    expect(court(result, "Court 1").state).toBe("playing");
    expect([...onCourt(result, "Court 1")].sort()).toEqual([...group1].sort());
  });
});
