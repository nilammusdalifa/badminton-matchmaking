// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { copy } from "../../lib/copy";
import { useSessionStore, type SessionStore } from "../../hooks/useSessionStore";
import { SetupWizardModal } from "./SetupWizardModal";

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}

const props = (over: Partial<SessionStore["setup"]> = {}) =>
  ({
    open: true, step: 0, stepLabel: 1, progressWidth: "25%", name: "", schedule: "", onNameChange() {}, onScheduleChange() {}, reviewName: "", reviewSchedule: "",
    reviewConsequence: "", reviewHasHistory: false, canBack: false, isLast: false, close() {}, next() {}, back() {}, finish() {}, playersCount: 0, courtsCount: 2,
    newPlayerName: "", newPlayerLevel: "B", onNewPlayerNameChange() {}, setNewPlayerLevel() {}, onAddPlayer() {}, onAddPlayers() {}, rosterPlayers: [],
    onSavePlayer: () => true, onRemovePlayer() {}, lastSessionCount: 0, onSameAsLast() {}, onAddCourt() {}, onRemoveCourt() {}, courtHours: [], onSetCourtClosesAt() {},
    resultMode: "score", onSetResultMode() {}, pointsTo: 21, onSetPointsTo() {}, firstOpen: true,
    ...over,
  }) as unknown as SessionStore["setup"];

describe("F21: the first thing a new person reads says what the app is for", () => {
  afterEach(cleanup);

  it("the line is the one the owner asked for", () => {
    expect(copy.setup.tagline).toBe("Fair matches, scores and rankings for your badminton night.");
  });

  it("is shown on the first step of the very first set-up", () => {
    render(<SetupWizardModal {...props()} />);
    expect(screen.getByText(copy.setup.tagline)).toBeTruthy();
  });

  it("is not shown when starting a later night, or on the other steps", () => {
    render(<SetupWizardModal {...props({ firstOpen: false })} />);
    expect(screen.queryByText(copy.setup.tagline)).toBeNull();
    cleanup();
    render(<SetupWizardModal {...props({ step: 1 })} />);
    expect(screen.queryByText(copy.setup.tagline)).toBeNull();
  });
});

describe("F21: the store says when it is the first open", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is true with nothing saved, and false when starting a new session after a night", () => {
    const first = renderHook(() => useSessionStore());
    expect(first.result.current.setup.open).toBe(true);
    expect(first.result.current.setup.firstOpen).toBe(true);
    first.unmount();
    const players = ["a", "b", "c", "d"].map((id) => ({ id, name: id, level: "B", status: "ready", games: 0, wins: 0, losses: 0 }));
    localStorage.setItem(
      "smashmatch.v1",
      JSON.stringify({ players, matches: [], courts: [{ id: "1", name: "Court 1" }], completedCount: 0, totalEstimate: 0, sessionName: "N", sessionSchedule: "", sessionEnded: false, sessionResultMode: "winner", requestedPairs: [], history: [], photoReminderShown: false, queue: [], planAhead: true }),
    );
    const later = renderHook(() => useSessionStore());
    expect(later.result.current.setup.open).toBe(false);
    act(() => later.result.current.header.onOpenSetup());
    expect(later.result.current.setup.firstOpen).toBe(false);
  });
});
