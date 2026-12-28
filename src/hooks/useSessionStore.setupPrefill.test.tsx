// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeBlankPlayer } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}

// Last week's night: six players who played, two named courts (one with a closing time), win/lose scoring to 30.
const lastNight = () => ({
  players: ["a", "b", "c", "d", "e", "f"].map((id, i) => ({ ...makeBlankPlayer(id, "Player " + id.toUpperCase(), i % 2 ? "A" : "C", "ready"), games: 5, wins: 3, losses: 2, pointsFor: 100 })),
  matches: [],
  courts: [{ id: "1", name: "Court A", closesAt: "21:00", paused: true }, { id: "2", name: "Court B" }],
  completedCount: 4, totalEstimate: 0, sessionName: "Wednesday", sessionSchedule: "19:00–21:00", sessionEnded: false, sessionResultMode: "winner" as const,
  pointsTo: 30, requestedPairs: [], history: [], photoReminderShown: false, queue: [], planAhead: true,
});

describe("starting a new session from last time", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
    localStorage.setItem("smashmatch.v1", JSON.stringify(lastNight()));
  });
  afterEach(() => vi.unstubAllGlobals());

  const open = () => {
    const hook = renderHook(() => useSessionStore());
    act(() => hook.result.current.header.onOpenSetup());
    return hook;
  };

  it("opens with last time's courts, scoring mode and points already in place", () => {
    const { result } = open();
    expect(result.current.setup.courtsCount).toBe(2);
    expect(result.current.setup.courtHours.map((c) => c.name)).toEqual(["Court A", "Court B"]);
    expect(result.current.setup.resultMode).toBe("winner");
    expect(result.current.setup.pointsTo).toBe(30);
  });

  it("does not carry a closing time or a pause: those belonged to last night's booking", () => {
    const { result } = open();
    expect(result.current.setup.courtHours.map((c) => c.closesAt)).toEqual(["", ""]);
  });

  it("starts with no players, and offers 'Same as last session' with how many that is", () => {
    const { result } = open();
    expect(result.current.setup.rosterPlayers).toHaveLength(0);
    expect(result.current.setup.lastSessionCount).toBe(6);
  });

  it("'Same as last session' puts last time's players in, checked in as expected, with fresh stats", () => {
    const { result } = open();
    act(() => result.current.setup.onSameAsLast());
    expect(result.current.setup.rosterPlayers.map((p) => p.name)).toEqual(["Player A", "Player B", "Player C", "Player D", "Player E", "Player F"]);
    expect(result.current.manage.managePlayersVM.map((p) => p.level)).toEqual(["C", "A", "C", "A", "C", "A"]); // tiers are kept
    expect(result.current.manage.managePlayersVM.every((p) => p.gamesLabel.startsWith("0"))).toBe(true);
  });

  it("pressing it twice, or after adding someone by hand, never doubles a name", () => {
    const { result } = open();
    act(() => result.current.setup.onNewPlayerNameChange({ target: { value: "Player B" } } as never));
    act(() => result.current.setup.onAddPlayer());
    act(() => result.current.setup.onSameAsLast());
    act(() => result.current.setup.onSameAsLast());
    expect(result.current.setup.rosterPlayers).toHaveLength(6);
  });

  it("is not offered on a first open: there is no last session", () => {
    localStorage.removeItem("smashmatch.v1");
    const { result } = open();
    expect(result.current.setup.lastSessionCount).toBe(0);
  });

  it("closing the wizard still brings last night back untouched", () => {
    const { result } = open();
    act(() => result.current.setup.onSameAsLast());
    act(() => result.current.setup.close());
    expect(result.current.manage.playersCount).toBe(6);
    expect(result.current.manage.courtsCount).toBe(2);
    expect(result.current.setup.open).toBe(false);
  });
});
