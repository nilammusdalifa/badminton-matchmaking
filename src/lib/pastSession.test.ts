import { describe, expect, it } from "vitest";
import type { Match, Player } from "../types";
import { makeBlankPlayer, recomputePlayerStats, scoreLabel } from "./session";
import { parsePastSession } from "./library";
import { nightMatches, nightPlayers, nightStandings, nightWinners, snapshotNight } from "./pastSession";

const T0 = 1_798_000_000_000;
const player = (id: string, name: string, level: Player["level"], extra: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, name, level, "ready"), ...extra });
const done = (n: number, t1: [string, string], t2: [string, string], s1: number, s2: number, extra: Partial<Match> = {}): Match => ({
  id: "m" + (T0 + n * 600_000), round: 0, num: n, courtId: "1", status: "completed", t1, t2, s1, s2, elapsedAtTick0: 0, madeBy: "app", pointsTo: 21, ...extra,
});

const state = () => ({
  players: [
    player("a", "Andi", "A", { isHost: true, inRankings: false }),
    player("b", "Budi", "B", { tierUnconfirmed: true }),
    player("c", "Citra", "C"),
    player("d", "Dewi", "C"),
    player("e", "Eko", "B", { status: "expected" }),
  ],
  matches: [done(1, ["a", "b"], ["c", "d"], 21, 15), done(2, ["a", "c"], ["b", "d"], 12, 21, { counted: false, endedEarly: true, madeBy: "edited" })],
  courts: [{ id: "1", name: "Court 1" }],
  sessionName: "Wednesday",
  sessionSchedule: "Wed 19:00-22:00",
  sessionResultMode: "score" as const,
  pointsTo: 30,
});

describe("snapshotNight", () => {
  const now = T0 + 5 * 3_600_000;
  const night = snapshotNight({ state: state(), sessionId: "s77", now, savedFrom: "new" });

  it("keeps the link, name, schedule, rules and courts", () => {
    expect(night).toMatchObject({ sessionId: "s77", name: "Wednesday", schedule: "Wed 19:00-22:00", resultMode: "score", pointsTo: 30, kind: "full", savedFrom: "new", deletedAt: null });
    expect(night.courts).toEqual([{ id: "1", name: "Court 1" }]);
    expect(night.id).toMatch(/^n/);
  });

  it("lists who was there, with the tier that night and whether it was confirmed, and leaves out someone who never came", () => {
    expect(night.players.map((p) => p.id)).toEqual(["a", "b", "c", "d"]);
    expect(night.players.find((p) => p.id === "b")).toMatchObject({ tier: "B", confirmed: false, host: false });
    expect(night.players.find((p) => p.id === "a")).toMatchObject({ confirmed: true, host: true, inRankings: false });
  });

  it("keeps every match with teams by id, score, status, start time, points to and who made it", () => {
    expect(night.matches).toHaveLength(2);
    expect(night.matches[0]).toMatchObject({ id: "m" + (T0 + 600_000), num: 1, courtId: "1", status: "completed", t1: ["a", "b"], t2: ["c", "d"], s1: 21, s2: 15, startedAt: T0 + 600_000, endedAt: null, pointsTo: 21, resultMode: "score", madeBy: "app" });
    expect(night.matches[1]).toMatchObject({ madeBy: "edited", counted: false, endedEarly: true });
  });

  it("starts at the first match and ends when the night last had activity, else when it was saved", () => {
    expect(night.startedAt).toBe(T0 + 600_000);
    expect(night.endedAt).toBe(T0 + 1_200_000); // the last match started; nobody was stamped free later
    expect(snapshotNight({ state: { ...state(), matches: [] }, sessionId: "s77", now, savedFrom: "new" }).endedAt).toBe(now);
    const stamped = snapshotNight({ state: { ...state(), players: state().players.map((p) => ({ ...p, idleSince: T0 + 2_000_000 })) }, sessionId: "s77", now, savedFrom: "erase", linkMoved: true });
    expect(stamped.endedAt).toBe(T0 + 2_000_000);
    expect(stamped).toMatchObject({ savedFrom: "erase", linkMoved: true });
  });

  it("is plain data: nothing the browser can't save, no player stats", () => {
    expect(JSON.parse(JSON.stringify(night))).toEqual(night);
    expect(JSON.stringify(night)).not.toContain("recentForm");
  });
});

describe("reading a saved night back", () => {
  const night = snapshotNight({ state: state(), sessionId: "s77", now: T0 + 5 * 3_600_000, savedFrom: "new" });

  it("rebuilds players and matches the rankings can read", () => {
    expect(nightMatches(night).map((m) => m.num)).toEqual([1, 2]);
    const players = nightPlayers(night);
    expect(players.find((p) => p.id === "c")).toMatchObject({ games: 2 });
    expect(players.find((p) => p.id === "b")).toMatchObject({ tierUnconfirmed: true });
  });

  it("names the winners: first place, hosts left out, none when no one has enough games", () => {
    const standings = nightStandings(night);
    expect(standings.rows.length).toBe(4);
    expect(nightWinners(night)).toEqual([]); // two games each: too few to rank
    const many = snapshotNight({
      state: { ...state(), matches: [1, 2, 3, 4].map((n) => done(n, ["b", "c"], ["d", "a"], 21, 10)) },
      sessionId: "s77", now: T0 + 5 * 3_600_000, savedFrom: "new",
    });
    expect(nightWinners(many).length).toBeGreaterThan(0);
    expect(nightWinners(many)).not.toContain("Andi");
  });

  it("has no winner for a night that recorded no results", () => {
    const none = snapshotNight({ state: { ...state(), sessionResultMode: "none" as const }, sessionId: "s77", now: T0, savedFrom: "new" });
    expect(nightWinners(none)).toEqual([]);
  });
});

describe("the score is saved with the night (TC-74)", () => {
  // The players the store keeps carry no results: the score has to be worked out from the matches, as Rankings does.
  const withUncounted = () => {
    const s = state();
    return { ...s, players: [...s.players, player("f", "Fajar", "B")], matches: [...s.matches, done(3, ["f", "a"], ["c", "d"], 9, 21, { counted: false, endedEarly: true })] };
  };
  const night = snapshotNight({ state: withUncounted(), sessionId: "s77", now: T0 + 3_600_000, savedFrom: "new" });
  const shown = (id: string) => scoreLabel(recomputePlayerStats(withUncounted().players, withUncounted().matches).find((p) => p.id === id)!);

  it("each player who was ranked keeps the score the Rankings tab gave them at the end", () => {
    expect(withUncounted().players.every((p) => p.rankGames === 0)).toBe(true);
    for (const id of ["b", "c", "d"]) expect(night.players.find((p) => p.id === id)?.score, id).toBe(shown(id));
    // Budi won the one counted match, Citra and Dewi lost it
    expect(night.players.find((p) => p.id === "b")?.score).toBeGreaterThan(50);
    expect(night.players.find((p) => p.id === "c")?.score).toBeLessThan(50);
  });

  it("someone with no counted match, or kept out of the rankings, has no score", () => {
    expect(night.players.find((p) => p.id === "f")?.score).toBeUndefined();
    expect(night.players.find((p) => p.id === "a")?.score).toBeUndefined();
  });

  it("a night that doesn't record results keeps no scores", () => {
    const none = snapshotNight({ state: { ...withUncounted(), sessionResultMode: "none" as const }, sessionId: "s77", now: T0, savedFrom: "new" });
    expect(none.players.every((p) => p.score === undefined)).toBe(true);
  });

  it("survives being saved and read back, and an older night without scores stays without them", () => {
    const back = parsePastSession(JSON.parse(JSON.stringify(night)))!;
    expect(back.players.find((p) => p.id === "c")?.score).toBe(night.players.find((p) => p.id === "c")?.score);
    const old = JSON.parse(JSON.stringify(night));
    for (const p of old.players) delete p.score;
    expect(parsePastSession(old)!.players.every((p) => p.score === undefined)).toBe(true);
  });

  it("ignores a score that isn't a number from 0 to 100", () => {
    const bad = JSON.parse(JSON.stringify(night));
    bad.players[2].score = "high";
    bad.players[3].score = 400;
    const back = parsePastSession(bad)!;
    expect(back.players[2].score).toBeUndefined();
    expect(back.players[3].score).toBeUndefined();
  });
});
