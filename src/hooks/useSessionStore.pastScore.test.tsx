// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Match, Player } from "../types";
import { addPastSession, emptyLibrary, writeLibrary, type PastSession } from "../lib/library";
import { snapshotNight } from "../lib/pastSession";
import { makeBlankPlayer, recomputePlayerStats } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

// QA TC-74: Past sessions show each player's saved score beside wins and losses, and can share the rankings picture.
const T0 = 1_798_000_000_000;
function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}
const done = (n: number, t1: [string, string], t2: [string, string], s1: number, s2: number): Match => ({
  id: "m" + (T0 + n * 1000), round: 0, num: n, courtId: "1", status: "completed", t1, t2, s1, s2, elapsedAtTick0: 0, madeBy: "app", pointsTo: 21, resultMode: "score",
});
const matches = [1, 2, 3, 4, 5, 6].map((n) => (n % 2 ? done(n, ["a", "b"], ["c", "d"], 21, 12) : done(n, ["a", "c"], ["b", "d"], 21, 15)));
const players = recomputePlayerStats(["a", "b", "c", "d"].map((id) => makeBlankPlayer(id, id.toUpperCase() + id, "B", "ready")) as Player[], matches);

function seed(stripScores: boolean): PastSession {
  const n = snapshotNight({ state: { players, matches, courts: [{ id: "1", name: "Court 1" }], sessionName: "Wednesday", sessionSchedule: "", sessionResultMode: "score", pointsTo: 21 }, sessionId: "s-old", now: T0 + 1e7, savedFrom: "new", id: "n1" });
  const night: PastSession = stripScores ? { ...n, players: n.players.map((p) => { const q = { ...p }; delete q.score; return q; }) } : n;
  const lib = addPastSession(emptyLibrary(), night);
  writeLibrary(lib);
  return night;
}
const empty = { players: [], matches: [], courts: [{ id: "1", name: "Court 1" }], completedCount: 0, totalEstimate: 0, sessionName: "Tonight", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score", pointsTo: 21, requestedPairs: [], history: [], photoReminderShown: false, queue: [] };

describe("a past session's scores (TC-74)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
    localStorage.setItem("smashmatch.v1", JSON.stringify(empty));
  });
  afterEach(() => vi.unstubAllGlobals());
  const detail = (r: { current: ReturnType<typeof useSessionStore> }) => r.current.library.past.detail("n1")!;

  it("a night saved with scores shows each ranked player's score beside the record", () => {
    const saved = seed(false);
    const { result } = renderHook(() => useSessionStore());
    const rows = detail(result).rankings;
    expect(rows.length).toBe(4);
    for (const row of rows) {
      expect(row.score).toBe(saved.players.find((p) => p.name === row.name)!.score);
      expect(typeof row.score).toBe("number");
    }
    expect(detail(result).canShareRankings).toBe(true);
  });

  it("an older night saved without scores gets them worked out from its saved matches, and can be shared", () => {
    const saved = seed(false);
    seed(true);
    const { result } = renderHook(() => useSessionStore());
    const rows = detail(result).rankings;
    for (const row of rows) expect(row.score).toBe(saved.players.find((p) => p.name === row.name)!.score);
    expect(detail(result).canShareRankings).toBe(true);
  });

  it("Share rankings opens the existing picture for that night, with the saved scores and the night's own name and date", () => {
    const saved = seed(false);
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.shareRankings.open).toBe(false);
    act(() => result.current.library.past.onShareRankings("n1"));
    const s = result.current.shareRankings;
    expect(s.open).toBe(true);
    expect(s.sessionName).toBe("Wednesday");
    expect(s.dateMs).toBe(saved.endedAt);
    expect(s.top.map((t) => t.name).sort()).toEqual(["Aa", "Bb", "Cc", "Dd"].sort());
    for (const t of s.top) expect(t.score).toBe(saved.players.find((p) => p.name === t.name)!.score);
    expect(s.top.map((t) => t.rank)).toEqual([1, 2, 3, 4]);
    expect(s.matchesCompleted).toBe(6);
    act(() => s.close());
    expect(result.current.shareRankings.open).toBe(false);
    expect(result.current.shareRankings.top).toEqual([]);
    expect(result.current.shareRankings.sessionName).toBe("Tonight");
  });

  it("won't open for a summary-only night", () => {
    const night = seed(false);
    const summary: PastSession = { ...night, kind: "summary", matches: [], summary: { completedCount: 6, playersCount: 4, courtsCount: 1, topRankings: [{ rank: 1, name: "Aa", wins: 3, losses: 0 }] } };
    writeLibrary(addPastSession(emptyLibrary(), summary));
    const { result } = renderHook(() => useSessionStore());
    expect(detail(result).canShareRankings).toBe(false);
    act(() => result.current.library.past.onShareRankings("n1"));
    expect(result.current.shareRankings.open).toBe(false);
  });
});
