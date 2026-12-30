// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeBlankPlayer } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

// QA TC-66: the scoring sheet asks before saving a score that isn't a finished game or can't happen.
const KEY = "smashmatch.v1";
const saved = (pointsTo: number) => ({
  players: Array.from({ length: 8 }, (_, i) => makeBlankPlayer("p" + i, "P" + i, "B", "ready")),
  matches: [],
  courts: [{ id: "1", name: "Court 1" }],
  completedCount: 0,
  totalEstimate: 0,
  sessionName: "Check",
  sessionSchedule: "",
  sessionEnded: false,
  sessionResultMode: "score",
  pointsTo,
  requestedPairs: [],
  history: [],
  photoReminderShown: false,
  queue: [],
});
function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}
type R = { current: ReturnType<typeof useSessionStore> };
const type = (n: number) => ({ target: { value: String(n) } }) as unknown as React.ChangeEvent<HTMLInputElement>;
function open(pointsTo: number) {
  localStorage.setItem(KEY, JSON.stringify(saved(pointsTo)));
  const r = renderHook(() => useSessionStore());
  act(() => r.result.current.session.courtsVM[0].suggestion!.onStart());
  act(() => r.result.current.session.courtsVM[0].match!.onEnterScore());
  return r.result as R;
}
const score = (r: R, a: number, b: number) => {
  act(() => r.current.scorekeeper.setT1(type(a)));
  act(() => r.current.scorekeeper.setT2(type(b)));
};

describe("scorekeeper score check (TC-66)", () => {
  beforeEach(() => vi.stubGlobal("localStorage", memoryStorage()));
  afterEach(() => vi.unstubAllGlobals());

  it("saves at once: 21-19, 22-20, 30-29", () => {
    const r = open(21);
    for (const [a, b] of [[21, 19], [22, 20], [30, 29]]) {
      score(r, a, b);
      expect(r.current.scorekeeper.isLikelyIncomplete, `${a}-${b}`).toBe(false);
    }
  });

  it("saves at once: 30-12 in a game to 30", () => {
    const r = open(30);
    score(r, 30, 12);
    expect(r.current.scorekeeper.isLikelyIncomplete).toBe(false);
  });

  it("asks: 21-20 and 29-28 are not finished", () => {
    const r = open(21);
    for (const [a, b] of [[21, 20], [29, 28]]) {
      score(r, a, b);
      expect(r.current.scorekeeper.isLikelyIncomplete, `${a}-${b}`).toBe(true);
      expect(r.current.scorekeeper.isImpossible).toBe(false);
    }
  });

  it("asks 'Check the score': 25-10 in a game to 21 can't happen", () => {
    const r = open(21);
    score(r, 25, 10);
    expect(r.current.scorekeeper.isLikelyIncomplete).toBe(true);
    expect(r.current.scorekeeper.isImpossible).toBe(true);
  });

  it("keeps ties blocked", () => {
    const r = open(21);
    score(r, 20, 20);
    expect(r.current.scorekeeper.isTie).toBe(true);
    expect(r.current.scorekeeper.isLikelyIncomplete).toBe(true);
  });

  it("judges by the match's own rule even when the setting changes later", () => {
    const r = open(30);
    act(() => r.current.manage.onSetPointsTo(21));
    score(r, 21, 19);
    expect(r.current.scorekeeper.isLikelyIncomplete).toBe(true);
  });

  it("game point follows the score, by the match's own rule (TC-77)", () => {
    const r = open(21);
    for (const [a, b, want] of [[20, 18, { a: true, b: false }], [20, 20, { a: false, b: false }], [21, 20, { a: true, b: false }], [29, 29, { a: true, b: true }]] as const) {
      score(r, a, b);
      expect(r.current.scorekeeper.gamePoint, `${a}-${b}`).toEqual(want);
    }
    const r30 = open(30);
    score(r30, 29, 10);
    expect(r30.current.scorekeeper.gamePoint).toEqual({ a: true, b: false });
  });
});
