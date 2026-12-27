// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "../test/memoryStorage";
import { useLibrary } from "./useLibrary";

const NOW = 1_798_000_000_000;
const save = (state: object) => localStorage.setItem("smashmatch.v1", JSON.stringify(state));
const base = { matches: [], courts: [], completedCount: 0, sessionName: "n", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score", requestedPairs: [], photoReminderShown: false, queue: [] };

describe("opening on a phone that holds a night saved by an older version", () => {
  beforeEach(() => vi.stubGlobal("localStorage", memoryStorage()));
  afterEach(() => vi.unstubAllGlobals());

  it("brings in what it can read and does not crash on what it can't", () => {
    save({
      ...base,
      players: [null, { id: "x" }, { id: "p1", name: "Andi", level: "A" }, { id: "p2", name: 7, level: "B" }, "Budi"],
      history: [null, { id: "h1" }, { id: "h2", name: "Old", schedule: "", endedAt: "not a date", completedCount: 3, playersCount: 8, courtsCount: 2 }, { id: "h3", name: "Ok", schedule: "", endedAt: new Date(NOW).toISOString(), completedCount: 1, playersCount: 4, courtsCount: 1, topRankings: [null, { rank: 1, name: "Andi", wins: 1, losses: 0 }] }],
    });
    const { result } = renderHook(() => useLibrary(true));
    expect(result.current.library.regulars.map((r) => r.name)).toEqual(["Andi"]);
    expect(result.current.library.sessions.map((s) => s.name).sort()).toEqual(["Ok", "Old"]);
  });

  it("opens with an empty library if the saved night is of a shape nobody expected", () => {
    save({ ...base, players: [{ id: "p1", name: "Andi", level: "A", tierUnconfirmed: { deeply: "odd" } }], history: "nope" });
    const { result } = renderHook(() => useLibrary(true));
    expect(Array.isArray(result.current.library.regulars)).toBe(true);
  });
});
