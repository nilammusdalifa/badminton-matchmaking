import { describe, expect, it } from "vitest";
import type { Court, Match, Player } from "../types";
import type { PersistedState } from "./persistence";
import { applyAfterMatch, applyMatchStart, buildCounterSnapshot, cancelMatchPlayers, courtSuggestions, isSkipping, makeBlankPlayer, readyPool } from "./session";
import { mergeSessions } from "./syncMerge";

// Finding 2 (audit 2026-12-25, QA TC-14/TC-15): Skip next sits a player out of one whole match.
const roster = (n: number): Player[] => Array.from({ length: n }, (_, i) => makeBlankPlayer("p" + i, "P" + i, "B", "ready"));
const courts: Court[] = [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }];
const NOW = new Date(2026, 11, 25, 19, 30);
const match = (id: string, courtId: string, four: string[], status: Match["status"] = "in_progress"): Match => ({
  id, round: 0, num: 1, courtId, status, t1: [four[0], four[1]], t2: [four[2], four[3]], s1: 0, s2: 0, elapsedAtTick0: 0,
});
const skipping = (players: Player[], id: string) => players.map((p) => (p.id === id ? { ...p, skipNextRound: true } : p));

describe("Skip next", () => {
  it("a match starting without them is the one they skip: no sit-out counted, the skip stays", () => {
    const players = skipping(roster(10), "p9").map((p) => (p.id === "p9" ? { ...p, skipped: 1, consecutiveGames: 1 } : p));
    const out = applyMatchStart(players, [], ["p0", "p1", "p2", "p3"], false, "m1");
    const p9 = out.find((p) => p.id === "p9")!;
    expect(p9.skipped).toBe(1);
    expect(p9.skipNextRound).toBe(true);
    expect(p9.skipUntil).toBe("m1");
    expect(p9.consecutiveGames).toBe(0);
  });

  it("with both courts free, Court 2 doesn't offer the skipper once Court 1 starts", () => {
    let players = skipping(roster(10), "p0");
    const before = courtSuggestions(courts, players, [], [], {}, NOW);
    const ids = before["1"]!.four.map((p) => p.id);
    expect(ids).not.toContain("p0");
    players = applyMatchStart(players, [], ids, true, "m1");
    const m1 = match("m1", "1", ids);
    expect(courtSuggestions(courts, players, [m1], [], {}, NOW)["2"]!.four.map((p) => p.id)).not.toContain("p0");
  });

  it("the skip ends when that match finishes or is closed", () => {
    const m1 = match("m1", "1", ["p0", "p1", "p2", "p3"]);
    const players = applyMatchStart(skipping(roster(8), "p7"), [], ["p0", "p1", "p2", "p3"], false, "m1");
    expect(readyPool(players, [m1]).map((p) => p.id)).not.toContain("p7");
    const after = applyAfterMatch(players, m1, 1000);
    expect(after.find((p) => p.id === "p7")!.skipNextRound).toBe(false);
    expect(after.find((p) => p.id === "p7")!.skipUntil).toBeUndefined();
  });

  it("a skip waiting on a match that is gone (finished elsewhere, deleted or merged away) is over", () => {
    const p = { ...makeBlankPlayer("x", "X", "B", "ready"), skipNextRound: true, skipUntil: "m1" };
    expect(isSkipping(p, [match("m1", "1", ["a", "b", "c", "d"])])).toBe(true);
    expect(isSkipping(p, [match("m1", "1", ["a", "b", "c", "d"], "completed")])).toBe(false);
    expect(isSkipping(p, [])).toBe(false);
    expect(isSkipping({ ...p, skipUntil: undefined }, [])).toBe(true);
  });

  it("cancelling the match puts the skip back as it was", () => {
    const players = skipping(roster(8), "p7");
    const four = ["p0", "p1", "p2", "p3"];
    const m1 = { ...match("m1", "1", four), counterSnapshot: buildCounterSnapshot(players, [], four) };
    const started = applyMatchStart(players, [], four, false, "m1");
    const back = cancelMatchPlayers(started, m1, 5000).find((p) => p.id === "p7")!;
    expect(back.skipNextRound).toBe(true);
    expect(back.skipUntil).toBeUndefined();
    expect(back.skipped).toBe(0);
  });

  it("8 players on 2 courts: the skipper sits out Court 1's match, then plays; nobody stays skipped", () => {
    let players = skipping(roster(8), "p7");
    // before anything starts Court 2 doesn't offer the skipper either (so it doesn't change when Court 1 starts)
    const before = courtSuggestions(courts, players, [], [], {}, NOW);
    expect(before["2"]).toBeNull();
    const ids = before["1"]!.four.map((p) => p.id);
    players = applyMatchStart(players, [], ids, false, "m1");
    let matches = [match("m1", "1", ids)];
    // Court 2 has only three others: it waits for Court 1 rather than take the skipper
    expect(courtSuggestions(courts, players, matches, [], {}, NOW)["2"]).toBeNull();
    players = applyAfterMatch(players, matches[0], 1000);
    matches = [{ ...matches[0], status: "completed" }];
    expect(readyPool(players, matches).map((p) => p.id)).toContain("p7");
  });

  it("with no match running a skip can't wait for one: a court that can't fill without them takes them", () => {
    const players = skipping(roster(4), "p3");
    expect(courtSuggestions(courts.slice(0, 1), players, [], [], {}, NOW)["1"]!.four.map((p) => p.id)).toContain("p3");
  });

  it("two devices at once: one taps Skip next while the other starts a match, and both changes stay", () => {
    const base = { players: roster(8), matches: [], courts, completedCount: 0, totalEstimate: 0, sessionName: "N", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score", requestedPairs: [], history: [], photoReminderShown: false, queue: [], planAhead: true } as PersistedState;
    const mine = { ...base, players: skipping(base.players, "p7") };
    const four = ["p0", "p1", "p2", "p3"];
    const theirs = { ...base, players: applyMatchStart(base.players, [], four, false, "m1"), matches: [match("m1", "1", four)] };
    const merged = mergeSessions(base, mine, theirs).merged;
    const p7 = merged.players.find((p) => p.id === "p7")!;
    expect(p7.skipNextRound).toBe(true);
    // the match started without them on the other device, but they hadn't tapped Skip there yet: the skip still waits for a match
    expect(isSkipping(p7, merged.matches)).toBe(true);
  });
});
