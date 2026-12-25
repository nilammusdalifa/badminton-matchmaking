import { describe, expect, it } from "vitest";
import type { Match, Player } from "../types";
import type { PersistedState } from "./persistence";
import { leavePlayer, makeBlankPlayer, setTier } from "./session";
import { mergeSessions } from "./syncMerge";

// Two devices editing the same session at once (audit 2026-12-25): every new or changed saved field survives a merge.
const T0 = 1_798_000_000_000;
const roster = (): Player[] => ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => ({ ...makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), idleSince: T0 }));
const doc = (over: Partial<PersistedState> = {}): PersistedState => ({
  players: roster(),
  matches: [],
  courts: [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }],
  completedCount: 0,
  totalEstimate: 0,
  sessionName: "Night",
  sessionSchedule: "",
  sessionEnded: false,
  sessionResultMode: "score",
  requestedPairs: [],
  history: [],
  photoReminderShown: false,
  queue: [],
  planAhead: true,
  ...over,
});
const started = (n: number, courtId: string, four: string[], extra: Partial<Match> = {}): Match => ({
  id: "m" + (T0 + n * 1000),
  round: 0,
  num: n,
  courtId,
  status: "in_progress",
  t1: [four[0], four[1]],
  t2: [four[2], four[3]],
  s1: 0,
  s2: 0,
  elapsedAtTick0: 0,
  ...extra,
});
const player = (d: PersistedState, id: string) => d.players.find((p) => p.id === id)!;

describe("merging the fields added by the audit", () => {
  it("tierSetAt: one device confirms a tier while another changes the same player's wait", () => {
    const base = doc({ matches: [started(1, "1", ["a", "b", "c", "d"], { status: "completed" })] });
    const mine = { ...base, players: setTier(base.players, "a", "A", base.matches, T0 + 5000) };
    const theirs = { ...base, players: base.players.map((p) => (p.id === "a" ? { ...p, skipped: 2 } : p)) };
    const merged = mergeSessions(base, mine, theirs).merged;
    expect(player(merged, "a")).toMatchObject({ level: "A", tierSetAt: T0 + 5000, skipped: 2 });
    expect("tierSince" in player(merged, "a")).toBe(false);
  });

  it("madeBy, requests and pointsTo: two devices each start a match, and both keep their own", () => {
    const base = doc({ pointsTo: 30 });
    const one = started(1, "1", ["a", "b", "c", "d"], { madeBy: "app", pointsTo: 30, requests: [["a", "b"]] });
    const two = started(2, "2", ["e", "f", "g", "h"], { madeBy: "edited", pointsTo: 30 });
    const merged = mergeSessions(base, { ...base, matches: [one] }, { ...base, matches: [two] }).merged;
    expect(merged.matches).toHaveLength(2);
    const byCourt = (c: string) => merged.matches.find((m) => m.courtId === c)!;
    expect(byCourt("1")).toMatchObject({ madeBy: "app", pointsTo: 30, requests: [["a", "b"]] });
    expect(byCourt("2")).toMatchObject({ madeBy: "edited", pointsTo: 30 });
    expect(byCourt("2").requests).toBeUndefined();
  });

  it("Leave with its place saved: one device taps Leave while another edits the player", () => {
    const base = doc();
    const mine = { ...base, players: leavePlayer(base.players, "c", T0 + 1000) };
    const theirs = { ...base, players: base.players.map((p) => (p.id === "c" ? { ...p, level: "A" as const } : p)) };
    const merged = mergeSessions(base, mine, theirs).merged;
    expect(player(merged, "c")).toMatchObject({ status: "left", level: "A", restUndo: { since: T0 + 1000, skipped: 0, idleSince: T0 } });
  });

  it("a requested pair that a cancelled match gave back merges as a set, once", () => {
    const base = doc({ requestedPairs: [["c", "d"]] });
    // device one puts the pair back (cancel), device two added the same pair again meanwhile
    const merged = mergeSessions(base, { ...base, requestedPairs: [["c", "d"], ["a", "b"]] }, { ...base, requestedPairs: [["c", "d"], ["a", "b"]] }).merged;
    expect(merged.requestedPairs).toEqual([["c", "d"], ["a", "b"]]);
  });
});
