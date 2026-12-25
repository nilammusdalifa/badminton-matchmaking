import { describe, expect, it } from "vitest";
import { copy } from "./copy";
import type { Match, Player, ResultMode, SkillLevel, Suggestion, QueueItem } from "../types";
import { matchesSinceTier, formOf, withoutForm, plannedChoices, nextMatchAllowed, pickerOptions, endRunningMatch, finishMatch, scoreWinnerLater, pendingScores, finishingPlayers, pickIntoSlots, isPlaying, readyPool, changeTier, buildTierChecks, tierLabel, setTier, splitPoints, handPickWarnings, joinRotation, priorityScore, rotationGames, isBehind, bestSplitGap, tierPointsOf, buildCounterSnapshot, cancelMatchPlayers, buildHighlights, shortName, dropStarted, planQueue, lockedCount, lockableWaiting, openCourts, resetPlayersForNewSession, applyAfterMatch, playerPriority, markReady, applyLiveScore, buildGamesPlayed, buildStandings, buildSessionSummary, expectedValue, gameValue, performanceScore, pointsShare, scoreLabel, winRate, applyMatchStart, buildSuggestion, canRemovePlayer, courtCloseReminders, courtsDueToPause, courtSuggestions, fewPlayersHint, initialsFor, isCourtClosingSoon, isCourtKeptOpen, isCourtPastClosing, keepCourtOpen, pairCounts, pickBalancedFoursome, pickFour, resetCourtsForNewSession, resumeCourt, scheduleEndTime, isFirstRun, liveScoreFor, makeBlankPlayer, nameTaken, photoReminderMinutes, rankPlayers, recomputePlayerStats, smallGroup, syncFingerprint, tinyGroup, withListDefaults } from "./session";

const player = (name: string): Player => makeBlankPlayer(name.toLowerCase(), name, "B", "ready");

const completed = (id: string, t1: [string, string], t2: [string, string], s1: number, s2: number): Match => ({
  id,
  round: 1,
  num: 1,
  courtId: "1",
  status: "completed",
  t1,
  t2,
  s1,
  s2,
  elapsedAtTick0: 0,
});

describe("rankings", () => {
  // Ana + Bo beat Cy + Di 21-15; Eka has not played.
  const players = ["Ana", "Bo", "Cy", "Di", "Eka"].map(player);
  const stats = recomputePlayerStats(players, [completed("m1", ["ana", "bo"], ["cy", "di"], 21, 15)]);

  it("rankPlayers gives no rank until players have 3 games, and none to players without games", () => {
    // one game each is 'not enough games yet': listed, but nobody is ranked
    const ranked = rankPlayers(stats);
    expect(ranked.map((r) => [r.player.name, r.rank])).toEqual([
      ["Ana", null],
      ["Bo", null],
      ["Cy", null],
      ["Di", null],
      ["Eka", null],
    ]);
    // the winners still sort ahead of the losers within the list
    expect(ranked.map((r) => r.player.name).slice(0, 2)).toEqual(["Ana", "Bo"]);
  });

  it("partner and opponent stats need at least two games and a win/loss", () => {
    // one game together / faced is noise, not a "favourite partner" or "tough opponent"
    expect(stats.find((p) => p.name === "Ana")!.favPartner).toBe("—");
    expect(stats.find((p) => p.name === "Cy")!.toughOpp).toBe("—");
    // Ana + Bo beat Cy + Di again, and Ana + Cy lose to Bo + Di
    const twice = recomputePlayerStats(players, [
      completed("m1", ["ana", "bo"], ["cy", "di"], 21, 15),
      completed("m2", ["ana", "bo"], ["cy", "di"], 21, 10),
      completed("m3", ["ana", "cy"], ["bo", "di"], 15, 21),
    ]);
    expect(twice.find((p) => p.name === "Ana")!.favPartner).toBe("Bo");
    expect(twice.find((p) => p.name === "Cy")!.toughOpp).not.toBe("—");
    expect(twice.find((p) => p.name === "Eka")!.favPartner).toBe("—");
  });

  it("rankPlayers leaves everyone unranked when the session doesn't record results", () => {
    const ppl = ["Ana", "Bo"].map(player);
    const s = recomputePlayerStats(ppl, [completed("a", ["ana", "bo"], ["x", "y"], 0, 0)]);
    expect(rankPlayers(s, "none").map((r) => r.rank)).toEqual([null, null]);
  });

  it("tracks points for and against, and how many different partners", () => {
    const ppl = ["Ana", "Bo", "Cy", "Di"].map(player);
    const s = recomputePlayerStats(ppl, [
      completed("m1", ["ana", "bo"], ["cy", "di"], 21, 15),
      completed("m2", ["ana", "cy"], ["bo", "di"], 18, 21),
    ]);
    const ana = s.find((p) => p.name === "Ana")!;
    expect([ana.pointsFor, ana.pointsAgainst, ana.partnersCount]).toEqual([39, 36, 2]);
  });
});

describe("opponent strength", () => {
  const tiered = (name: string, level: Player["level"]): Player => ({ ...player(name), level });
  const roster = [tiered("Ana", "A"), tiered("Bo", "A"), tiered("Cy", "B"), tiered("Di", "C")];

  it("is the other team's tier points minus their own, per counted game", () => {
    // A+A (6) vs B+C (3): the A pair played an easier match (-3), the others a harder one (+3)
    const s = recomputePlayerStats(roster, [completed("m1", ["ana", "bo"], ["cy", "di"], 21, 10)]);
    const edge = (n: string) => s.find((p) => p.name === n)!.oppEdge;
    expect([edge("Ana"), edge("Bo"), edge("Cy"), edge("Di")]).toEqual([-3, -3, 3, 3]);
  });

  it("averages over games, and uneven teams show up per game", () => {
    const s = recomputePlayerStats(roster, [
      completed("m1", ["ana", "bo"], ["cy", "di"], 21, 10),
      completed("m2", ["ana", "di"], ["bo", "cy"], 21, 19), // A+C (4) vs A+B (5)
    ]);
    expect(s.find((p) => p.name === "Ana")!.oppEdge).toBeCloseTo((-3 + 1) / 2);
    expect(s.find((p) => p.name === "Di")!.oppEdge).toBeCloseTo((3 + 1) / 2);
  });

  it("ignores a match that ended early and a player with no games", () => {
    const early = { ...completed("m1", ["ana", "bo"], ["cy", "di"], 5, 3), counted: false };
    expect(recomputePlayerStats(roster, [early]).every((p) => p.oppEdge === 0)).toBe(true);
  });
});

describe("standings", () => {
  // a player with a given record and points, in the rotation unless said otherwise
  const stat = (name: string, wins: number, losses: number, pf = 0, pa = 0, status: Player["status"] = "ready", extra: Partial<Player> = {}): Player => ({
    ...makeBlankPlayer(name.toLowerCase(), name, "B", status),
    games: wins + losses,
    rankGames: wins + losses,
    wins,
    losses,
    pointsFor: pf,
    pointsAgainst: pa,
    ...extra,
  });
  const tiered = (name: string, level: Player["level"]): Player => ({ ...player(name), level });
  const names = (rows: ReturnType<typeof rankPlayers>) => rows.map((r) => r.player.name);
  const section = (rows: ReturnType<typeof rankPlayers>, name: string) => rows.find((r) => r.player.name === name)!;

  it("smooths the win rate: everyone starts at 1 win, 1 loss", () => {
    expect(winRate({ wins: 1, rankGames: 1 })).toBeCloseTo(2 / 3);
    expect(winRate({ wins: 4, rankGames: 5 })).toBeCloseTo(5 / 7);
    expect(pointsShare({ pointsFor: 0, pointsAgainst: 0 })).toBe(0.5);
  });

  describe("who gets a rank", () => {
    it("1 game of 6 is 'not enough games yet': listed with a record, no rank number", () => {
      const rows = rankPlayers([stat("Nilam", 1, 0, 21, 10), stat("Novi", 4, 2, 120, 100), stat("Imat", 5, 0, 105, 60), stat("Yuni", 3, 1, 80, 60)]);
      expect(names(rows)).toEqual(["Imat", "Yuni", "Novi", "Nilam"]);
      expect(section(rows, "Nilam")).toMatchObject({ rank: null, medal: null, section: "tooFew" });
      expect(rows.filter((r) => r.section === "ranked").map((r) => r.rank)).toEqual([1, 2, 3]);
    });

    it("needs at least half as many games as the player with the most", () => {
      // 3 games qualifies against 6 (half) but not against 7
      expect(section(rankPlayers([stat("Busy", 4, 2), stat("Three", 3, 0)]), "Three").section).toBe("ranked");
      expect(section(rankPlayers([stat("Busy", 5, 2), stat("Three", 3, 0)]), "Three").section).toBe("tooFew");
    });

    it("needs at least 3 games even when everyone has few", () => {
      expect(rankPlayers([stat("A", 2, 0), stat("B", 1, 1)]).every((r) => r.section === "tooFew")).toBe(true);
    });

    it("lists players who haven't played at the end of that section", () => {
      const rows = rankPlayers([stat("Late", 0, 0), stat("A", 3, 0), stat("Short", 1, 0)]);
      expect(rows.map((r) => [r.player.name, r.section])).toEqual([["A", "ranked"], ["Short", "tooFew"], ["Late", "tooFew"]]);
    });

    it("the old order is gone: 1W-0L is below 4W-1L, 2W-0L above 2W-1L (once they all qualify)", () => {
      expect(names(rankPlayers([stat("One", 1, 0, 0, 0, "ready"), stat("Four", 4, 1)]))).toEqual(["Four", "One"]);
      expect(names(rankPlayers([stat("Two1", 3, 1), stat("Two0", 3, 0)]))).toEqual(["Two0", "Two1"]);
    });

    it("same record: bigger margins rank higher", () => {
      // both pairs win one and lose one; Ana + Bo won big and lost close
      const s = recomputePlayerStats(["Ana", "Bo", "Cy", "Di"].map(player), [
        completed("m1", ["ana", "bo"], ["cy", "di"], 21, 5),
        completed("m2", ["ana", "bo"], ["cy", "di"], 19, 21),
      ]);
      expect(names(rankPlayers(s))).toEqual(["Ana", "Bo", "Cy", "Di"]);
    });

    it("same scoreline: the pair that was weaker on paper ranks higher", () => {
      const roster = [tiered("Ana", "A"), tiered("Cy", "B"), tiered("Di", "C"), tiered("Ed", "B"), tiered("Fi", "B"), tiered("Gu", "B"), tiered("Hu", "B"), tiered("Io", "B")];
      const s = recomputePlayerStats(roster, [
        completed("m1", ["di", "ed"], ["fi", "gu"], 21, 15), // C+B (3) beats B+B (4)
        completed("m2", ["ana", "cy"], ["hu", "io"], 21, 15), // A+B (5) beats B+B (4)
      ]);
      expect(names(rankPlayers(s)).slice(0, 4)).toEqual(["Di", "Ed", "Ana", "Cy"]);
    });

    it("an equal score falls to the better win rate", () => {
      expect(names(rankPlayers([stat("Two1", 2, 1, 0, 0, "ready", { perf: 0.3 }), stat("Three0", 3, 0, 0, 0, "ready", { perf: 0.3 })]))).toEqual(["Three0", "Two1"]);
    });

    it("an equal win rate is a tie, not a lead: falls to games, then name", () => {
      expect(names(rankPlayers([stat("Zed", 2, 2, 80, 80), stat("Amy", 2, 2, 80, 80)]))).toEqual(["Amy", "Zed"]);
    });

    it("winner-only sessions: the nominal 1–0 makes a game worth just its result", () => {
      const s = recomputePlayerStats(["Ana", "Bo", "Cy", "Di"].map(player), [completed("m1", ["ana", "bo"], ["cy", "di"], 1, 0)]);
      // even teams expect ½: the winners are ½ above it, the losers ½ below
      expect(s.map((p) => p.perf)).toEqual([0.5, 0.5, -0.5, -0.5]);
      expect(names(rankPlayers(s, "winner"))).toEqual(["Ana", "Bo", "Cy", "Di"]);
    });

    it("a session without results has no ranking at all", () => {
      const rows = rankPlayers([stat("A", 2, 0), stat("B", 0, 1)], "none");
      expect(rows.map((r) => [r.rank, r.medal])).toEqual([[null, null], [null, null]]);
      expect(buildStandings([stat("A", 0, 0)], "none").early).toBe(false);
    });
  });

  describe("count in rankings", () => {
    const base = () => [stat("A", 4, 1, 100, 80), stat("B", 3, 2, 95, 90), stat("C", 3, 2, 90, 92), stat("D", 2, 3, 85, 95)];

    it("an excluded player goes under 'Not ranked', with their record, no rank or medal", () => {
      const rows = rankPlayers([...base(), stat("Raden", 5, 0, 105, 60, "ready", { inRankings: false })]);
      const raden = section(rows, "Raden");
      expect([raden.section, raden.rank, raden.medal]).toEqual(["notRanked", null, null]);
      expect(rows[rows.length - 1].player.name).toBe("Raden");
    });

    it("does not change anyone else's rank", () => {
      const without = rankPlayers(base()).filter((r) => r.section === "ranked").map((r) => [r.player.name, r.rank]);
      const withHost = rankPlayers([...base(), stat("Host", 0, 6, 10, 126, "ready", { inRankings: false })])
        .filter((r) => r.section === "ranked")
        .map((r) => [r.player.name, r.rank]);
      expect(withHost).toEqual(without);
    });

    it("is not counted in the most-games bar", () => {
      // the host played 12 games; without exclusion nobody with 5 would qualify (half of 12 is 6)
      const rows = rankPlayers([...base(), stat("Host", 7, 5, 200, 190, "ready", { inRankings: false })]);
      expect(section(rows, "A").section).toBe("ranked");
      expect(buildStandings([...base(), stat("Host", 7, 5, 200, 190, "ready", { inRankings: false })]).maxGames).toBe(5);
    });

    it("is not counted in the early check", () => {
      const players = [...base(), stat("Host", 0, 1, 0, 0, "ready", { inRankings: false })];
      expect(buildStandings(players).early).toBe(false);
    });
  });

  describe("early standings", () => {
    const night = (...extra: Player[]) => [stat("A", 5, 1, 120, 90), stat("B", 4, 2, 110, 100), stat("C", 3, 3, 100, 100), stat("D", 3, 3, 98, 101), ...extra];

    it("is not early at match 18 when only two players have 1 game each", () => {
      // 16 players in the rotation, 14 of them past 2 games
      const many = Array.from({ length: 12 }, (_, i) => stat("P" + i, 3, 2, 100, 95));
      const s = buildStandings([...night(), ...many, stat("Nilam", 1, 0, 21, 10), stat("Raden", 0, 1, 10, 21)]);
      expect(s.early).toBe(false);
      expect(s.rows.filter((r) => r.medal).map((r) => r.medal)).toEqual([1, 2, 3]);
    });

    it("is early while the leader has fewer than 3 games", () => {
      const s = buildStandings([stat("A", 2, 0), stat("B", 1, 1), stat("C", 1, 1), stat("D", 0, 2)]);
      expect(s.early).toBe(true);
      expect(s.rows.every((r) => r.medal === null)).toBe(true);
    });

    it("is early while fewer than 75% of the players in the rotation have played 2", () => {
      const s = buildStandings(night(stat("E", 1, 0), stat("F", 1, 0), stat("G", 0, 1)));
      expect(s.early).toBe(true); // 4 of 7 = 57%
      expect(s.rows.every((r) => r.medal === null)).toBe(true);
    });

    it("is not held up by someone who left or hasn't arrived", () => {
      const s = buildStandings(night(stat("Gone", 1, 0, 0, 0, "left"), stat("Later", 0, 0, 0, 0, "expected")));
      expect(s.early).toBe(false);
    });

    it("is not early before anything has been played", () => {
      expect(buildStandings([stat("A", 0, 0), stat("B", 0, 0)]).early).toBe(false);
    });

    it("gives medals to the first three ranked players only", () => {
      const s = buildStandings(night(stat("Nilam", 1, 0, 21, 5)));
      expect(s.rows.map((r) => r.medal)).toEqual([1, 2, 3, null, null]);
      expect(section(s.rows, "Nilam").section).toBe("tooFew");
    });
  });
});

describe("ranking score", () => {
  const tiered = (name: string, level: Player["level"]): Player => ({ ...player(name), level });
  const perfOf = (s: Player[], name: string) => s.find((p) => p.name === name)!.perf;

  it("a game is worth half its result, half the share of points; any win beats any loss", () => {
    expect(gameValue(21, 19)).toBeCloseTo(0.7625);
    expect(gameValue(19, 21)).toBeCloseTo(0.2375);
    expect(gameValue(21, 0)).toBe(1);
    expect(gameValue(15, 15)).toBe(0.5);
    expect(gameValue(0, 0)).toBe(0.5);
    // the closest possible win is still worth more than 0.75, the closest loss less than 0.25
    expect(gameValue(30, 29)).toBeGreaterThan(0.75);
    expect(gameValue(29, 30)).toBeLessThan(0.25);
  });

  it("expects ½ of even teams, 0.05 more per tier point stronger, within 0.2–0.8", () => {
    expect(expectedValue(4, 4)).toBe(0.5);
    expect(expectedValue(5, 4)).toBeCloseTo(0.55);
    expect(expectedValue(3, 4)).toBeCloseTo(0.45);
    expect(expectedValue(6, 2)).toBeCloseTo(0.7); // A+A vs C+C
    expect(expectedValue(2, 6)).toBeCloseTo(0.3);
    expect(expectedValue(6, 0)).toBeCloseTo(0.8); // A+A vs D+D, at the cap
    expect(expectedValue(0, 6)).toBeCloseTo(0.2);
  });

  it("adds up each game's value minus what the pairs' tiers expected", () => {
    const roster = [tiered("Ana", "A"), tiered("Bo", "B"), tiered("Cy", "B"), tiered("Di", "B")];
    // A+B (5) beats B+B (4) 21–15: worth 0.5 + 0.5·21/36, expected 0.55
    const s = recomputePlayerStats(roster, [completed("m1", ["ana", "bo"], ["cy", "di"], 21, 15)]);
    expect(perfOf(s, "Ana")).toBeCloseTo(0.5 + (0.5 * 21) / 36 - 0.55);
    expect(perfOf(s, "Bo")).toBeCloseTo(perfOf(s, "Ana"));
    expect(perfOf(s, "Cy")).toBeCloseTo(-perfOf(s, "Ana"));
  });

  it("uses the tiers as they are now, so changing a tier rescores the night", () => {
    const even = ["Ana", "Bo", "Cy", "Di"].map(player);
    const m = [completed("m1", ["ana", "bo"], ["cy", "di"], 21, 15)];
    const before = recomputePlayerStats(even, m);
    const after = recomputePlayerStats([tiered("Ana", "A"), ...even.slice(1)], m);
    expect(perfOf(after, "Ana")).toBeCloseTo(perfOf(before, "Ana") - 0.05);
    expect(perfOf(after, "Cy")).toBeCloseTo(perfOf(before, "Cy") + 0.05);
  });

  it("a player no longer on the roster counts as tier B, and doesn't break anything", () => {
    const s = recomputePlayerStats(["Ana", "Bo", "Cy"].map(player), [completed("m1", ["ana", "gone"], ["bo", "cy"], 21, 15)]);
    expect(perfOf(s, "Ana")).toBeCloseTo(0.5 + (0.5 * 21) / 36 - 0.5);
  });

  it("a match that ended early adds nothing", () => {
    const early = { ...completed("m1", ["ana", "bo"], ["cy", "di"], 9, 2), counted: false };
    expect(recomputePlayerStats(["Ana", "Bo", "Cy", "Di"].map(player), [early]).every((p) => p.perf === 0)).toBe(true);
  });

  it("starts everyone with 2 games as expected: one big win doesn't beat five good ones", () => {
    const one = { perf: 0.5, rankGames: 1 }; // a 21–0 win between even teams
    const five = { perf: 5 * (0.5 + (0.5 * 21) / 36 - 0.5), rankGames: 5 }; // five 21–15 wins
    expect(performanceScore(one)).toBeCloseTo(0.5 + 0.5 / 3);
    expect(performanceScore(five)).toBeGreaterThan(performanceScore(one));
    expect(performanceScore({ perf: 0, rankGames: 0 })).toBe(0.5);
  });

  it("shows as a whole number from 0 to 100, 50 being as expected", () => {
    expect(scoreLabel({ perf: 0, rankGames: 4 })).toBe(50);
    expect(scoreLabel({ perf: 1.2, rankGames: 4 })).toBe(70);
    expect(scoreLabel({ perf: 9, rankGames: 1 })).toBe(100);
    expect(scoreLabel({ perf: -9, rankGames: 1 })).toBe(0);
  });

  it("the session summary ranks by the session's own result mode", () => {
    const ppl = ["Ana", "Bo", "Cy", "Di"].map(player);
    const m = [1, 2, 3].map((i) => completed("m" + i, ["ana", "bo"], ["cy", "di"], 21, 15));
    const stats = recomputePlayerStats(ppl, m);
    const summary = (resultMode: ResultMode) => buildSessionSummary({ id: "s", name: "N", schedule: "", completedCount: 3, courtsCount: 1, players: stats, resultMode });
    expect(summary("score").topRankings.map((r) => r.name)).toEqual(["Ana", "Bo", "Cy", "Di"]);
    expect(summary("none").topRankings).toEqual([]);
  });
});

describe("a match that ended early", () => {
  const ppl = ["Ana", "Bo", "Cy", "Di"].map(player);
  const early: Match = { ...completed("e", ["ana", "bo"], ["cy", "di"], 9, 6), endedEarly: true, counted: false };

  it("counts as a game played but changes no record, points or partners", () => {
    const s = recomputePlayerStats(ppl, [early]);
    for (const p of s) {
      expect([p.games, p.rankGames, p.wins, p.losses, p.diff, p.pointsFor, p.pointsAgainst, p.partnersCount]).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
    }
  });

  it("leaves the other matches' stats alone", () => {
    const s = recomputePlayerStats(ppl, [completed("m1", ["ana", "bo"], ["cy", "di"], 21, 15), early]);
    const ana = s.find((p) => p.name === "Ana")!;
    expect([ana.games, ana.rankGames, ana.wins, ana.pointsFor]).toEqual([2, 1, 1, 21]);
  });

  it("does not put anyone first in the rankings", () => {
    const s = recomputePlayerStats(ppl, [early]);
    expect(rankPlayers(s).every((r) => r.rank === null)).toBe(true);
  });

  it("counts again once the result is counted (Fix Score → Count as final)", () => {
    const fixed: Match = { ...early };
    delete fixed.counted;
    delete fixed.endedEarly;
    const s = recomputePlayerStats(ppl, [{ ...fixed, s1: 21, s2: 6 }]);
    expect(s.find((p) => p.name === "Ana")!.wins).toBe(1);
  });
});

describe("rest or leave after the match", () => {
  const onCourt = { t1: ["a", "b"] as [string, string], t2: ["c", "d"] as [string, string] };
  const roster = () => ["a", "b", "c", "d", "e"].map((id) => makeBlankPlayer(id, id.toUpperCase(), "B", "ready"));

  it("applies the choice to the players in that match, then clears it", () => {
    const players = roster().map((p) => (p.id === "a" ? { ...p, afterMatch: "rest" as const } : p.id === "c" ? { ...p, afterMatch: "left" as const } : p.id === "e" ? { ...p, afterMatch: "rest" as const } : p));
    const out = applyAfterMatch(players, onCourt, 0);
    const get = (id: string) => out.find((p) => p.id === id)!;
    expect([get("a").status, get("a").pauseReason, get("a").afterMatch]).toEqual(["paused", "rest", undefined]);
    expect([get("c").status, get("c").afterMatch]).toEqual(["left", undefined]);
    // e wasn't in this match: its choice waits for its own match
    expect([get("e").status, get("e").afterMatch]).toEqual(["ready", "rest"]);
    expect(get("b").status).toBe("ready");
  });

  it("a new session forgets any choice that was never applied", () => {
    const [p] = resetPlayersForNewSession([{ ...makeBlankPlayer("a", "A", "B", "ready"), afterMatch: "rest" }]);
    expect(p.afterMatch).toBeUndefined();
  });
});

describe("games played list", () => {
  const withGames = (name: string, games: number, status: Player["status"] = "ready"): Player => ({ ...makeBlankPlayer(name.toLowerCase(), name, "B", status), games });

  it("lists everyone fewest first, with a warning for anyone 2+ behind", () => {
    const vm = buildGamesPlayed(
      [withGames("Nilam", 1), withGames("Raden", 1), withGames("Achmad", 3, "left"), withGames("Akbar", 4), withGames("Mariana", 4), withGames("Yuni", 4, "left"), withGames("Dadang", 5), withGames("Imat", 5), withGames("Fery", 0, "expected")],
      new Set(),
    );
    expect(vm.rows.map((r) => [r.games, r.text, r.status, r.warn])).toEqual([
      ["1", "Nilam", "in queue", true],
      ["1", "Raden", "in queue", true],
      ["3", "Achmad", "left", false],
      ["4", "Akbar · Mariana · Yuni (left)", null, false],
      ["5", "Dadang · Imat", null, false],
      ["–", "Fery", "not checked in", false],
    ]);
    expect(vm.behind).toBe(2);
    // not checked in is left out of the average
    expect(vm.average).toBe(Math.round(((1 + 1 + 3 + 4 + 4 + 4 + 5 + 5) / 8) * 10) / 10);
  });

  it("says who is on court", () => {
    const vm = buildGamesPlayed([withGames("A", 2), withGames("B", 5)], new Set(["a"]));
    expect(vm.rows[0]).toMatchObject({ text: "A", status: "on court", warn: true });
  });
});

describe("live scoring", () => {
  const live: Match = { ...completed("live", ["ana", "bo"], ["cy", "di"], 0, 0), status: "in_progress" };
  const done = completed("done", ["ana", "bo"], ["cy", "di"], 21, 15);

  it("applyLiveScore writes points to an in-progress match", () => {
    expect(applyLiveScore([live], live.id, 3, 1).find((m) => m.id === live.id)).toMatchObject({ s1: 3, s2: 1, status: "in_progress" });
  });

  it("applyLiveScore leaves completed matches untouched", () => {
    expect(applyLiveScore([done], done.id, 30, 0)[0]).toMatchObject({ s1: 21, s2: 15, status: "completed" });
  });

  it("applyLiveScore writes, deletes or keeps the serve", () => {
    const serve = { serving: "t2" as const, right: { t1: 1 as const, t2: 0 as const } };
    const withServe = applyLiveScore([live], live.id, 1, 0, serve)[0];
    expect(withServe.serve).toEqual(serve);
    expect(applyLiveScore([withServe], live.id, 2, 0)[0].serve).toEqual(serve);
    const cleared = applyLiveScore([withServe], live.id, 2, 0, null)[0];
    expect("serve" in cleared).toBe(false);
  });
});

describe("roster editing", () => {
  const players = ["Andi", "Budi", "Eka"].map(player);
  const [andi, , eka] = players;

  it("nameTaken matches case-insensitively and trims", () => {
    expect(nameTaken(players, " andi ")).toBe(true);
    expect(nameTaken(players, "Andi", andi.id)).toBe(false);
    expect(nameTaken(players, "Andi S")).toBe(false);
  });

  it("canRemovePlayer refuses players with any match", () => {
    const live: Match = { ...completed("live", ["andi", "budi"], ["x", "y"], 0, 0), status: "in_progress" };
    expect(canRemovePlayer(eka, [live])).toBe(true);
    expect(canRemovePlayer(andi, [live])).toBe(false);
    expect(canRemovePlayer({ ...eka, games: 1 }, [])).toBe(false);
  });
});

describe("first run", () => {
  it("isFirstRun is true only with no players and no courts", () => {
    expect(isFirstRun(0, 0)).toBe(true);
    expect(isFirstRun(10, 0)).toBe(false);
    expect(isFirstRun(0, 2)).toBe(false);
  });
});

describe("remote sync helpers", () => {
  const live: Match = { ...completed("live", ["a", "b"], ["c", "d"], 0, 0), status: "in_progress" };
  const done = completed("done", ["a", "b"], ["c", "d"], 21, 15);
  const doc = (matches: Match[], extra: object = {}) => ({ matches, sessionName: "Rabu", completedCount: 1, ...extra });

  it("syncFingerprint ignores live points on an in-progress match", () => {
    expect(syncFingerprint(doc([{ ...live, s1: 5, s2: 3 }, done]))).toBe(syncFingerprint(doc([live, done])));
  });

  it("syncFingerprint ignores the serve on an in-progress match", () => {
    const serve = { serving: "t1" as const, right: { t1: 0 as const, t2: 0 as const } };
    expect(syncFingerprint(doc([{ ...live, serve }, done]))).toBe(syncFingerprint(doc([live, done])));
  });

  it("syncFingerprint changes when anything other than live points changes", () => {
    const base = syncFingerprint(doc([live, done]));
    expect(syncFingerprint(doc([{ ...live, status: "completed" }, done]))).not.toBe(base);
    expect(syncFingerprint(doc([live, { ...done, s1: 20 }]))).not.toBe(base);
    expect(syncFingerprint(doc([live, done], { sessionName: "Kamis" }))).not.toBe(base);
  });

  it("liveScoreFor returns the score of an in-progress match only", () => {
    expect(liveScoreFor([{ ...live, s1: 7, s2: 4 }], "live")).toEqual({ s1: 7, s2: 4 });
    expect(liveScoreFor([done], "done")).toBeNull();
    expect(liveScoreFor([live], "missing")).toBeNull();
    expect(liveScoreFor([live], null)).toBeNull();
  });

  it("withListDefaults restores lists Firebase dropped because they were empty", () => {
    const merged = withListDefaults({ sessionName: "Rabu" } as { sessionName: string; requestedPairs?: [string, string][]; matches?: Match[] });
    expect(merged.requestedPairs).toEqual([]);
    expect(merged.matches).toEqual([]);
    expect(merged.sessionName).toBe("Rabu");
    const kept = withListDefaults({ matches: [done] });
    expect(kept.matches).toEqual([done]);
  });
});

describe("group photo reminder", () => {
  // local time on an arbitrary day
  const at = (h: number, m: number, dayOffset = 0) => new Date(2026, 8, 30 + dayOffset, h, m, 0, 0);

  it("counts down the last 30 minutes of a schedule", () => {
    expect(photoReminderMinutes("Rabu · 19:00–22:00", at(21, 30))).toBe(30);
    expect(photoReminderMinutes("Rabu · 19:00–22:00", at(21, 40))).toBe(20);
    expect(photoReminderMinutes("Rabu · 19:00–22:00", at(21, 59))).toBe(1);
  });

  it("stays quiet before the last 30 minutes and after the end", () => {
    expect(photoReminderMinutes("Rabu · 19:00–22:00", at(21, 20))).toBeNull();
    expect(photoReminderMinutes("Rabu · 19:00–22:00", at(22, 1))).toBeNull();
  });

  it("handles a session that ends after midnight", () => {
    expect(photoReminderMinutes("22:00–00:30", at(0, 5, 1))).toBe(25); // just after midnight
    expect(photoReminderMinutes("22:00–00:30", at(23, 50))).toBeNull(); // 40 minutes left
  });

  it("reads 12-hour times", () => {
    expect(photoReminderMinutes("7:00 PM – 10:00 PM", at(21, 40))).toBe(20);
    expect(photoReminderMinutes("7pm-10pm", at(21, 40))).toBe(20);
  });

  it("does nothing without a start and end time", () => {
    expect(photoReminderMinutes("", at(21, 40))).toBeNull();
    expect(photoReminderMinutes("Rabu malam", at(21, 40))).toBeNull();
    expect(photoReminderMinutes("Wed 12 Nov · 22:00", at(21, 40))).toBeNull();
    expect(photoReminderMinutes("25:00–26:00", at(21, 40))).toBeNull();
  });
});

describe("court closing", () => {
  const at = (h: number, m: number) => new Date(2026, 8, 30, h, m, 0, 0);
  const courtA = { id: "1", name: "Court A", closesAt: "22:00" };
  const courtB = { id: "2", name: "Court B", closesAt: "21:00" };
  const onB = (status: Match["status"], num = 1): Match => ({ id: "m" + num, round: 0, num, courtId: "2", status, t1: ["a", "b"], t2: ["c", "d"], s1: 0, s2: 0, elapsedAtTick0: 0 });
  const busyOnB = onB("in_progress");
  const none: Match[] = [];

  describe("reminder", () => {
    it("only flags the court that is about to close", () => {
      const r = courtCloseReminders([courtA, courtB], none, at(20, 55));
      expect(r.map((x) => x.courtId)).toEqual(["2"]);
      expect(r[0].minutesLeft).toBe(5);
    });

    it("stays quiet earlier than 10 minutes before closing", () => {
      expect(courtCloseReminders([courtA, courtB], none, at(20, 45))).toEqual([]);
    });

    it("keeps flagging after closing, for a while", () => {
      expect(courtCloseReminders([courtB], none, at(21, 20))[0].minutesLeft).toBeLessThanOrEqual(0);
      expect(courtCloseReminders([courtB], none, at(23, 30))).toEqual([]);
    });

    it("says when a match is still being played there", () => {
      expect(courtCloseReminders([courtB], [busyOnB], at(21, 0))[0].busy).toBe(true);
      expect(courtCloseReminders([courtB], none, at(21, 0))[0].busy).toBe(false);
    });

    it("skips paused courts and courts without a time", () => {
      expect(courtCloseReminders([{ ...courtB, paused: true }], none, at(21, 0))).toEqual([]);
      expect(courtCloseReminders([{ id: "3", name: "Court C" }], none, at(21, 0))).toEqual([]);
    });

    it("works across midnight", () => {
      const late = { id: "4", name: "Court D", closesAt: "00:05" };
      expect(courtCloseReminders([late], none, at(23, 58))[0].minutesLeft).toBe(7);
      expect(courtCloseReminders([late], none, at(23, 40))).toEqual([]);
      expect(courtCloseReminders([late], none, at(0, 20))[0].minutesLeft).toBeLessThanOrEqual(0);
    });

    it("ignores a malformed time", () => {
      expect(courtCloseReminders([{ ...courtB, closesAt: "25:00" }], none, at(21, 0))).toEqual([]);
    });
  });

  describe("closing soon", () => {
    it("starts 15 minutes before closing", () => {
      expect(isCourtClosingSoon(courtB, none, at(20, 44))).toBe(false);
      expect(isCourtClosingSoon(courtB, none, at(20, 45))).toBe(true);
      expect(isCourtClosingSoon(courtA, none, at(20, 45))).toBe(false);
    });

    it("does not apply to a paused court or one without a time", () => {
      expect(isCourtClosingSoon({ ...courtB, paused: true }, none, at(20, 50))).toBe(false);
      expect(isCourtClosingSoon({ id: "3", name: "C" }, none, at(20, 50))).toBe(false);
    });

    it("withholds suggestions from a closing court and lets the others use its players", () => {
      const players = Array.from({ length: 8 }, (_, i) => makeBlankPlayer("p" + i, "P" + i, "B", "ready"));
      const s = courtSuggestions([courtA, courtB], players, [], [], {}, at(20, 50));
      expect(Object.keys(s)).toEqual(["1"]);
      expect(s["1"]?.four).toHaveLength(4);
    });
  });

  describe("keep open", () => {
    it("allows exactly one more match, then the court closes", () => {
      const kept = keepCourtOpen(courtB, none);
      expect(isCourtClosingSoon(kept, none, at(20, 50))).toBe(false);
      expect(isCourtKeptOpen(kept, none, at(20, 50))).toBe(true);
      // the extra match starts: the court is busy, and once it is over it is no longer kept open
      expect(isCourtKeptOpen(kept, [onB("in_progress")], at(21, 10))).toBe(false);
      expect(courtsDueToPause([kept], [onB("in_progress")], at(21, 10))).toEqual([]);
      expect(courtsDueToPause([kept], [onB("completed")], at(21, 10)).map((c) => c.id)).toEqual(["2"]);
    });

    it("counts matches already played on the court, not just the extra one", () => {
      const played = [onB("completed", 1), onB("completed", 2)];
      const kept = keepCourtOpen(courtB, played);
      expect(courtsDueToPause([kept], played, at(21, 5))).toEqual([]);
      expect(courtsDueToPause([kept], [...played, onB("completed", 3)], at(21, 30)).map((c) => c.id)).toEqual(["2"]);
    });

    it("can be extended again while the extra match runs", () => {
      const running = [onB("completed", 1), onB("in_progress", 2)];
      const kept = keepCourtOpen(keepCourtOpen(courtB, [onB("completed", 1)]), running);
      expect(courtsDueToPause([kept], [onB("completed", 1), onB("completed", 2)], at(21, 30))).toEqual([]);
    });

    it("also works on a paused court past closing, and reopens it", () => {
      const kept = keepCourtOpen({ ...courtB, paused: true }, [onB("completed")]);
      expect(kept.paused).toBeUndefined();
      expect(courtsDueToPause([kept], [onB("completed")], at(21, 30))).toEqual([]);
    });

    it("hides the closing reminder while it applies, and shows it again after", () => {
      const kept = keepCourtOpen(courtB, none);
      expect(courtCloseReminders([kept], none, at(20, 55))).toEqual([]);
      expect(courtCloseReminders([kept], [onB("in_progress")], at(21, 5))).toHaveLength(1);
    });

    it("is about that closing time only", () => {
      const kept = keepCourtOpen(courtB, none);
      expect(isCourtClosingSoon({ ...kept, closesAt: "21:30" }, none, at(21, 20))).toBe(true);
    });

    it("does nothing for a court without a closing time", () => {
      const c = { id: "3", name: "C" };
      expect(keepCourtOpen(c, none)).toEqual(c);
    });
  });

  describe("auto-pause", () => {
    it("pauses an idle court once its closing time is reached", () => {
      expect(courtsDueToPause([courtA, courtB], none, at(20, 59))).toEqual([]);
      expect(courtsDueToPause([courtA, courtB], none, at(21, 0)).map((c) => c.id)).toEqual(["2"]);
    });

    it("waits for the match on a court to finish", () => {
      expect(courtsDueToPause([courtB], [busyOnB], at(21, 10))).toEqual([]);
      expect(courtsDueToPause([courtB], [{ ...busyOnB, status: "completed" }], at(21, 10)).map((c) => c.id)).toEqual(["2"]);
    });

    it("leaves paused and time-less courts alone", () => {
      expect(courtsDueToPause([{ ...courtB, paused: true }, { id: "3", name: "C" }], none, at(21, 5))).toEqual([]);
    });

    it("resuming only unpauses: it does not keep the court open", () => {
      const resumed = resumeCourt({ ...courtB, paused: true });
      expect(resumed.paused).toBeUndefined();
      expect(resumed.keepOpenFor).toBeUndefined();
      // near closing it shows "closing soon" like any other court…
      expect(isCourtClosingSoon(resumed, none, at(20, 50))).toBe(true);
      expect(courtCloseReminders([resumed], none, at(20, 52))).toHaveLength(1);
      // …and past closing it would pause again, which is what Keep open is for
      expect(courtsDueToPause([resumed], none, at(21, 10))).toHaveLength(1);
      expect(isCourtPastClosing(resumed, at(21, 10))).toBe(true);
      expect(isCourtPastClosing(resumed, at(20, 50))).toBe(false);
    });

    it("a new session reopens courts and forgets overrides but keeps closing times", () => {
      const [c] = resetCourtsForNewSession([{ ...keepCourtOpen(courtB, [onB("completed")]), paused: true }]);
      expect(c).toEqual({ id: "2", name: "Court B", closesAt: "21:00" });
    });
  });
});

describe("schedule end time", () => {
  it("reads the end of a schedule", () => {
    expect(scheduleEndTime("Rabu · 19:00–22:00")).toBe("22:00");
    expect(scheduleEndTime("7pm-9:30pm")).toBe("21:30");
    expect(scheduleEndTime("22:00–00:30")).toBe("00:30");
  });
  it("is null without a start and an end", () => {
    expect(scheduleEndTime("")).toBeNull();
    expect(scheduleEndTime("Rabu malam")).toBeNull();
    expect(scheduleEndTime("Wed 12 Nov · 22:00")).toBeNull();
  });
});

describe("few players hint", () => {
  it("suggests fewer courts below 4 per court plus 2", () => {
    expect(fewPlayersHint(9, 2)).toBe("Only 9 players ready. Consider 1 court for now.");
    expect(fewPlayersHint(13, 3)).toBe("Only 13 players ready. Consider 2 courts for now.");
  });
  it("stays quiet with enough players, one court, or hardly anyone yet", () => {
    expect(fewPlayersHint(10, 2)).toBeNull();
    expect(fewPlayersHint(5, 1)).toBeNull();
    expect(fewPlayersHint(3, 2)).toBeNull();
    expect(fewPlayersHint(0, 2)).toBeNull();
  });
});

describe("who plays where", () => {
  const roster = (n: number) => Array.from({ length: n }, (_, i) => makeBlankPlayer("p" + i, "P" + String(i + 1).padStart(2, "0"), i < n / 3 ? "A" : i < (2 * n) / 3 ? "B" : "C", "ready"));
  const courts = [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }];
  const now = new Date(2026, 8, 30, 19, 0);

  it("gives each court a different four", () => {
    const s = courtSuggestions(courts, roster(12), [], [], {}, now);
    const ids = [...s["1"]!.four, ...s["2"]!.four].map((p) => p.id);
    expect(new Set(ids).size).toBe(8);
  });

  it("court 2's suggestion is what a fresh court-2-only calculation would not give", () => {
    // starting court 2 first must start court 2's four, not court 1's
    const s = courtSuggestions(courts, roster(12), [], [], {}, now);
    const alone = buildSuggestion(roster(12), [], [], [], 0)!;
    expect(s["2"]!.four.map((p) => p.id)).not.toEqual(alone.four.map((p) => p.id));
    expect(s["1"]!.four.map((p) => p.id)).toEqual(alone.four.map((p) => p.id));
  });

  it("does not send the same four straight back out", () => {
    let players = roster(12);
    const first = courtSuggestions(courts, players, [], [], {}, now);
    const m = (id: string, courtId: string, sug: NonNullable<(typeof first)[string]>, status: Match["status"]): Match => ({
      id, round: 0, num: 1, courtId, status, t1: [sug.team1[0].id, sug.team1[1].id], t2: [sug.team2[0].id, sug.team2[1].id], s1: status === "completed" ? 21 : 0, s2: status === "completed" ? 10 : 0, elapsedAtTick0: 0,
    });
    const matches: Match[] = [m("a", "1", first["1"]!, "completed"), m("b", "2", first["2"]!, "in_progress")];
    for (const match of matches) players = applyMatchStart(players, [], [...match.t1, ...match.t2]);
    const next = buildSuggestion(players, matches, [], [], 0)!;
    const firstFour = first["1"]!.four.map((p) => p.id).sort().join();
    expect(next.four.map((p) => p.id).sort().join()).not.toBe(firstFour);
  });

  it("counts partners and meetings over the whole session", () => {
    const matches: Match[] = [
      { id: "1", round: 0, num: 1, courtId: "1", status: "completed", t1: ["a", "b"], t2: ["c", "d"], s1: 21, s2: 1, elapsedAtTick0: 0 },
      { id: "2", round: 0, num: 2, courtId: "1", status: "in_progress", t1: ["a", "b"], t2: ["e", "f"], s1: 0, s2: 0, elapsedAtTick0: 0 },
    ];
    const { meet, partner } = pairCounts(matches);
    expect(partner.get("a|b")).toBe(2);
    expect(meet.get("a|b")).toBe(2);
    expect(meet.get("a|c")).toBe(1);
    expect(meet.get("c|e")).toBeUndefined();
  });

  it("splits teams away from repeat partners, but never A+A against C+C to do it", () => {
    const four = [makeBlankPlayer("a1", "A1", "A", "ready"), makeBlankPlayer("a2", "A2", "A", "ready"), makeBlankPlayer("c1", "C1", "C", "ready"), makeBlankPlayer("c2", "C2", "C", "ready")];
    // A1 & C2 and A2 & C1 have partnered before; the only fresh split is AA vs CC
    const repeats = new Map([["a1|c2", 3], ["a2|c1", 3], ["a1|c1", 3], ["a2|c2", 3]]);
    const { team1, team2 } = pickBalancedFoursome(four, repeats);
    expect(team1.map((p) => p.level).sort().join()).toBe("A,C");
    expect(team2.map((p) => p.level).sort().join()).toBe("A,C");
  });

  it("prefers a fresh split when the tiers allow it", () => {
    const four = [makeBlankPlayer("a1", "A1", "A", "ready"), makeBlankPlayer("a2", "A2", "A", "ready"), makeBlankPlayer("b1", "B1", "B", "ready"), makeBlankPlayer("b2", "B2", "B", "ready")];
    // A1+B2 / A2+B1 (the default split) has been played before; A1+B1 / A2+B2 is just as balanced
    const { team1, team2 } = pickBalancedFoursome(four, new Map([["a1|b2", 2], ["a2|b1", 2]]));
    const pairs = [team1, team2].map((t) => t.map((p) => p.id).sort().join("|"));
    expect(pairs.sort()).toEqual(["a1|b1", "a2|b2"]);
  });

  it("names the real reason for a pick, not just how teams were split", () => {
    const s = buildSuggestion(roster(12), [], [], [], 0)!;
    expect(s.reasons[0]).toMatch(/first in line|has waited/);
    expect(s.balanceNote).toMatch(/^Teams balanced by tier \(/);
  });
});

describe("rotation rules", () => {
  const roster = (n: number) => Array.from({ length: n }, (_, i) => makeBlankPlayer("p" + i, "P" + String(i + 1).padStart(2, "0"), "B", "ready"));
  const done = (id: string, ids: string[]): Match => ({ id, round: 0, num: 1, courtId: "1", status: "completed", t1: [ids[0], ids[1]], t2: [ids[2], ids[3]], s1: 21, s2: 10, elapsedAtTick0: 0 });
  const twoCourts = [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }];
  const at7 = new Date(2026, 8, 30, 19, 0);

  it("does not force the whole waiting group back on when everyone has waited a while", () => {
    // 16 ready, all waited 2 matches: a fixed cap of 2 would make all 16 must-plays and
    // take the first four in roster order, whoever they last played with
    const players = roster(16).map((p) => ({ ...p, skipped: 2 }));
    const meet = new Map<string, number>();
    for (const [a, b] of [["p0", "p1"], ["p0", "p2"], ["p0", "p3"], ["p1", "p2"], ["p1", "p3"], ["p2", "p3"]]) meet.set([a, b].sort().join("|"), 5);
    const four = pickFour(players, meet)!.map((p) => p.id);
    expect(four.filter((id) => ["p0", "p1", "p2", "p3"].includes(id)).length).toBeLessThanOrEqual(1);
  });

  it("still makes someone who has waited a quarter of the pool play", () => {
    const players = roster(8).map((p, i) => ({ ...p, skipped: i === 7 ? 2 : 0 }));
    expect(pickFour(players, new Map())!.map((p) => p.id)).toContain("p7");
  });

  it("holds hosts out of round 1 while enough others can play", () => {
    const players = roster(10).map((p, i) => (i < 2 ? { ...p, isHost: true } : p));
    const s = courtSuggestions(twoCourts, players, [], [], {}, at7);
    const played = [...s["1"]!.four, ...s["2"]!.four].map((p) => p.id);
    expect(played).toHaveLength(8);
    expect(played).not.toContain("p0");
    expect(played).not.toContain("p1");
  });

  it("keeps hosts on standby after round 1, however long they have waited", () => {
    const players = roster(10).map((p, i) => (i < 2 ? { ...p, isHost: true, skipped: 6 } : p));
    const round1 = [done("a", ["p2", "p3", "p4", "p5"]), done("b", ["p6", "p7", "p8", "p9"])];
    const s = courtSuggestions(twoCourts, players, round1, [], {}, at7);
    const played = [...s["1"]!.four, ...s["2"]!.four].map((p) => p.id);
    expect(played).toHaveLength(8);
    expect(played).not.toContain("p0");
    expect(played).not.toContain("p1");
  });

  it("a host fills in when a court is short of players", () => {
    const players = roster(12).map((p, i) => (i < 2 ? { ...p, isHost: true } : p));
    const started: Match[] = [done("a", ["p2", "p3", "p4", "p5"]), done("b", ["p6", "p7", "p8", "p9"])].map((m) => ({ ...m, status: "in_progress" as const }));
    // everyone else is on court; only the hosts and two others are left
    const s = buildSuggestion(players, started, [], [], 0)!;
    expect(s.four.map((p) => p.id).sort()).toEqual(["p0", "p1", "p10", "p11"]);
  });

  it("never leaves a court empty for a host: with too few others, hosts play", () => {
    const players = roster(6).map((p, i) => (i < 3 ? { ...p, isHost: true } : p));
    expect(buildSuggestion(players, [], [], [], 0)).not.toBeNull();
  });

  it("a host on standby is never flagged as behind", () => {
    expect(isBehind({ status: "ready", games: 0, isHost: true }, 5)).toBe(false);
    expect(isBehind({ status: "ready", games: 0 }, 5)).toBe(true);
  });

  it("a host on standby isn't counted as waiting to lock the plan", () => {
    const players = roster(12).map((p, i) => (i < 4 ? { ...p, isHost: true } : p));
    expect(lockableWaiting(players, [], [twoCourts[0]], at7, false)).toBe(4);
  });

  it("says 'New group' only once everyone ready has played", () => {
    const groups = [["p0", "p1", "p2", "p3"], ["p4", "p5", "p6", "p7"], ["p8", "p9", "p10", "p11"], ["p12", "p13", "p14", "p15"]];
    // one player from each earlier group has waited the longest, so they come up together
    const players = roster(16).map((p) => (["p0", "p4", "p8", "p12"].includes(p.id) ? { ...p, skipped: 3 } : p));
    const all = buildSuggestion(players, groups.map((g, i) => done("m" + i, g)), [], [], 0)!;
    expect(all.four.map((p) => p.id).sort()).toEqual(["p0", "p12", "p4", "p8"].sort());
    expect(all.reasons).toContain("New group");
    const someNeverPlayed = buildSuggestion(players, groups.slice(0, 3).map((g, i) => done("m" + i, g)), [], [], 0)!;
    expect(someNeverPlayed.reasons).not.toContain("New group");
  });
});

describe("matches planned ahead (Up next, Then)", () => {
  const now = new Date(2026, 8, 30, 19, 30);
  const courts = [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }];
  const roster = (n: number) => Array.from({ length: n }, (_, i) => makeBlankPlayer("p" + i, "P" + String(i + 1).padStart(2, "0"), "B", "ready"));
  const live = (id: string, ids: string[], courtId: string): Match => ({ id, round: 0, num: 1, courtId, status: "in_progress", t1: [ids[0], ids[1]], t2: [ids[2], ids[3]], s1: 0, s2: 0, elapsedAtTick0: 0 });
  // 16 players, both courts busy (Court 1 started first), 8 waiting
  const busy = () => {
    const matches = [live("a", ["p0", "p1", "p2", "p3"], "1"), live("b", ["p4", "p5", "p6", "p7"], "2")];
    return { matches, players: applyMatchStart(applyMatchStart(roster(16), [], ["p0", "p1", "p2", "p3"]), [matches[0]], ["p4", "p5", "p6", "p7"]) };
  };
  const plan = (over: Partial<Parameters<typeof planQueue>[0]> = {}) => {
    const { matches, players } = busy();
    return planQueue({ players, matches, courts, requestedPairs: [], existing: [], now, enabled: true, ...over });
  };
  const ids = (q: { team1: string[]; team2: string[] }) => [...q.team1, ...q.team2];

  it("plans one match per open court", () => {
    expect(plan()).toHaveLength(2);
    const three = [...courts, { id: "3", name: "Court 3" }];
    const matches = [live("a", ["p0", "p1", "p2", "p3"], "1"), live("b", ["p4", "p5", "p6", "p7"], "2"), live("c", ["p8", "p9", "p10", "p11"], "3")];
    let players = applyMatchStart(roster(24), [], ["p0", "p1", "p2", "p3"]);
    players = applyMatchStart(players, [matches[0]], ["p4", "p5", "p6", "p7"]);
    players = applyMatchStart(players, matches.slice(0, 2), ["p8", "p9", "p10", "p11"]);
    expect(planQueue({ players, matches, courts: three, requestedPairs: [], existing: [], now, enabled: true })).toHaveLength(3);
    expect(plan({ courts: [courts[0], { ...courts[1], paused: true }] })).toHaveLength(1);
    expect(plan({ courts: [courts[0], { ...courts[1], closesAt: "19:40" }] })).toHaveLength(1); // now = 19:30
  });

  it("15 players on 2 busy courts: Up next from the 7 waiting, Then may use the longest court", () => {
    const matches = [live("a", ["p0", "p1", "p2", "p3"], "1"), live("b", ["p4", "p5", "p6", "p7"], "2")];
    const players = applyMatchStart(applyMatchStart(roster(15), [], ["p0", "p1", "p2", "p3"]), [matches[0]], ["p4", "p5", "p6", "p7"]);
    const q = planQueue({ players, matches, courts, requestedPairs: [], existing: [], now, enabled: true });
    expect(q).toHaveLength(2);
    expect(ids(q[0]).every((id) => Number(id.slice(1)) >= 8)).toBe(true);
    expect(ids(q[1]).some((id) => ["p4", "p5", "p6", "p7"].includes(id))).toBe(false);
    expect(ids(q[1]).filter((id) => ids(q[0]).includes(id))).toEqual([]);
  });

  it("plans 'Up next' and 'Then' for 16 players on 2 busy courts, with four different players each", () => {
    const q = plan();
    expect(q).toHaveLength(2);
    for (const item of q) expect(new Set(ids(item)).size).toBe(4);
    // Up next comes from the waiting players only
    expect(ids(q[0]).every((id) => !["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7"].includes(id))).toBe(true);
    // Then shares nobody with Up next, and never uses the court that is still playing
    expect(ids(q[1]).filter((id) => ids(q[0]).includes(id))).toEqual([]);
    expect(ids(q[1]).some((id) => ["p4", "p5", "p6", "p7"].includes(id))).toBe(false);
  });

  it("'Then' can use the four on the court that has been playing longest", () => {
    // p12-p15 have played together three times and aren't overdue; with nobody else free,
    // putting them together again is the dull pick, so 'Then' mixes in the four about to finish
    const together = (n: number): Match => ({ ...live("old" + n, ["p12", "p13", "p14", "p15"], "1"), status: "completed", s1: 21, s2: 10 });
    const { matches, players } = busy();
    const tuned = players.map((p) => (["p12", "p13", "p14", "p15"].includes(p.id) ? { ...p, skipped: 0, games: 3 } : ["p8", "p9", "p10", "p11"].includes(p.id) ? { ...p, skipped: 1, games: 3 } : { ...p, games: 3 }));
    const q = planQueue({ players: tuned, matches: [together(1), together(2), together(3), ...matches], courts, requestedPairs: [], existing: [], now, enabled: true });
    expect(q).toHaveLength(2);
    expect(ids(q[1]).some((id) => ["p0", "p1", "p2", "p3"].includes(id))).toBe(true);
    // but never the court that started later
    expect(ids(q[1]).some((id) => ["p4", "p5", "p6", "p7"].includes(id))).toBe(false);
  });

  it("locks: a planned match stays as shown when other things change", () => {
    const q = plan();
    const { matches, players } = busy();
    // a late arrival checks in
    const more = [...players, makeBlankPlayer("late", "Late", "B", "ready")];
    expect(planQueue({ players: more, matches, courts, requestedPairs: [], existing: q, now, enabled: true })).toEqual(q);
  });

  it("re-picks a match when one of its players rests, and the match after it", () => {
    const q = plan();
    const { matches, players } = busy();
    const resting = players.map((p) => (p.id === q[0].team1[0] ? { ...p, status: "paused" as const } : p));
    const next = planQueue({ players: resting, matches, courts, requestedPairs: [], existing: q, now, enabled: true });
    expect(ids(next[0])).not.toContain(q[0].team1[0]);
    expect(ids(next[1])).not.toContain(q[0].team1[0]);
    expect(ids(next[1]).filter((id) => ids(next[0]).includes(id))).toEqual([]);
  });

  it("a Then that no longer fits is re-picked on its own, Up next stays", () => {
    const q = plan();
    const { matches, players } = busy();
    const resting = players.map((p) => (p.id === q[1].team2[1] ? { ...p, status: "paused" as const } : p));
    const next = planQueue({ players: resting, matches, courts, requestedPairs: [], existing: q, now, enabled: true });
    expect(next[0]).toEqual(q[0]);
    expect(ids(next[1])).not.toContain(q[1].team2[1]);
  });

  it("Shuffle re-picks one position and keeps the ones before it", () => {
    const q = plan();
    const { matches, players } = busy();
    const shuffled = planQueue({ players, matches, courts, requestedPairs: [], existing: q.slice(0, 1), now, enabled: true, seedAt: { index: 1, seed: 1 } });
    expect(shuffled[0]).toEqual(q[0]);
    expect(shuffled[1].seed).toBe(1);
  });

  it("12 players on 2 courts now plans both; switched off plans nothing", () => {
    const matches = [live("a", ["p0", "p1", "p2", "p3"], "1"), live("b", ["p4", "p5", "p6", "p7"], "2")];
    const players = applyMatchStart(applyMatchStart(roster(12), [], ["p0", "p1", "p2", "p3"]), [matches[0]], ["p4", "p5", "p6", "p7"]);
    expect(planQueue({ players, matches, courts, requestedPairs: [], existing: [], now, enabled: true })).toHaveLength(2);
    expect(plan({ enabled: false })).toEqual([]);
  });

  it("preview seeds re-pick only their own position", () => {
    const q = plan();
    const reseeded = plan({ existing: q.slice(0, 1), seeds: { 1: 3 } });
    expect(reseeded[0]).toEqual(q[0]);
    expect(reseeded[1].seed).toBe(3);
  });

  it("locks the whole plan only when 8+ wait; below that, or with Plan ahead off, nothing", () => {
    expect([lockedCount(2, true, 8), lockedCount(2, true, 7), lockedCount(3, true, 12), lockedCount(2, false, 20)]).toEqual([2, 0, 3, 0]);
  });

  it("openCourts: not paused and not closing soon", () => {
    const three = [courts[0], { ...courts[1], paused: true }, { id: "3", name: "Court 3", closesAt: "19:40" }, { id: "4", name: "Court 4", closesAt: "22:00" }];
    expect(openCourts(three, [], now).map((c) => c.id)).toEqual(["1", "4"]); // now = 19:30
  });

  it("lockableWaiting: ready pool minus four per idle open court, +1 when something is locked", () => {
    const { matches, players } = busy(); // 16 players, both courts busy, 8 waiting
    expect(lockableWaiting(players, matches, courts, now, false)).toBe(8);
    expect(lockableWaiting(players, matches, courts, now, true)).toBe(9);
    // Court 2 frees: its four are back in the pool (12), but the idle court takes four of them
    expect(lockableWaiting(players, [matches[0]], courts, now, false)).toBe(8);
    // a paused or closing-soon court is not open, so it takes nobody
    expect(lockableWaiting(players, [matches[0]], [courts[0], { ...courts[1], paused: true }], now, false)).toBe(12);
    expect(lockableWaiting(players, [matches[0]], [courts[0], { ...courts[1], closesAt: "19:40" }], now, false)).toBe(12); // now = 19:30
    // never negative
    expect(lockableWaiting(players, [], courts, now, false)).toBe(8);
    expect(lockableWaiting(players.slice(0, 5), [], courts, now, false)).toBe(0);
  });

  it("with one court open, plans one ahead at most", () => {
    const matches = [live("a", ["p0", "p1", "p2", "p3"], "1")];
    const players = applyMatchStart(roster(16), [], ["p0", "p1", "p2", "p3"]);
    const q = planQueue({ players, matches, courts: [courts[0], { ...courts[1], paused: true }], requestedPairs: [], existing: [], now, enabled: true });
    expect(q).toHaveLength(1);
  });

  it("free courts start the locked matches in order, and the rest are picked fresh", () => {
    const q = plan();
    const { players } = busy();
    const freeCourts = courts;
    const out = courtSuggestions(freeCourts, players.map((p) => ({ ...p })), [], [], {}, now, q);
    expect(out["1"]?.queueIndex).toBe(0);
    expect(out["2"]?.queueIndex).toBe(1);
    expect(out["1"]?.four.map((p) => p.id).sort()).toEqual(ids(q[0]).sort());
  });

  it("a locked match whose players aren't all free is skipped for a fresh pick", () => {
    const q = plan();
    const { players } = busy();
    const out = courtSuggestions([courts[0]], players.map((p) => (p.id === q[0].team1[0] ? { ...p, status: "paused" as const } : p)), [], [], {}, now, q);
    expect(out["1"]?.queueIndex).toBeUndefined();
    expect(out["1"]?.four.some((p) => p.id === q[0].team1[0])).toBe(false);
  });

  it("starting a match takes it out of the queue", () => {
    const q = plan();
    expect(dropStarted(q, ids(q[0]).reverse())).toEqual([q[1]]);
    expect(dropStarted(q, ["x", "y", "z", "w"])).toEqual(q);
  });

  it("the must-play cap also counts players about to join the pool", () => {
    // 8 in the pool, four of them waited 2: with a cap of 2 they are forced together again
    const pool = roster(8).map((p, i) => (i < 4 ? { ...p, skipped: 2 } : p));
    expect(pickFour(pool, new Map())!.map((p) => p.id).sort()).toEqual(["p0", "p1", "p2", "p3"]);
    const meet = new Map<string, number>();
    for (const [a, b] of [["p0", "p1"], ["p0", "p2"], ["p0", "p3"], ["p1", "p2"], ["p1", "p3"], ["p2", "p3"]]) meet.set([a, b].sort().join("|"), 3);
    expect(pickFour(pool, meet, 0, false, 4)!.map((p) => p.id).filter((id) => ["p0", "p1", "p2", "p3"].includes(id)).length).toBeLessThan(4);
  });
});

describe("share card extras", () => {
  const pl = (name: string, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(name.toLowerCase(), name, "B", "ready"), games: 4, rankGames: 4, wins: 2, losses: 2, ...over });

  describe("highlights", () => {
    it("🔥 needs a winning streak of 3 or more", () => {
      expect(buildHighlights([pl("Achmad", { recentForm: [-1, 1, 1, 1, 1], wins: 4 })])[0]).toMatchObject({ icon: "🔥", text: "Achmad · 4 wins in a row" });
      expect(buildHighlights([pl("Novi", { recentForm: [1, 1, -1, 1, 1] })]).some((h) => h.icon === "🔥")).toBe(false);
    });

    it("🔥 picks the longest streak, and ignores players with fewer than 3 games", () => {
      const out = buildHighlights([pl("A", { recentForm: [1, 1, 1] }), pl("B", { recentForm: [1, 1, 1, 1] }), pl("C", { rankGames: 2, recentForm: [1, 1, 1, 1, 1] })]);
      expect(out.find((h) => h.icon === "🔥")!.text).toMatch(/^B ·/);
    });

    it("🤝 needs a partnership that won at least 75% of 2+ games", () => {
      const good = pl("Novi", { favPartner: "Raden", favPartnerWin: 100, favPartnerGames: 3 });
      expect(buildHighlights([good]).find((h) => h.icon === "🤝")!.text).toBe("Novi & Raden · won 3 of 3");
      expect(buildHighlights([pl("Novi", { favPartner: "Raden", favPartnerWin: 50, favPartnerGames: 4 })]).some((h) => h.icon === "🤝")).toBe(false);
      expect(buildHighlights([pl("Novi", { favPartner: "Raden", favPartnerWin: 100, favPartnerGames: 1 })]).some((h) => h.icon === "🤝")).toBe(false);
    });

    it("🤝 names the pair alphabetically, by first name, so either player gives the same line", () => {
      const a = buildHighlights([pl("Raden", { favPartner: "Novi", favPartnerWin: 100, favPartnerGames: 2 })]);
      const b = buildHighlights([pl("Novi", { favPartner: "Raden", favPartnerWin: 100, favPartnerGames: 2 })]);
      expect(a[0].text).toBe(b[0].text);
      expect(buildHighlights([pl("Muhammad Alfarizi", { favPartner: "Siti Nurhaliza", favPartnerWin: 100, favPartnerGames: 2 })])[0].text).toBe("Muhammad & Siti · won 2 of 2");
    });

    it("💪 goes to the one player with the most games, and only from 4 games", () => {
      expect(buildHighlights([pl("A", { games: 6 }), pl("B", { games: 5 })]).find((h) => h.icon === "💪")!.text).toBe("A · 6 matches");
      expect(buildHighlights([pl("A", { games: 6 }), pl("B", { games: 6 })]).some((h) => h.icon === "💪")).toBe(false);
      expect(buildHighlights([pl("A", { games: 3 }), pl("B", { games: 2 })]).some((h) => h.icon === "💪")).toBe(false);
    });

    it("leaves out players who aren't in the rankings, and sessions without results", () => {
      expect(buildHighlights([pl("Host", { games: 9, inRankings: false, recentForm: [1, 1, 1, 1, 1] })])).toEqual([]);
      expect(buildHighlights([pl("A", { games: 9, recentForm: [1, 1, 1, 1, 1] })], "none")).toEqual([]);
    });

    it("each line is short enough for the card", () => {
      const out = buildHighlights([
        pl("Muhammad Alfarizi Pratama Wijaya", { games: 9, recentForm: [1, 1, 1, 1, 1], favPartner: "Siti Nurhaliza Putri", favPartnerWin: 100, favPartnerGames: 3 }),
      ]);
      expect(out.length).toBe(3);
      for (const h of out) expect(h.text.length).toBeLessThanOrEqual(30);
    });
  });

  describe("short names", () => {
    it("leaves a name that fits alone", () => {
      expect(shortName("Achmad", 12)).toBe("Achmad");
    });
    it("shortens a long full name to first name + last initial", () => {
      expect(shortName("Siti Nurhaliza Putri", 12)).toBe("Siti P.");
      expect(shortName("Muhammad Alfarizi Pratama", 13)).toBe("Muhammad P.");
    });
    it("cuts what still doesn't fit, with an ellipsis", () => {
      expect(shortName("Bartholomeus", 8)).toBe("Barthol…");
      expect(shortName("Bartholomeus Kristianto", 8).length).toBeLessThanOrEqual(8);
    });
  });
});

describe("avatar initials", () => {
  it("tells P01 and P02 apart", () => {
    expect(initialsFor("P01")).toBe("P1");
    expect(initialsFor("P02")).toBe("P2");
    expect(initialsFor("P12")).toBe("P12");
  });
  it("uses both first letters of a two-word name", () => {
    expect(initialsFor("Budi Santoso")).toBe("BS");
  });
  it("keeps the first two letters of a plain name", () => {
    expect(initialsFor("Andi")).toBe("AN");
    expect(initialsFor("")).toBe("?");
  });
});

describe("arrival order", () => {
  const at = (id: string, idleSince?: number, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id, "B", "ready"), ...(idleSince === undefined ? {} : { idleSince }), ...over });

  it("equal priority goes to whoever became free first; unknown times last", () => {
    const order = playerPriority([at("c", 300), at("x"), at("a", 100), at("b", 200)]).map((p) => p.id);
    expect(order).toEqual(["a", "b", "c", "x"]);
  });

  it("the same check-in time (Check In All) keeps roster order", () => {
    expect(playerPriority([at("p2", 50), at("p1", 50), at("p3", 50)]).map((p) => p.id)).toEqual(["p2", "p1", "p3"]);
  });

  it("waiting count still beats arrival time", () => {
    expect(playerPriority([at("early", 1), at("late", 999, { skipped: 1 })])[0].id).toBe("late");
  });

  it("round 1 suggests the first four to check in", () => {
    const players = ["h", "g", "f", "e", "d", "c", "b", "a"].map((id, i) => at(id, 1000 - i * 10)); // a checked in first
    const sug = buildSuggestion(players, [], [], [], 0)!;
    expect(sug.four.map((p) => p.id).sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("a saved or cancelled match stamps its four as free now", () => {
    const players = ["a", "b", "c", "d", "e"].map((id) => at(id, 5));
    const out = applyAfterMatch(players, { t1: ["a", "b"], t2: ["c", "d"] }, 777);
    expect(out.map((p) => p.idleSince)).toEqual([777, 777, 777, 777, 5]);
  });

  it("cancelling a mis-started match gives its four back their place in line", () => {
    // a-d checked in first (round 1); the match is started by mistake and cancelled
    const players = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id, i) => at(id, 100 + i * 10));
    const four = ["a", "b", "c", "d"];
    const match = { t1: ["a", "b"] as [string, string], t2: ["c", "d"] as [string, string], counterSnapshot: buildCounterSnapshot(players, [], four) };
    const started = applyMatchStart(players, [], four);
    const out = cancelMatchPlayers(started, match, 9999);
    expect(out.map((p) => p.idleSince)).toEqual(players.map((p) => p.idleSince));
    expect(out.map((p) => p.skipped)).toEqual(players.map((p) => p.skipped));
    // so the same four come up again
    expect(buildSuggestion(out, [], [], [], 0)!.four.map((p) => p.id).sort()).toEqual(four);
  });

  it("a match started before the snapshot kept arrival times still cancels cleanly", () => {
    const players = ["a", "b", "c", "d", "e"].map((id) => at(id, 5));
    const snapshot = buildCounterSnapshot(players, [], ["a", "b", "c", "d"]);
    // an older app version saved the snapshot without idleSince
    const old = Object.fromEntries(Object.entries(snapshot).map(([id, s]) => [id, { skipped: s.skipped, consecutiveGames: s.consecutiveGames, skipNextRound: s.skipNextRound, maxConsecutive: s.maxConsecutive }]));
    const started = applyMatchStart(players, [], ["a", "b", "c", "d"]);
    const out = cancelMatchPlayers(started, { t1: ["a", "b"], t2: ["c", "d"], counterSnapshot: old }, 777);
    expect(out.map((p) => p.idleSince)).toEqual([777, 777, 777, 777, 5]);
    expect(out.map((p) => p.skipped)).toEqual([0, 0, 0, 0, 0]);
  });

  it("the snapshot keeps arrival time only for the four, and leaves the key out when there is none", () => {
    const players = [at("a", 1), at("b", 2), at("c", 3), at("d"), at("e", 4)];
    const snapshot = buildCounterSnapshot(players, [], ["a", "b", "c", "d"]);
    expect(snapshot.a.idleSince).toBe(1);
    expect("idleSince" in snapshot.d).toBe(false); // Firebase rejects undefined values
    expect("idleSince" in snapshot.e).toBe(false); // not touched by the start, so not restored
  });

  it("markReady stamps the time; a new session clears it", () => {
    const p = markReady(makeBlankPlayer("a", "A", "B", "expected"), 42);
    expect([p.status, p.idleSince]).toEqual(["ready", 42]);
    expect(resetPlayersForNewSession([p])[0].idleSince).toBeUndefined();
  });
});

describe("hard games", () => {
  const T = (id: string, level: SkillLevel, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id, level, "ready"), ...over });
  // a1 has carried c1 twice (against two players who have since left); everyone else is fresh
  const history = [completed("h1", ["a1", "c1"], ["xb", "xc"], 21, 15), completed("h2", ["a1", "c1"], ["xb", "xc"], 21, 15)];
  const roster = () => [T("a1", "A"), T("a2", "A"), T("b1", "B"), T("b2", "B"), T("c1", "C"), T("c2", "C"), T("c3", "C"), T("c4", "C"), T("xb", "B", { status: "left" }), T("xc", "C", { status: "left" })];
  const four = (s: Suggestion | null) => s!.four.map((p) => p.id).sort();

  it("a hard game is due at the start: four free A/B players get an all-A/B match, noted for the umpire", () => {
    const sug = buildSuggestion(roster(), history, [], [], 0, { hardGames: true })!;
    expect(sug.hard).toBe(true);
    expect(four(sug)).toEqual(["a1", "a2", "b1", "b2"]);
    expect(sug.balanceNote).toMatch(/^Hard match · Teams balanced by tier/);
  });

  it("Shuffle on a hard game stays a hard game", () => {
    for (const seed of [1, 2, 3]) expect(buildSuggestion(roster(), history, [], [], seed, { hardGames: true })!.hard).toBe(true);
  });

  it("is off when the switch is off", () => {
    expect(buildSuggestion(roster(), history, [], [], 0, {})!.hard).toBeFalsy();
  });

  it("a C at must-play blocks it and plays", () => {
    const players = roster().map((p) => (p.id === "c3" ? { ...p, skipped: 5 } : p));
    const sug = buildSuggestion(players, history, [], [], 0, { hardGames: true })!;
    expect(sug.hard).toBeFalsy();
    expect(four(sug)).toContain("c3");
  });

  it("only one at a time: not while a hard game is on court or planned", () => {
    const players = [...roster(), T("a3", "A"), T("a4", "A"), T("b3", "B"), T("b4", "B")];
    const onCourt: Match = { ...completed("live", ["a3", "a4"], ["b3", "b4"], 0, 0), status: "in_progress" };
    expect(buildSuggestion(players, [...history, onCourt], [], [], 0, { hardGames: true })!.hard).toBeFalsy();
    expect(buildSuggestion(roster(), history, [], [], 0, { hardGames: true, hardPlanned: true })!.hard).toBeFalsy();
  });

  it("needs four A/B players who aren't on their third match in a row", () => {
    const players = roster().map((p) => (p.id === "b2" ? { ...p, consecutiveGames: 2 } : p));
    expect(buildSuggestion(players, history, [], [], 0, { hardGames: true })!.hard).toBeFalsy();
  });

  it("while a hard game is on, the other pick avoids an A with a C", () => {
    const players = [T("a9", "A"), T("b5", "B"), T("b6", "B"), T("c5", "C"), T("c6", "C"), T("c7", "C"), T("h1", "A"), T("h2", "A"), T("h3", "B"), T("h4", "B")];
    const onCourt: Match = { ...completed("live", ["h1", "h2"], ["h3", "h4"], 0, 0), status: "in_progress" };
    const ids = four(buildSuggestion(players, [onCourt], [], [], 0, { hardGames: true }));
    expect(ids.includes("a9") && ids.some((id) => id.startsWith("c"))).toBe(false);
  });

  it("a requested partner pair wins over a due hard game", () => {
    const sug = buildSuggestion(roster(), history, [["a1", "c2"]], [], 0, { hardGames: true })!;
    expect(sug.hard).toBeFalsy();
    expect(sug.team1.map((p) => p.id)).toEqual(["a1", "c2"]);
  });

  it("switching hard games off re-picks a locked planned hard game", () => {
    const courts = [{ id: "1", name: "Court 1" }];
    const now = new Date(2026, 9, 5, 19, 30);
    const q = planQueue({ players: roster(), matches: history, courts, requestedPairs: [], existing: [], now, enabled: true, hardGames: true });
    expect(q[0].hard).toBe(true);
    const off = planQueue({ players: roster(), matches: history, courts, requestedPairs: [], existing: q, now, enabled: true, hardGames: false });
    expect(off[0].hard).toBeFalsy();
  });

  describe("one at a time across courts", () => {
    const courts = [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }];
    const now = new Date(2026, 9, 5, 19, 30);
    // a1 and a3 are both due, and there are eight upper players: enough for two hard games
    const both = [...history, completed("h3", ["a3", "c2"], ["xb", "xc"], 21, 15), completed("h4", ["a3", "c2"], ["xb", "xc"], 21, 15)];
    const eight = () => [...roster(), T("a3", "A"), T("a4", "A"), T("b3", "B"), T("b4", "B")];

    it("a hard game picked for one court keeps the other court from getting one", () => {
      const out = courtSuggestions(courts, eight(), both, [], {}, now, [], true);
      expect(out["1"]!.hard).toBe(true);
      expect(out["2"]!.hard).toBeFalsy();
    });

    it("a planned hard game keeps the other court from getting one", () => {
      const planned = { team1: ["a1", "b1"] as [string, string], team2: ["a2", "b2"] as [string, string], seed: 0, reasons: [], balanceNote: null, hard: true };
      const out = courtSuggestions(courts, eight(), both, [], {}, now, [planned], true);
      expect(out["1"]!.queueIndex).toBe(0);
      expect(out["2"]!.hard).toBeFalsy();
    });

    it("a planned match marked hard that is no longer all A/B (a tier changed) does not block one", () => {
      // c4 was a B when this was planned; it can't start now (c4 is resting), so court 1 picks fresh
      const stale = { team1: ["a2", "b1"] as [string, string], team2: ["b2", "c4"] as [string, string], seed: 0, reasons: [], balanceNote: null, hard: true };
      const players = roster().map((p) => (p.id === "c4" ? { ...p, status: "paused" as const } : p));
      const out = courtSuggestions([courts[0]], players, history, [], {}, now, [stale], true);
      expect(out["1"]!.queueIndex).toBeUndefined();
      expect(out["1"]!.hard).toBe(true);
    });

    it("a kept planned hard game is re-picked once a tier change makes it not all A/B", () => {
      const q = planQueue({ players: roster(), matches: history, courts: [courts[0]], requestedPairs: [], existing: [], now, enabled: true, hardGames: true });
      expect(q[0].hard).toBe(true);
      const someone = q[0].team2[1];
      const demoted = roster().map((p) => (p.id === someone ? { ...p, level: "C" as const } : p));
      const next = planQueue({ players: demoted, matches: history, courts: [courts[0]], requestedPairs: [], existing: q, now, enabled: true, hardGames: true });
      expect(next[0].hard).toBeFalsy();
    });
  });

  it("with the switch on but no hard game planned or on court, an A with a C is not avoided", () => {
    // first four in line are an A and three Cs; nobody is due, so nothing is hard
    const players = [T("a9", "A"), T("c5", "C"), T("c6", "C"), T("c7", "C"), T("b5", "B")];
    const on = buildSuggestion(players, [], [], [], 0, { hardGames: true })!;
    const off = buildSuggestion(players, [], [], [], 0, {})!;
    expect(on.hard).toBeFalsy();
    expect(four(on)).toEqual(four(off));
    expect(on.four.map((p) => p.level)).toEqual(expect.arrayContaining(["A", "C"]));
    // equal costs go to the group that splits more evenly: A+C vs B+C, not A+C vs C+C
    expect(four(on)).toEqual(["a9", "b5", "c5", "c6"]);
  });

  describe("the match planned before a hard game", () => {
    // Court 1 (started first) has a1, who has carried twice; court 2 is all C. "Up next" comes from
    // the waiting players, where nobody is due; "Then" is the hard game once court 1 is back.
    const courts = [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }];
    const now = new Date(2026, 9, 5, 19, 30);
    const live = (id: string, courtId: string, t1: [string, string], t2: [string, string]): Match => ({ ...completed(id, t1, t2, 0, 0), courtId, status: "in_progress" });
    const levelOf = (id: string): SkillLevel => (id[0] === "a" ? "A" : id[0] === "b" ? "B" : "C");
    const setup = (waiting: string[], court1: [string, string, string, string] = ["a1", "b1", "c1", "c2"], court1Games = 0) => {
      const onCourt = (id: string) => T(id, levelOf(id), { consecutiveGames: 1 });
      const players = [
        ...court1.map((id) => ({ ...onCourt(id), games: court1Games })),
        ...["c3", "c4", "c5", "c6"].map((id) => ({ ...onCourt(id), games: 1 })), // a game in progress
        // they have played once, so the four coming off court will match them in games: the guard on level games compares games played
        ...waiting.map((id) => T(id, levelOf(id), { games: 1 })),
        T("xb", "B", { status: "left" }), T("xc", "C", { status: "left" }),
      ];
      const matches = [...history, live("live1", "1", [court1[0], court1[1]], [court1[2], court1[3]]), live("live2", "2", ["c3", "c4"], ["c5", "c6"])];
      return { players, matches, courts, requestedPairs: [] as [string, string][], now, enabled: true, hardGames: true };
    };
    const mixesAC = (item: { team1: string[]; team2: string[] }) => {
      const ids = [...item.team1, ...item.team2];
      return ids.some((id) => id.startsWith("a")) && ids.some((id) => id.startsWith("c"));
    };

    // court 1 has three upper players, so the hard game can be made either way;
    // left alone, "Up next" would be the first four in line: a2 with three Cs
    const court1: [string, string, string, string] = ["a1", "b1", "b6", "c1"];
    const waiting = ["a2", "c7", "c8", "c9", "c10", "b2"];

    it("is picked without an A and a C when it can be", () => {
      const q = planQueue({ ...setup(waiting, court1), existing: [] });
      expect(q[1].hard).toBe(true);
      expect(mixesAC(q[0])).toBe(false);
    });

    it("a locked one is left as it is", () => {
      const locked = { team1: ["a2", "c7"] as [string, string], team2: ["c8", "c9"] as [string, string], seed: 0, reasons: ["Set by the organizer"], balanceNote: null };
      const q = planQueue({ ...setup(waiting, court1), existing: [locked] });
      expect(q[0]).toEqual(locked);
      expect(q[1].hard).toBe(true);
    });

    it("with four upper players already in line the hard game is Up next, and the lower game follows", () => {
      const q = planQueue({ ...setup(["a2", "c7", "b2", "b3", "a3", "b4", "c8", "c9"], ["a1", "b1", "c1", "c2"], 1), existing: [] }); // everyone has played once
      expect(q[0].hard).toBe(true);
      expect(q[1].lower).toBe(true);
    });
  });

  it("pickFour fills around forced players who are not in the pool", () => {
    const pool = [T("p1", "B"), T("p2", "B"), T("p3", "B"), T("p4", "B")];
    const out = pickFour(pool, new Map(), 0, false, 0, { forced: [T("f1", "A"), T("f1", "A")] })!;
    expect(new Set(out.map((p) => p.id)).size).toBe(4);
    expect(out.map((p) => p.id)).toContain("f1");
  });

  it("an upper must-play on a third match in a row still plays the hard game", () => {
    // b2 is a must-play but left out of the candidates (third in a row); forced keeps them in
    const players = [...roster(), T("a3", "A")].map((p) => (p.id === "b2" ? { ...p, consecutiveGames: 2, skipped: 5 } : p));
    const sug = buildSuggestion(players, history, [], [], 0, { hardGames: true })!;
    expect(sug.hard).toBe(true);
    expect(new Set(four(sug)).size).toBe(4);
    expect(four(sug)).toEqual(expect.arrayContaining(["a1", "b2"]));
  });
});

describe("hard games: the wait guard (25 Nov, match 7)", () => {
  // The real night: 10 ready on one court, so must-play is at 3 waits. Timothy, Setyo, Geraldo and
  // Mario had each carried twice; Dadang (C) was first in line after waiting 2. The all-B game sent
  // him to a third wait (and Geraldo and Mario to a second match in a row).
  const T = (id: string, level: SkillLevel, skipped: number, consecutiveGames: number, games: number, status: Player["status"] = "ready"): Player => ({
    ...makeBlankPlayer(id, id, level, status),
    skipped,
    consecutiveGames,
    games,
  });
  const players = (dadangWaited: number) => [
    T("nilam", "A", 0, 0, 1, "paused"),
    T("arief", "A", 1, 0, 2),
    T("rifaldi", "C", 1, 0, 3),
    T("geraldo", "B", 0, 1, 3),
    T("setyo", "B", 1, 0, 2),
    T("ulfa", "C", 0, 1, 3),
    T("florencia", "D", 1, 0, 2),
    T("timothy", "B", 2, 0, 2),
    T("mario", "B", 0, 1, 3),
    T("dadang", "C", dadangWaited, 0, 2),
    T("arria", "D", 0, 1, 1),
  ];
  const history = [
    completed("m1", ["nilam", "geraldo"], ["mario", "rifaldi"], 30, 20),
    completed("m2", ["dadang", "ulfa"], ["timothy", "florencia"], 30, 27),
    completed("m3", ["arief", "mario"], ["rifaldi", "geraldo"], 30, 18),
    completed("m4", ["setyo", "ulfa"], ["timothy", "dadang"], 30, 25),
    completed("m5", ["arief", "florencia"], ["setyo", "rifaldi"], 30, 29),
    completed("m6", ["geraldo", "arria"], ["mario", "ulfa"], 28, 30),
  ];
  const opts = { singleCourt: true, hardGames: true };

  it("no hard game while a C one wait from must-play would be left out; the C plays", () => {
    const sug = buildSuggestion(players(2), history, [], [], 0, opts)!;
    expect(sug.hard).toBeFalsy();
    expect(sug.four.map((p) => p.id)).toContain("dadang");
  });

  it("the same night with Dadang one wait less still gets the hard game, from the upper players in line", () => {
    const sug = buildSuggestion(players(1), history, [], [], 0, opts)!;
    expect(sug.hard).toBe(true);
    expect(sug.four.every((p) => p.level === "A" || p.level === "B")).toBe(true);
    expect(sug.four.map((p) => p.id)).not.toContain("dadang");
  });
});

describe("groups that split evenly", () => {
  const T = (id: string, level: SkillLevel, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id, level, "ready"), ...over });
  const ids = (ps: Player[] | null) => ps!.map((p) => p.id).sort();

  it("bestSplitGap is the smallest tier gap any split of the four can reach", () => {
    expect(bestSplitGap([T("a", "A"), T("b", "B"), T("b2", "B"), T("c", "C")])).toBe(0); // A+C vs B+B
    expect(bestSplitGap([T("a", "A"), T("a2", "A"), T("b", "B"), T("c", "C")])).toBe(1); // A+C vs A+B
    expect(bestSplitGap([T("a", "A"), T("a2", "A"), T("a3", "A"), T("c", "C")])).toBe(2);
    expect(bestSplitGap([T("a", "A"), T("c", "C"), T("c2", "C"), T("c3", "C")])).toBe(2);
  });

  // six fresh players, all equal in line: every group of four costs the same
  const six = () => [T("a1", "A"), T("a2", "A"), T("a3", "A"), T("c1", "C"), T("b1", "B"), T("b2", "B")];

  it("between groups that cost the same, picks one that splits evenly", () => {
    const four = pickFour(six(), new Map())!;
    expect(ids(four)).toEqual(["a1", "a2", "b1", "b2"]);
    expect(bestSplitGap(four)).toBe(0);
  });

  it("never drops someone who has waited longer, even for a group that can't split evenly", () => {
    const pool = [T("c1", "C", { skipped: 1 }), T("a1", "A"), T("a2", "A"), T("a3", "A"), T("a4", "A")];
    const four = pickFour(pool, new Map())!;
    expect(ids(four)).toContain("c1");
    expect(bestSplitGap(four)).toBe(2);
  });

  it("while an A with a C is being avoided, the pick is the same as without balance", () => {
    // the first group in line without an A and a C, however unevenly it splits
    expect(ids(pickFour(six(), new Map(), 0, false, 0, { avoidAC: true }))).toEqual(["a1", "a2", "a3", "b1"]);
  });
});

describe("opponents for a requested pair", () => {
  const T = (id: string, level: SkillLevel, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id, level, "ready"), ...over });
  // a1 + a2 asked to partner; the rest of the line, in order: c1, c2, b1, b2, a3
  const line = (over: Record<string, Partial<Player>> = {}) =>
    [T("a1", "A"), T("a2", "A"), T("c1", "C"), T("c2", "C"), T("b1", "B"), T("b2", "B"), T("a3", "A")].map((p) => ({ ...p, ...over[p.id] }));
  const request: [string, string][] = [["a1", "a2"]];
  const opponents = (s: Suggestion | null) => s!.team2.map((p) => p.id).sort();

  it("takes the closest in tier from the first four in line, and says so for the organizer", () => {
    const sug = buildSuggestion(line(), [], request, [], 0)!;
    expect(sug.team1.map((p) => p.id)).toEqual(["a1", "a2"]);
    expect(opponents(sug)).toEqual(["b1", "b2"]);
    expect(sug.balanceNote).toBe("Opponents closest in tier (A+A vs B+B)");
    // what shows in the Player view names no tiers
    expect(sug.reasons.join(" ")).not.toMatch(/tier/i);
  });

  it("always takes a must-play player", () => {
    // 7 ready: waiting 2 matches makes a must-play
    const sug = buildSuggestion(line({ c1: { skipped: 2 } }), [], request, [], 0)!;
    expect(opponents(sug)).toContain("c1");
    expect(opponents(sug)).toEqual(["b1", "c1"]); // then the closest partner for c1, earlier in line first
  });

  it("skips someone at the back-to-back limit while others can play", () => {
    const sug = buildSuggestion(line({ b1: { consecutiveGames: 2 } }), [], request, [], 0)!;
    expect(opponents(sug)).not.toContain("b1");
    expect(opponents(sug)).toEqual(["a3", "b2"]); // A+B, one tier point off: the closest left
  });

  it("Shuffle steps to another pair of opponents", () => {
    const first = opponents(buildSuggestion(line(), [], request, [], 0));
    const next = opponents(buildSuggestion(line(), [], request, [], 1));
    expect(next).not.toEqual(first);
    expect(next).toHaveLength(2);
  });
});

describe("tier D", () => {
  const T = (id: string, level: SkillLevel, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id, level, "ready"), ...over });
  const ids = (ps: Player[] | null) => ps!.map((p) => p.id).sort();

  it("is worth 0 tier points below C's 1; a level this version doesn't know counts as B", () => {
    expect(["A", "B", "C", "D"].map((l) => tierPointsOf(l as SkillLevel))).toEqual([3, 2, 1, 0]);
    expect(tierPointsOf(undefined)).toBe(2);
    expect(tierPointsOf("E" as SkillLevel)).toBe(2);
  });

  it("A+D vs B+C is an even split", () => {
    const four = [T("a", "A"), T("b", "B"), T("c", "C"), T("d", "D")];
    expect(bestSplitGap(four)).toBe(0);
    const { team1, team2 } = pickBalancedFoursome(four);
    expect([team1, team2].map((t) => t.map((p) => p.level).sort().join("+")).sort()).toEqual(["A+D", "B+C"]);
  });

  it("the ranking score and opponent strength count D as 0", () => {
    const roster = [T("ana", "A"), T("dita", "D"), T("cy", "C"), T("cuk", "C")];
    // A+D (3) beats C+C (2) 21–15: expected 0.55 of them, worth 0.5 + 0.5·21/36
    const s = recomputePlayerStats(roster, [completed("m1", ["ana", "dita"], ["cy", "cuk"], 21, 15)]);
    const dita = s.find((p) => p.id === "dita")!;
    expect(dita.perf).toBeCloseTo(gameValue(21, 15) - expectedValue(3, 2));
    expect(expectedValue(3, 2)).toBeCloseTo(0.55);
    expect(dita.oppEdge).toBe(-1);
  });

  it("next to a hard game, an A with a D is avoided, as an A with a C is", () => {
    const pool = [T("a1", "A"), T("d1", "D"), T("b1", "B"), T("b2", "B"), T("c1", "C")];
    // free to choose, A+D vs B+C is the first even group
    expect(ids(pickFour(pool, new Map()))).toEqual(["a1", "b1", "c1", "d1"]);
    // avoiding: the one group without an A next to a C or D
    expect(ids(pickFour(pool, new Map(), 0, false, 0, { avoidAC: true }))).toEqual(["b1", "b2", "c1", "d1"]);
  });

  it("a requested pair's opponents are matched with D counted too", () => {
    const line = [T("a1", "A"), T("a2", "A"), T("d1", "D"), T("d2", "D"), T("c1", "C"), T("b1", "B")];
    const sug = buildSuggestion(line, [], [["a1", "a2"]], [], 0)!;
    // A+A (6) against the first four in line: B+C (3) is the closest
    expect(sug.team2.map((p) => p.id).sort()).toEqual(["b1", "c1"]);
    expect(sug.balanceNote).toMatch(/^Opponents closest in tier \(A\+A vs (C\+B|B\+C)\)$/);
  });
});

describe("partner variety", () => {
  const B = (id: string, level: SkillLevel = "B"): Player => ({ ...makeBlankPlayer(id, id, level, "ready") });
  const ids = (ps: Player[] | null) => ps!.map((p) => p.id).sort();
  const pk = (a: string, b: string) => [a, b].sort().join("|");

  it("between groups that cost the same, picks the one with fewer repeated partnerships", () => {
    const pool = ["p1", "p2", "p3", "p4", "p5"].map((id) => B(id));
    // p1–p4 have partnered every way before, so any split of those four repeats two pairs
    const partner = new Map([["p1", "p2"], ["p3", "p4"], ["p1", "p3"], ["p2", "p4"], ["p1", "p4"], ["p2", "p3"]].map(([a, b]) => [pk(a, b), 1] as const));
    expect(ids(pickFour(pool, new Map()))).toEqual(["p1", "p2", "p3", "p4"]); // nothing to go on: first in line
    expect(ids(pickFour(pool, new Map(), 0, false, 0, { partner }))).toContain("p5");
  });

  it("never prefers a group no split can even out, however fresh its partners", () => {
    // AAAC can't be split evenly; every group with b1 has partnered b1 before
    const pool = [B("a1", "A"), B("a2", "A"), B("a3", "A"), B("c1", "C"), B("b1")];
    const partner = new Map(["a1", "a2", "a3", "c1"].map((id) => [pk("b1", id), 1] as const));
    const four = pickFour(pool, new Map(), 0, false, 0, { partner })!;
    expect(ids(four)).toContain("b1");
    expect(bestSplitGap(four)).toBeLessThan(2);
  });

  it("never drops someone who has waited longer, for fresher partners", () => {
    const pool = [B("p1", "B"), B("p2"), B("p3"), B("p4"), { ...B("p5"), skipped: 1 }];
    const partner = new Map([["p1", "p2"], ["p3", "p4"], ["p1", "p3"], ["p2", "p4"], ["p1", "p4"], ["p2", "p3"]].map(([a, b]) => [pk(a, b), 1] as const));
    expect(ids(pickFour(pool, new Map(), 0, false, 0, { partner }))).toContain("p5");
  });

  it("a suggestion takes the partner history into account", () => {
    // p1–p4 partnered both ways already; p5 and p6 are waiting too, all with the same priority
    const players = ["p1", "p2", "p3", "p4", "p5", "p6"].map((id) => B(id));
    const history = [completed("m1", ["p1", "p2"], ["p3", "p4"], 21, 15), completed("m2", ["p1", "p3"], ["p2", "p4"], 21, 15), completed("m3", ["p1", "p4"], ["p2", "p3"], 21, 15)];
    const sug = buildSuggestion(players.map((p) => ({ ...p, games: 3 })), history, [], [], 0)!;
    expect(sug.four.map((p) => p.id)).toEqual(expect.arrayContaining(["p5", "p6"]));
  });

  it("small groups: the same four are split into a matchup they haven't played", () => {
    // a+d vs b+c has been played, and every pair of the four has partnered once, so partner repeats
    // tie across the three splits; all four are tier B, so every split is equally even too
    const four = ["a", "b", "c", "d"].map((id) => B(id));
    const match = (t1: [string, string], t2: [string, string]) => completed("m", t1, t2, 21, 15);
    const done = [match(["a", "d"], ["b", "c"]), match(["a", "b"], ["x", "y"]), match(["c", "d"], ["x", "y"]), match(["a", "c"], ["x", "y"]), match(["b", "d"], ["x", "y"])];
    const { partner, matchup } = pairCounts(done);
    expect(matchup.get("a|d v b|c")).toBe(1);
    const teams = (split: { team1: Player[]; team2: Player[] }) => new Set([split.team1, split.team2].map((t) => t.map((p) => p.id).sort().join("")));
    expect(teams(pickBalancedFoursome(four, partner, matchup))).not.toEqual(new Set(["ad", "bc"]));
    // without the matchup counts nothing changes: the first split listed wins the tie
    expect(teams(pickBalancedFoursome(four, partner))).toEqual(new Set(["ad", "bc"]));
  });

  it("small groups are 5 to 9 ready players, counting those on court", () => {
    const roster = (n: number) => Array.from({ length: n }, (_, i) => B("p" + i));
    expect(smallGroup(roster(9))).toBe(true);
    expect(smallGroup(roster(10))).toBe(false);
    // someone resting or not yet here doesn't count
    expect(smallGroup([...roster(9), { ...B("x"), status: "paused" }, { ...B("y"), status: "expected" }])).toBe(true);
    expect(tinyGroup(roster(6))).toBe(true);
    expect(tinyGroup(roster(7))).toBe(false);
    // the rules are for 5–9: with 4, all four play every match
    expect(smallGroup(roster(4))).toBe(false);
    expect(tinyGroup(roster(4))).toBe(false);
  });

  it("tiny groups: an uneven split is never more than 2 tier points apart", () => {
    // every pair of a1/a2 with b/c has partnered, so only a1+a2 vs b+c (3 points apart) is fresh
    const four = [B("a1", "A"), B("a2", "A"), B("b"), B("c", "C")];
    const partner = new Map([[pk("a1", "b"), 1], [pk("a1", "c"), 1], [pk("a2", "b"), 1], [pk("a2", "c"), 1]]);
    const { team1, team2 } = pickBalancedFoursome(four, partner, new Map(), new Set());
    expect([team1, team2].map((t) => t.map((p) => p.level).sort().join("")).sort()).not.toEqual(["AA", "BC"]);
  });

  it("4 players on one court split exactly as before", () => {
    // A+C and B+B (the only even split) partnered already; A+B vs B+C would be a new partner for C
    const four = [B("a", "A"), B("b1"), B("b2"), B("c", "C")];
    const sug = buildSuggestion(four, [completed("m1", ["a", "c"], ["b1", "b2"], 21, 15)], [], [], 0, { singleCourt: true })!;
    expect([sug.team1, sug.team2].map((t) => t.map((p) => p.level).sort().join("")).sort()).toEqual(["AC", "BB"]);
  });

  it("tiny groups: one uneven split a night each, only for a new partner", () => {
    // a+c and b1+b2 (the only even split) have both partnered already; b1+c or b2+c would be new
    const four = [B("a", "A"), B("b1"), B("b2"), B("c", "C")];
    const partner = new Map([[pk("a", "c"), 1], [pk("b1", "b2"), 1]]);
    const teamOfC = (split: { team1: Player[]; team2: Player[] }) => [split.team1, split.team2].find((t) => t.some((p) => p.id === "c"))!.map((p) => p.level).sort().join("");
    expect(teamOfC(pickBalancedFoursome(four, partner, new Map(), new Set()))).toBe("BC");
    // not for someone who has already played an uneven match tonight, and not outside tiny groups
    expect(teamOfC(pickBalancedFoursome(four, partner, new Map(), new Set(["c"])))).toBe("AC");
    expect(teamOfC(pickBalancedFoursome(four, partner, new Map()))).toBe("AC");
  });

  it("6 players on one court: who sits out together is paired off for variety", () => {
    // b1 and b2 sat out a1+c1 v a2+c2. Sending on a1+a2 (or c1+c2) with them pairs off A/A, B/B
    // and C/C for the night, two even matchups in every foursome; a1+c2 would leave A+C, A+C and
    // B+B, where A+C+B+B splits evenly only one way
    const six = [B("b1"), B("b2"), B("a1", "A"), B("c2", "C"), B("a2", "A"), B("c1", "C")];
    const players = six.map((p) => (p.level === "B" ? { ...p, skipped: 1 } : { ...p, games: 1, consecutiveGames: 1 }));
    const history = [completed("m1", ["a1", "c1"], ["a2", "c2"], 21, 15)];
    const tiers = (sug: Suggestion | null) => sug!.four.map((p) => p.level).sort().join("");
    expect(["AABB", "BBCC"]).toContain(tiers(buildSuggestion(players, history, [], [], 0, { singleCourt: true })));
    // on two courts the first even group in line goes on, as before: a1 and c2 with the Bs
    expect(tiers(buildSuggestion(players, history, [], [], 0))).toBe("ABBC");
  });
});

describe("relief games in suggestions and plans", () => {
  const T = (id: string, level: SkillLevel, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id, level, "ready"), ...over });
  // c1 has carried a D twice (d1, then d2); nobody else is due
  const roster = () => [T("a1", "A"), T("b1", "B"), T("b2", "B"), T("c1", "C"), T("c2", "C"), T("c3", "C"), T("d1", "D"), T("d2", "D"), T("d3", "D")];
  const history = [completed("h1", ["c1", "d1"], ["c2", "d2"], 21, 15), completed("h2", ["c1", "d2"], ["c3", "d3"], 21, 15)];
  const levels = (s: Suggestion | null) => s!.four.map((p) => p.level);

  it("a C due for relief gets a match with no D, flagged and noted for the umpire", () => {
    const sug = buildSuggestion(roster(), history, [], [], 0, { hardGames: true })!;
    expect(sug.noD).toBe(true);
    expect(sug.hard).toBeFalsy();
    expect(sug.four.map((p) => p.id)).toContain("c1");
    expect(levels(sug)).not.toContain("D");
    expect(sug.balanceNote).toMatch(/^No-D match · c1 carried 2 matches · Teams balanced by tier/);
  });

  it("is off with the switch off", () => {
    const sug = buildSuggestion(roster(), history, [], [], 0, {})!;
    expect(sug.noD).toBeFalsy();
  });

  it("a D at must-play blocks it, and plays", () => {
    const players = roster().map((p) => (p.id === "d3" ? { ...p, skipped: 6 } : p));
    const sug = buildSuggestion(players, history, [], [], 0, { hardGames: true })!;
    expect(sug.noD).toBeFalsy();
    expect(sug.four.map((p) => p.id)).toContain("d3");
  });

  it("a requested pair wins over a due relief game", () => {
    const sug = buildSuggestion(roster(), history, [["d1", "d2"]], [], 0, { hardGames: true })!;
    expect(sug.noD).toBeFalsy();
    expect(sug.team1.map((p) => p.id)).toEqual(["d1", "d2"]);
  });

  describe("planned ahead", () => {
    const courts = [{ id: "1", name: "Court 1" }];
    const now = new Date(2026, 9, 15, 19, 30);
    const plan = (over: Partial<Parameters<typeof planQueue>[0]> = {}) =>
      planQueue({ players: roster(), matches: history, courts, requestedPairs: [], existing: [], now, enabled: true, hardGames: true, ...over });

    it("is kept in the plan, and re-picked once the switch is off", () => {
      const q = plan();
      expect(q[0].noD).toBe(true);
      expect(plan({ existing: q })).toEqual(q);
      const off = plan({ existing: q, hardGames: false });
      expect(off[0].noD).toBeFalsy();
    });

    it("is re-picked when a tier change puts a D in it", () => {
      const q = plan();
      const demoted = roster().map((p) => (p.id === q[0].team1[0] ? { ...p, level: "D" as SkillLevel } : p));
      const next = plan({ players: demoted, existing: q });
      expect(next[0].noD && [...next[0].team1, ...next[0].team2].some((id) => demoted.find((p) => p.id === id)!.level === "D")).toBeFalsy();
    });
  });
});

describe("handPickWarnings", () => {
  const P = (id: string, level: SkillLevel, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id.toUpperCase(), level, "ready"), ...over });
  const pick = (t1: [string, string], t2: [string, string]) => ({ t1, t2 });

  it("same teams as the baseline → no warnings", () => {
    const players = [P("a", "A"), P("b", "B"), P("c", "B"), P("d", "C", { consecutiveGames: 2 }), P("w", "B", { skipped: 3 })];
    expect(handPickWarnings(players, [], pick(["b", "a"], ["d", "c"]), pick(["c", "d"], ["a", "b"]))).toEqual([]);
  });

  it("names a longer waiter the app had picked", () => {
    const players = [P("a", "B"), P("b", "B"), P("c", "B"), P("w", "B", { skipped: 2 }), P("x", "B")];
    expect(handPickWarnings(players, [], pick(["a", "b"], ["c", "x"]), pick(["a", "b"], ["c", "w"]))).toEqual([{ kind: "waited", people: [{ name: "W", waited: 2 }], more: 0 }]);
  });

  it("a waiter the app also left out is not named", () => {
    const players = [P("a", "B"), P("b", "B"), P("c", "B"), P("w", "B", { skipped: 2 }), P("x", "B"), P("z", "B", { skipped: 3 })];
    const out = handPickWarnings(players, [], pick(["a", "b"], ["c", "x"]), pick(["a", "b"], ["c", "w"]));
    expect(out).toEqual([{ kind: "waited", people: [{ name: "W", waited: 2 }], more: 0 }]);
  });

  it("with no baseline, names the two longest waiters and counts the rest", () => {
    const players = [P("a", "B"), P("b", "B"), P("c", "B"), P("d", "B"), P("q", "B", { skipped: 2 }), P("p", "B", { skipped: 2 }), P("r", "B", { skipped: 3 }), P("s", "B", { skipped: 1 })];
    expect(handPickWarnings(players, [], pick(["a", "b"], ["c", "d"]), null)).toEqual([
      { kind: "waited", people: [{ name: "R", waited: 3 }, { name: "P", waited: 2 }], more: 2 },
    ]);
  });

  it("on-court players are not waiting", () => {
    const players = [P("a", "B"), P("b", "B"), P("c", "B"), P("d", "B"), P("e", "B", { skipped: 5 }), P("f", "B"), P("g", "B"), P("h", "B")];
    const onCourt: Match = { ...completed("m1", ["e", "f"], ["g", "h"], 0, 0), status: "in_progress" };
    expect(handPickWarnings(players, [onCourt], pick(["a", "b"], ["c", "d"]), null)).toEqual([]);
  });

  it("3 in a row only for players the app didn't pick", () => {
    const players = [P("a", "B"), P("b", "B"), P("c", "B"), P("r", "B", { consecutiveGames: 2 }), P("x", "B")];
    expect(handPickWarnings(players, [], pick(["a", "b"], ["c", "r"]), pick(["a", "b"], ["c", "x"]))).toEqual([{ kind: "inARow", names: ["R"] }]);
    expect(handPickWarnings(players, [], pick(["a", "c"], ["b", "r"]), pick(["a", "b"], ["c", "r"]))).toEqual([]);
  });

  it("no 3-in-a-row warning on a planned match that starts after another one", () => {
    // an earlier planned match starts first and breaks everyone's streak, so nobody can reach 3
    const players = [P("a", "B"), P("b", "B"), P("c", "B"), P("r", "B", { consecutiveGames: 2 }), P("x", "B")];
    expect(handPickWarnings(players, [], pick(["a", "b"], ["c", "r"]), pick(["a", "b"], ["c", "x"]), { afterOtherPlanned: true })).toEqual([]);
  });

  it("uneven split of the same four", () => {
    const players = [P("a", "A"), P("b", "B"), P("c", "B"), P("d", "C")];
    expect(handPickWarnings(players, [], pick(["a", "b"], ["c", "d"]), pick(["a", "d"], ["b", "c"]))).toEqual([{ kind: "uneven", chosen: [5, 3], even: [4, 4] }]);
  });

  it("different four: compared with its own best split", () => {
    const players = [P("a", "A"), P("b", "A"), P("c", "C"), P("d", "C")];
    expect(handPickWarnings(players, [], pick(["a", "b"], ["c", "d"]), null)).toEqual([{ kind: "uneven", chosen: [6, 2], even: [4, 4] }]);
    expect(handPickWarnings(players, [], pick(["a", "c"], ["b", "d"]), null)).toEqual([]);
  });
});

describe("joinRotation", () => {
  const P = (id: string, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), ...over });
  /** n completed matches for the four ids, so their real games come from matches. */
  const played = (n: number, four: [string, string, string, string], tag: string): Match[] =>
    Array.from({ length: n }, (_, i) => completed(`${tag}${i}`, [four[0], four[1]], [four[2], four[3]], 21, 15));
  const NOW = 1_000;

  it("a late arrival joins level with the fewest-games player", () => {
    const roster = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => P(id));
    const late = P("z", { status: "expected" });
    // a,b,c,d play 3; e,f,g,h play 4 — fewest in the rotation is 3
    const matches = [...played(3, ["a", "b", "c", "d"], "x"), ...played(4, ["e", "f", "g", "h"], "y")];
    const out = joinRotation([...roster, late], matches, ["z"], NOW).find((p) => p.id === "z")!;
    expect(out.creditGames).toBe(3);
    expect([out.status, out.idleSince, out.skipped]).toEqual(["ready", NOW, 0]);
  });

  it("no credit at the start of the night", () => {
    const out = joinRotation([P("a"), P("b"), P("z", { status: "expected" })], [], ["z"], NOW).find((p) => p.id === "z")!;
    expect("creditGames" in out).toBe(false);
  });

  it("no credit when not behind", () => {
    const roster = ["a", "b", "c", "d"].map((id) => P(id));
    const rested = P("e", { status: "paused" });
    const matches = [...played(3, ["a", "b", "c", "d"], "x"), ...played(4, ["e", "a", "b", "c"], "y")];
    const out = joinRotation([...roster, rested], matches, ["e"], NOW).find((p) => p.id === "e")!;
    expect("creditGames" in out).toBe(false);
  });

  it("credit is never lowered", () => {
    const roster = ["a", "b", "c", "d"].map((id) => P(id));
    const z = P("z", { status: "paused", creditGames: 2 });
    const matches = [...played(3, ["a", "b", "c", "d"], "x"), ...played(3, ["z", "a", "b", "c"], "y")];
    // z: 3 real + 2 credit = 5, fewest in the rotation (d) = 3
    expect(joinRotation([...roster, z], matches, ["z"], NOW).find((p) => p.id === "z")!.creditGames).toBe(2);
  });

  it("batch: newcomers are credited against the people already here, not each other", () => {
    const roster = ["a", "b", "c", "d"].map((id) => P(id));
    const newcomers = [P("y", { status: "expected" }), P("z", { status: "expected" })];
    const out = joinRotation([...roster, ...newcomers], played(2, ["a", "b", "c", "d"], "x"), ["y", "z"], NOW);
    expect(out.filter((p) => ["y", "z"].includes(p.id)).map((p) => p.creditGames)).toEqual([2, 2]);
  });

  it("hosts are left out", () => {
    const roster = ["a", "b", "c", "d"].map((id) => P(id));
    const host = P("h", { isHost: true });
    const lateHost = P("k", { isHost: true, status: "expected" });
    const late = P("z", { status: "expected" });
    const out = joinRotation([...roster, host, lateHost, late], played(2, ["a", "b", "c", "d"], "x"), ["z", "k"], NOW);
    expect(out.find((p) => p.id === "z")!.creditGames).toBe(2); // the host's 0 doesn't set the bar
    expect("creditGames" in out.find((p) => p.id === "k")!).toBe(false);
  });

  it("priorityScore and the picker read credited games", () => {
    const credited = P("z", { games: 0, creditGames: 3 });
    const regular = P("a", { games: 3 });
    expect(priorityScore(credited)).toBe(priorityScore(regular));
    expect(rotationGames(credited)).toBe(3);
  });

  it("joining starts the wait count at 0, so a rest doesn't keep a place ahead of people who stayed", () => {
    const roster = ["a", "b", "c", "d"].map((id) => P(id, { skipped: 1 }));
    const rested = P("e", { status: "paused", skipped: 2 });
    const out = joinRotation([...roster, rested], [], ["e"], NOW);
    expect(out.find((p) => p.id === "e")!.skipped).toBe(0);
    expect(out.filter((p) => p.id !== "e").map((p) => p.skipped)).toEqual([1, 1, 1, 1]);
  });

  it("resetPlayersForNewSession clears the credit", () => {
    expect("creditGames" in resetPlayersForNewSession([P("z", { creditGames: 3 })])[0]).toBe(false);
  });
});

describe("unconfirmed tiers in team splits", () => {
  const P = (id: string, level: SkillLevel, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id.toUpperCase(), level, "ready"), ...over });

  it("splitPoints counts an unconfirmed player halfway to D", () => {
    expect((["A", "B", "C", "D"] as SkillLevel[]).map((l) => splitPoints(P("x", l, { tierUnconfirmed: true })))).toEqual([1.5, 1, 0.5, 0]);
    expect((["A", "B", "C", "D"] as SkillLevel[]).map((l) => splitPoints(P("x", l)))).toEqual([3, 2, 1, 0]);
  });

  it("an unconfirmed A gets a fair split even if they turn out to be a D", () => {
    const four = [P("u", "A", { tierUnconfirmed: true }), P("b1", "B"), P("b2", "B"), P("c", "C")];
    const { team1, team2 } = pickBalancedFoursome(four);
    const withU = [team1, team2].find((t) => t.some((p) => p.id === "u"))!;
    expect(withU.some((p) => p.id === "c")).toBe(false); // today the guessed A is paired with the C
    expect(Math.abs(team1.reduce((n, p) => n + splitPoints(p), 0) - team2.reduce((n, p) => n + splitPoints(p), 0))).toBeLessThanOrEqual(1);
  });
});

describe("confirming a tier", () => {
  const P = (id: string, level: SkillLevel, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id.toUpperCase(), level, "ready"), ...over });
  const guess = (id: string, level: SkillLevel) => P(id, level, { tierUnconfirmed: true });

  it("tierLabel marks a guess", () => {
    expect(tierLabel(guess("u", "A"))).toBe("A?");
    expect(tierLabel(P("c", "A"))).toBe("A");
  });

  it("setTier with the same level confirms, and touches only that player", () => {
    const [u, other] = setTier([guess("u", "B"), guess("o", "B")], "u", "B");
    expect([u.level, "tierUnconfirmed" in u]).toEqual(["B", false]);
    expect(other.tierUnconfirmed).toBe(true);
  });

  it("setTier to another level confirms", () => {
    const [u] = setTier([guess("u", "A")], "u", "C");
    expect([u.level, "tierUnconfirmed" in u]).toEqual(["C", false]);
  });

  it("balance notes show a guessed tier", () => {
    const players = [guess("u", "A"), P("b1", "B"), P("b2", "B"), P("c", "C")];
    expect(buildSuggestion(players, [], [], [], 0)!.balanceNote).toContain("A?");
  });
});

describe("buildTierChecks", () => {
  const P = (id: string, level: SkillLevel, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id.toUpperCase(), level, "ready"), ...over });
  const guess = (id: string, level: SkillLevel) => P(id, level, { tierUnconfirmed: true });
  const roster = [guess("u", "A"), P("b", "B"), P("c", "B"), P("d", "B")];
  const M = (over: Partial<Match> = {}): Match => ({ ...completed("m1", ["u", "b"], ["c", "d"], 12, 21), ...over });

  it("lists an unconfirmed player after their first completed match", () => {
    expect(buildTierChecks(roster, [M()])).toEqual([
      { id: "u", name: "U", level: "A", kind: "new", tierUnconfirmed: true, matches: [{ partner: "B", opponents: ["C", "D"], own: 12, opp: 21, resultMode: "score", scorePending: false, verdict: "below" }] },
    ]);
  });

  it("reads the score from the player's own side", () => {
    expect(buildTierChecks(roster, [M({ t1: ["c", "d"], t2: ["u", "b"], s1: 5, s2: 21 })])[0].matches[0]).toMatchObject({ own: 21, opp: 5, verdict: "above" });
  });

  it("a close match, won or lost, is about as predicted", () => {
    expect(buildTierChecks(roster, [M({ s1: 21, s2: 19 })])[0].matches[0].verdict).toBe("about");
    expect(buildTierChecks(roster, [M({ s1: 19, s2: 21 })])[0].matches[0].verdict).toBe("about");
  });

  it("in-progress and cancelled matches don't count", () => {
    expect(buildTierChecks(roster, [M({ status: "in_progress" })])).toEqual([]);
    expect(buildTierChecks(roster, [])).toEqual([]);
  });

  it("confirmed players never appear", () => {
    expect(buildTierChecks(roster.map((p) => ({ ...p, tierUnconfirmed: undefined })), [M()])).toEqual([]);
  });

  it("verdicts on winner-only and none", () => {
    expect(buildTierChecks(roster, [M({ s1: 0, s2: 1, resultMode: "winner" })])[0].matches[0].verdict).toBe("below");
    expect(buildTierChecks(roster, [M({ s1: 0, s2: 0, resultMode: "none" })])[0].matches[0].verdict).toBeNull();
    expect(buildTierChecks(roster, [M({ counted: false })])[0].matches[0].verdict).toBeNull();
  });

  it("a pending match is listed with no verdict and flagged", () => {
    const pending = M({ s1: 0, s2: 0, counted: false, scorePending: true });
    const out = buildTierChecks(roster, [pending]);
    expect(out[0].matches[0]).toMatchObject({ scorePending: true, verdict: null });
  });

  it("an unconfirmed D is included", () => {
    expect(buildTierChecks([guess("u", "D"), ...roster.slice(1)], [M()]).map((c) => c.level)).toEqual(["D"]);
  });
});

describe("changing a tier with matches planned ahead", () => {
  const P = (id: string, level: SkillLevel, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id.toUpperCase(), level, "ready"), ...over });
  const players = [P("u", "A", { tierUnconfirmed: true }), P("b1", "B"), P("b2", "B"), P("c", "C"), P("d", "B"), P("e", "B"), P("f", "B"), P("g", "B")];
  const item = (t1: [string, string], t2: [string, string], over: Partial<QueueItem> = {}): QueueItem => ({ team1: t1, team2: t2, seed: 0, reasons: ["x"], balanceNote: "note", ...over });
  const other = item(["d", "e"], ["f", "g"]);
  const guessed = item(["u", "b1"], ["b2", "c"]);

  it("keeping the guess re-plans from the first match the app picked with that player", () => {
    const out = changeTier(players, [other, guessed, item(["d", "f"], ["e", "g"])], "u", "A");
    expect(out.players.find((p) => p.id === "u")!.tierUnconfirmed).toBeUndefined();
    expect(out.queue).toEqual([other]);
  });

  it("leaves a match the umpire set by hand", () => {
    const hand = item(["u", "b1"], ["b2", "c"], { reasons: [copy.reason.setByUmpire], balanceNote: null });
    expect(changeTier(players, [hand, other], "u", "C").queue).toEqual([hand, other]);
  });

  it("leaves the plan alone when nothing changes for matchmaking", () => {
    expect(changeTier(players, [other, item(["b1", "b2"], ["c", "d"])], "b1", "B").queue).toHaveLength(2);
  });

  it("the re-picked match is split by the confirmed tier", () => {
    const four = players.slice(0, 4);
    const next = changeTier(four, [guessed], "u", "A");
    const planned = planQueue({ players: next.players, matches: [], courts: [{ id: "1", name: "Court 1" }], requestedPairs: [], existing: next.queue, now: new Date(2026, 8, 30, 19, 0), enabled: true })[0];
    expect(planned.balanceNote).not.toContain("?");
    const side = (ids: string[]) => ids.reduce((n, id) => n + splitPoints(next.players.find((p) => p.id === id)!), 0);
    expect(Math.abs(side(planned.team1) - side(planned.team2))).toBeLessThanOrEqual(1);
  });
});

describe("score later", () => {
  const P = (id: string, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), ...over });
  const roster = (over: Record<string, Partial<Player>> = {}) => ["p1", "p2", "p3", "p4", "p5", "p6"].map((id) => P(id, over[id]));
  const live = (id: string, court: string, over: Partial<Match> = {}): Match => ({
    id, round: 0, num: 1, courtId: court, status: "in_progress", t1: ["p1", "p2"], t2: ["p3", "p4"], s1: 15, s2: 12, elapsedAtTick0: 0, ...over,
  });
  const NOW = 5_000;

  it("endRunningMatch closes score-later in score mode", () => {
    const out = endRunningMatch(roster({ p4: { afterMatch: "rest" } }), [live("m1", "1", { serve: {} as never })], "1", NOW)!;
    const m = out.matches[0];
    expect([m.status, m.counted, m.scorePending, m.s1, m.s2]).toEqual(["completed", false, true, 15, 12]);
    expect("serve" in m).toBe(false);
    expect(out.closedId).toBe("m1");
    expect(out.players.filter((p) => ["p1", "p2", "p3", "p4"].includes(p.id)).every((p) => p.idleSince === NOW)).toBe(true);
    const p4 = out.players.find((p) => p.id === "p4")!;
    expect([p4.status, p4.pauseReason, "afterMatch" in p4]).toEqual(["paused", "rest", false]);
  });

  it("endRunningMatch keeps the points on the board", () => {
    const out = endRunningMatch(roster(), [live("m1", "1", { s1: 29, s2: 27 })], "1", NOW)!;
    expect([out.matches[0].s1, out.matches[0].s2]).toEqual([29, 27]);
  });

  it("winner mode closes score-later too", () => {
    const m = endRunningMatch(roster(), [live("m1", "1", { resultMode: "winner", s1: 0, s2: 0 })], "1", NOW)!.matches[0];
    expect([m.counted, m.scorePending]).toEqual([false, true]);
  });

  it("none mode closes like a finished match", () => {
    const m = endRunningMatch(roster(), [live("m1", "1", { resultMode: "none" })], "1", NOW)!.matches[0];
    expect([m.status, m.s1, m.s2]).toEqual(["completed", 0, 0]);
    expect("counted" in m).toBe(false);
    expect("scorePending" in m).toBe(false);
  });

  it("returns null when the court has no running match, and leaves another court's match running", () => {
    expect(endRunningMatch(roster(), [live("m1", "2")], "1", NOW)).toBeNull();
    const out = endRunningMatch(roster(), [live("m1", "1"), live("m2", "2", { t1: ["p5", "p6"], t2: ["p1", "p2"] })], "1", NOW)!;
    expect(out.matches.find((m) => m.id === "m2")!.status).toBe("in_progress");
  });

  it("endRunningMatch frees the four for the next match", () => {
    const out = endRunningMatch(roster(), [live("m1", "1")], "1", NOW)!;
    expect(isPlaying("p1", out.matches)).toBe(false);
    expect(readyPool(out.players, out.matches).map((p) => p.id)).toContain("p1");
  });

  it("finishMatch final removes the flags", () => {
    const pending: Match = { ...live("m1", "1"), status: "completed", counted: false, scorePending: true, endedEarly: true };
    const m = finishMatch(pending, 21, 17, "final");
    expect([m.status, m.s1, m.s2]).toEqual(["completed", 21, 17]);
    for (const key of ["counted", "endedEarly", "scorePending", "serve"]) expect(key in m).toBe(false);
  });

  it("finishMatch early keeps it uncounted and clears pending", () => {
    const m = finishMatch({ ...live("m1", "1"), status: "completed", counted: false, scorePending: true }, 10, 12, "early");
    expect([m.counted, m.endedEarly, "scorePending" in m]).toEqual([false, true, false]);
  });

  it("scoreWinnerLater sets the winner and clears the flags", () => {
    const pending: Match = { ...live("m1", "1", { resultMode: "winner" }), status: "completed", s1: 0, s2: 0, counted: false, scorePending: true };
    const t1 = scoreWinnerLater([pending], "m1", "t1")[0];
    expect([t1.s1, t1.s2, "counted" in t1, "scorePending" in t1]).toEqual([1, 0, false, false]);
    const t2 = scoreWinnerLater([pending], "m1", "t2")[0];
    expect([t2.s1, t2.s2]).toEqual([0, 1]);
  });

  it("scoreWinnerLater ignores a match that isn't pending", () => {
    const done: Match = { ...live("m1", "1"), status: "completed", s1: 21, s2: 10 };
    expect(scoreWinnerLater([done], "m1", "t2")[0]).toEqual(done);
    expect(scoreWinnerLater([done], "nope", "t2")).toEqual([done]);
  });

  it("pendingScores lists pending completed matches in order", () => {
    const pend = (id: string): Match => ({ ...live(id, "1"), status: "completed", counted: false, scorePending: true });
    const out = pendingScores([live("m0", "1"), pend("m1"), { ...live("m2", "1"), status: "completed" }, pend("m3")]);
    expect(out.map((m) => m.id)).toEqual(["m1", "m3"]);
  });

  it("finishingPlayers leaves out anyone resting or leaving after this match", () => {
    const players = roster({ p2: { afterMatch: "left" }, p3: { status: "paused" } });
    expect(finishingPlayers(players, live("m1", "1")).map((p) => p.id)).toEqual(["p1", "p4"]);
  });

  it("pickIntoSlots fills A1, A2, B1, B2 in order", () => {
    let slots: [string, string, string, string] = ["", "", "", ""];
    for (const id of ["a", "b", "c", "d"]) slots = pickIntoSlots(slots, id);
    expect(slots).toEqual(["a", "b", "c", "d"]);
  });

  it("tapping a placed name clears it, and the next name takes the gap", () => {
    expect(pickIntoSlots(["a", "b", "", ""], "a")).toEqual(["", "b", "", ""]);
    expect(pickIntoSlots(["", "b", "", ""], "c")).toEqual(["c", "b", "", ""]);
  });

  it("a full set of slots ignores another name", () => {
    expect(pickIntoSlots(["a", "b", "c", "d"], "e")).toEqual(["a", "b", "c", "d"]);
  });
});

describe("Next match, after review", () => {
  const P = (id: string, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), ...over });
  const live = (id: string, court: string): Match => ({ id, round: 0, num: 1, courtId: court, status: "in_progress", t1: ["p1", "p2"], t2: ["p3", "p4"], s1: 0, s2: 0, elapsedAtTick0: 0 });
  const players = ["p1", "p2", "p3", "p4"].map((id) => P(id));

  it("endRunningMatch only closes the match it was asked about", () => {
    // another device finished the match the sheet was opened for and started a new one here
    expect(endRunningMatch(players, [live("m2", "1")], "1", 5, "m1")).toBeNull();
    expect(endRunningMatch(players, [live("m1", "1")], "1", 5, "m1")!.closedId).toBe("m1");
    expect(endRunningMatch(players, [live("m1", "1")], "1", 5)!.closedId).toBe("m1");
  });

  const court = { id: "1", name: "Court 1", closesAt: "22:00" };
  const at = (h: number, m: number) => new Date(2026, 8, 30, h, m);

  it("nextMatchAllowed follows the court's closing time", () => {
    expect(nextMatchAllowed(court, [live("m1", "1")], at(21, 0), false)).toBe(true);
    expect(nextMatchAllowed(court, [live("m1", "1")], at(21, 50), false)).toBe(false);
    expect(nextMatchAllowed({ id: "1", name: "Court 1" }, [live("m1", "1")], at(21, 50), false)).toBe(true);
  });

  it("nextMatchAllowed lets a court the organizer kept open run on, and stops once the session has ended", () => {
    const kept = keepCourtOpen(court, [live("m1", "1")]);
    expect(nextMatchAllowed(kept, [live("m1", "1")], at(21, 50), false)).toBe(true);
    expect(nextMatchAllowed(court, [live("m1", "1")], at(21, 0), true)).toBe(false);
  });

  it("pickerOptions lists the finishing four last, each group in queue order", () => {
    const pool = [P("a", { skipped: 1 }), P("b", { skipped: 3 })];
    const finishing = [P("f1", { skipped: 0 }), P("f2", { skipped: 2 })];
    const out = pickerOptions({ pool, placed: [], finishing, live: [...pool, ...finishing] });
    expect(out.map((o) => o.id)).toEqual(["b", "a", "f2", "f1"]);
    expect(out.map((o) => !!o.finishing)).toEqual([false, false, true, true]);
  });

  it("pickerOptions reads live numbers, so a placed name doesn't jump", () => {
    const liveList = [P("a", { skipped: 2 }), P("b", { skipped: 1 })];
    const staleB = P("b", { skipped: 9 }); // an old copy that would rank first
    const out = pickerOptions({ pool: [liveList[0]], placed: [staleB], finishing: [], live: liveList });
    expect(out.map((o) => o.id)).toEqual(["a", "b"]);
  });

  it("pickerOptions lists each player once", () => {
    const a = P("a");
    expect(pickerOptions({ pool: [a], placed: [a], finishing: [a], live: [a] }).map((o) => o.id)).toEqual(["a"]);
  });
});

describe("level rounds in the plan", () => {
  const T = (id: string, level: SkillLevel, over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id, level, "ready"), ...over });
  // the 2 December roster: 5 A, 1 B, 7 C, 1 D
  const roster = (over: Record<string, Partial<Player>> = {}) =>
    [
      ...["a1", "a2", "a3", "a4", "a5"].map((id) => T(id, "A")),
      T("b1", "B"),
      ...["c1", "c2", "c3", "c4", "c5", "c6", "c7"].map((id) => T(id, "C")),
      T("d1", "D"),
    ].map((p) => ({ ...p, ...(over[p.id] ?? {}) }));
  const courts = [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }];
  const now = new Date(2026, 9, 5, 19, 30);
  const plan = (players: Player[], matches: Match[], over: Partial<Parameters<typeof planQueue>[0]> = {}) =>
    planQueue({ players, matches, courts, requestedPairs: [], existing: [], now, enabled: true, hardGames: true, ...over });
  const hard = completed("h", ["a1", "a2"], ["a3", "b1"], 21, 15);
  const lower = completed("l", ["c1", "c2"], ["c3", "d1"], 21, 15);
  // each upper player who just played the hard game gets one mixed match too (the share rule makes them alternate)
  const mixedA = completed("x1", ["a4", "c4"], ["a1", "c5"], 21, 15);
  const mixedB = completed("x2", ["a5", "c6"], ["a2", "c7"], 21, 15);
  const ids = (q: { team1: string[]; team2: string[] }) => [...q.team1, ...q.team2];
  const tierOf = (players: Player[], id: string) => players.find((p) => p.id === id)!.level;

  it("the first plan is a hard game then a lower game, each split as evenly as it can be", () => {
    const players = roster();
    const q = plan(players, []);
    expect(q).toHaveLength(2);
    expect(q[0].hard).toBe(true);
    expect(ids(q[0]).every((id) => ["A", "B"].includes(tierOf(players, id)))).toBe(true);
    expect(q[1].lower).toBe(true);
    expect(ids(q[1]).every((id) => ["C", "D"].includes(tierOf(players, id)))).toBe(true);
    for (const item of q) {
      const pts = (team: readonly string[]) => team.reduce((n, id) => n + tierPointsOf(tierOf(players, id)), 0);
      expect(Math.abs(pts(item.team1) - pts(item.team2))).toBe(bestSplitGap(ids(item).map((id) => players.find((p) => p.id === id)!)));
    }
  });

  it("then come mixed matches until the threshold, and then a hard game again", () => {
    const players = roster();
    const mid = plan(players, [hard, lower]); // 1 match since the hard game; 2 courts, every 2nd round needs 3
    expect(mid.some((i) => i.hard || i.lower)).toBe(false);
    const due = plan(players, [hard, lower, mixedA, mixedB]); // 3 since
    expect(due[0].hard).toBe(true);
    expect(due[1].lower).toBe(true);
  });

  it("every round and every 3rd round move the threshold", () => {
    const players = roster();
    expect(plan(players, [hard, lower, mixedA, mixedB], { hardEvery: 1 })[0].hard).toBe(true); // 1 since is enough at N = 1
    expect(plan(players, [hard, lower, mixedA, mixedB], { hardEvery: 3 }).some((i) => i.hard)).toBe(false); // 3 is short of 5
  });

  it("a hard game waits while its four upper players are two games ahead of someone waiting", () => {
    const ahead = Object.fromEntries(["a1", "a2", "a3", "a4", "a5", "b1"].map((id) => [id, { games: 2 }]));
    const q = plan(roster(ahead), []);
    expect(q.some((i) => i.hard)).toBe(false);
    // one of them a game ahead is within the room's spread: the hard game still goes ahead
    expect(plan(roster({ a1: { games: 1 } }), [])[0].hard).toBe(true);
  });

  it("a lower game waits while its four lower players are two games ahead of someone waiting", () => {
    const ahead = Object.fromEntries(["c1", "c2", "c3", "c4", "c5", "c6", "c7", "d1"].map((id) => [id, { games: 2 }]));
    const q = plan(roster(ahead), []);
    expect(q[0].hard).toBe(true);
    expect(q.some((i) => i.lower)).toBe(false);
  });

  it("upper players alternate: right after a hard game even every round stays mixed for those four", () => {
    const players = roster();
    // a1, a2, a3 and b1 played the hard game and nothing else; only a4 and a5 are still within their share
    expect(plan(players, [hard, lower], { hardEvery: 1 }).some((i) => i.hard)).toBe(false);
  });

  it("the lower game goes to the court that frees while the hard game is playing", () => {
    const players = roster();
    const running: Match = { ...hard, status: "in_progress", courtId: "1" };
    const withHard = courtSuggestions(courts, players, [running], [], {}, now, [], true);
    expect(withHard["2"]!.lower).toBe(true);
    // the hard game has ended and no lower game came: the next match is an ordinary one
    const after = courtSuggestions(courts, players, [{ ...hard, courtId: "1" }], [], {}, now, [], true);
    expect(after["1"]!.lower).toBeFalsy();
    expect(after["1"]!.hard).toBeFalsy();
  });

  it("an all-upper match picked by hand starts the rhythm, and the next pick is the lower game", () => {
    const players = roster();
    const byHand: Match = { ...completed("hand", ["a1", "a2"], ["a3", "a4"], 0, 0), status: "in_progress", courtId: "1" };
    expect(buildSuggestion(players, [byHand], [], [], 0, { hardGames: true, openCourts: 2 })!.lower).toBe(true);
    const done = { ...byHand, status: "completed" as const };
    const next = buildSuggestion(players, [done], [], [], 0, { hardGames: true, openCourts: 2 })!;
    expect(next.hard).toBeFalsy();
    expect(next.lower).toBeFalsy();
  });

  it("three upper players waiting plus one just off court make the hard game; one on two in a row does not", () => {
    const base = roster({ a5: { status: "paused" }, b1: { status: "paused" } }); // only a1..a4 are upper and ready
    const justOff = base.map((p) => (p.id === "a4" ? { ...p, consecutiveGames: 1 } : p));
    const sug = buildSuggestion(justOff, [], [], [], 0, { hardGames: true, openCourts: 2 })!;
    expect(sug.hard).toBe(true);
    expect(sug.four.map((p) => p.id).sort()).toEqual(["a1", "a2", "a3", "a4"]);
    const twoInARow = base.map((p) => (p.id === "a4" ? { ...p, consecutiveGames: 2 } : p));
    expect(buildSuggestion(twoInARow, [], [], [], 0, { hardGames: true, openCourts: 2 })!.hard).toBeFalsy();
  });

  it("with the switch off nothing here applies", () => {
    expect(plan(roster(), [], { hardGames: false }).some((i) => i.hard || i.lower)).toBe(false);
  });

  it("a kept lower game goes stale when a tier change puts a non-lower player in it", () => {
    const players = roster();
    const first = plan(players, []);
    const inLower = first[1].team1[0];
    const changed = players.map((p) => (p.id === inLower ? { ...p, level: "A" as const } : p));
    const second = plan(changed, [], { existing: first });
    expect(second[1] ? ids(second[1]).includes(inLower) : false).toBe(false);
  });

  it("a locked mixed match is kept even when a hard game is due", () => {
    const players = roster();
    const locked: QueueItem = { team1: ["a4", "c4"], team2: ["a5", "c5"], seed: 0, reasons: [], balanceNote: null };
    const q = plan(players, [], { existing: [locked] });
    expect(ids(q[0]).sort()).toEqual(["a4", "a5", "c4", "c5"]);
    expect(q[1].hard).toBe(true);
  });
});

describe("plannedChoices", () => {
  const names = ["Ana", "Bayu", "Citra", "Dewi", "Eko", "Fani", "Gita", "Hadi", "Indra", "Joko"].map(player);
  const item = (t1: [string, string], t2: [string, string], extra: Partial<QueueItem> = {}): QueueItem => ({ team1: t1, team2: t2, seed: 0, reasons: [], balanceNote: null, ...extra });
  const running = (id: string, courtId: string, t1: [string, string], t2: [string, string]): Match => ({ ...completed(id, t1, t2, 0, 0), courtId, status: "in_progress" });
  const plan = [item(["ana", "bayu"], ["citra", "dewi"], { hard: true }), item(["eko", "fani"], ["gita", "hadi"], { lower: true }), item(["indra", "joko"], ["ana", "eko"], { noD: true }), item(["ana", "citra"], ["eko", "gita"])];

  it("lists the planned matches with their kind and names", () => {
    const out = plannedChoices(plan, names, [], null, null);
    expect(out.map((c) => [c.index, c.kind, c.names, c.disabled])).toEqual([
      [0, "hard", "Ana & Bayu vs Citra & Dewi", false],
      [1, "lower", "Eko & Fani vs Gita & Hadi", false],
      [2, "noD", "Indra & Joko vs Ana & Eko", false],
      [3, null, "Ana & Citra vs Eko & Gita", false],
    ]);
    expect(out[0].team1).toEqual(["ana", "bayu"]);
    expect(out[0].team2).toEqual(["citra", "dewi"]);
  });

  it("dims one with a player on another court's match, but not one using this court's own four", () => {
    const here = running("m1", "1", ["ana", "bayu"], ["citra", "dewi"]);
    const there = running("m2", "2", ["eko", "fani"], ["zed", "yan"]);
    const out = plannedChoices(plan, names, [here, there], here, null);
    expect(out.map((c) => c.disabled)).toEqual([false, true, true, true]);
  });

  it("leaves out the match the sheet already shows", () => {
    const current = { t1: ["ana", "bayu"] as [string, string], t2: ["dewi", "citra"] as [string, string] };
    const out = plannedChoices(plan, names, [], null, current);
    expect(out.map((c) => c.index)).toEqual([1, 2, 3]);
  });
});

describe("form", () => {
  // results for "me", oldest first: W won, L lost, T tied (or no winner)
  const run = (results: string): Match[] =>
    [...results].map((r, i) => completed("f" + i, ["me", "p"], ["x", "y"], r === "W" ? 21 : r === "L" ? 10 : 15, r === "W" ? 10 : r === "L" ? 21 : 15));

  it("a streak is three wins in the last four, a struggle three losses", () => {
    for (const r of ["WWW", "LWWW", "WWWW"]) expect(formOf("me", undefined, run(r))).toBe("streak");
    for (const r of ["LLL", "WLLL", "LLLL"]) expect(formOf("me", undefined, run(r))).toBe("struggling");
  });

  it("two matches, or a mixed record, is no form", () => {
    for (const r of ["", "W", "WW", "WWLL", "WLWL", "LLW"]) expect(formOf("me", undefined, run(r))).toBeUndefined();
  });

  it("ties are skipped before taking the last four", () => {
    expect(formOf("me", undefined, run("WTWW"))).toBe("streak");
    expect(formOf("me", undefined, run("WWT"))).toBeUndefined();
    expect(formOf("me", undefined, [completed("n", ["me", "p"], ["x", "y"], 0, 0), ...run("WW")])).toBeUndefined();
  });

  it("only matches since the tier was set count", () => {
    expect(formOf("me", 2, run("WWLLL"))).toBe("struggling");
    expect(formOf("me", 3, run("WWLLL"))).toBeUndefined();
  });

  it("an unscored or uncounted match is not part of it", () => {
    const pending: Match = { ...completed("q", ["me", "p"], ["x", "y"], 0, 0), counted: false, scorePending: true };
    expect(formOf("me", undefined, [pending, ...run("WW")])).toBeUndefined();
  });

  it("matchesSinceTier keeps what came after the tier was set, uncounted matches included", () => {
    const uncounted: Match = { ...completed("u", ["me", "p"], ["x", "y"], 5, 5), counted: false };
    const all = [...run("WL"), uncounted, ...run("W").map((m) => ({ ...m, id: "late" }))];
    expect(matchesSinceTier("me", undefined, all)).toHaveLength(4);
    expect(matchesSinceTier("me", 2, all).map((m) => m.id)).toEqual(["u", "late"]);
    expect(matchesSinceTier("me", 3, all).map((m) => m.id)).toEqual(["late"]);
    expect(matchesSinceTier("me", 4, all).map((m) => m.id)).toEqual([]);
  });

  it("adding a score later to an earlier match does not pull older matches back into the count", () => {
    // M1 counted, M2 closed with Next match (not counted yet), M3 counted: the tier is set here
    // (a match's id carries when it started, and the tier mark is a time since 2026-12-26 rather than a position)
    const T0 = 1_798_000_000_000;
    const id = (n: number) => "m" + (T0 + n * 60000);
    const pending: Match = { ...completed(id(2), ["me", "p"], ["x", "y"], 0, 0), counted: false, scorePending: true };
    const early = [completed(id(1), ["me", "p"], ["x", "y"], 21, 10), pending, completed(id(3), ["me", "p"], ["x", "y"], 21, 10)];
    const base = [makeBlankPlayer("me", "me", "B", "ready"), makeBlankPlayer("p", "p", "B", "ready")];
    const moved = changeTier(base, [], "me", "A", early, T0 + 3.5 * 60000).players.find((q) => q.id === "me")!;
    const later = [completed(id(4), ["me", "p"], ["x", "y"], 21, 10), completed(id(5), ["me", "p"], ["x", "y"], 21, 10)];
    const scored = { ...completed(id(2), ["me", "p"], ["x", "y"], 21, 10) }; // the score is added afterwards
    expect(formOf("me", moved, [early[0], scored, early[2], ...later])).toBeUndefined();
    expect(matchesSinceTier("me", moved, [early[0], scored, early[2], ...later]).map((m) => m.id)).toEqual([id(4), id(5)]);
  });

  it("recomputePlayerStats gives the form, and no form key to anyone without it", () => {
    const players = ["me", "p", "x", "y"].map((id) => makeBlankPlayer(id, id, "C", "ready"));
    const out = recomputePlayerStats(players, run("WWW"));
    expect(out.find((q) => q.id === "me")!.form).toBe("streak");
    expect(out.find((q) => q.id === "x")!.form).toBe("struggling");
    const flat = recomputePlayerStats(players, run("WW"));
    expect("form" in flat.find((q) => q.id === "me")!).toBe(false);
  });

  it("splitPoints adds half a tier for a streak and takes half off for a struggle", () => {
    expect(splitPoints({ level: "C" })).toBe(1);
    expect(splitPoints({ level: "C", form: "streak" })).toBe(1.5);
    expect(splitPoints({ level: "C", form: "struggling" })).toBe(0.5);
    expect(splitPoints({ level: "B", tierUnconfirmed: true, form: "streak" })).toBe(1.5);
  });

  it("a streak player gets the weaker partner and a struggling one the stronger", () => {
    const T = (id: string, level: SkillLevel, form?: "streak" | "struggling"): Player => ({ ...makeBlankPlayer(id, id, level, "ready"), ...(form ? { form } : {}) });
    const hot = pickBalancedFoursome([T("a", "A"), T("b", "B"), T("c1", "C", "streak"), T("c2", "C")]);
    const withHot = [hot.team1, hot.team2].find((t) => t.some((q) => q.id === "c1"))!;
    expect(withHot.map((q) => q.id)).toContain("b");
    const cold = pickBalancedFoursome([T("a", "A"), T("b", "B"), T("c1", "C", "struggling"), T("c2", "C")]);
    const withCold = [cold.team1, cold.team2].find((t) => t.some((q) => q.id === "c1"))!;
    expect(withCold.map((q) => q.id)).toContain("a");
  });

  it("changeTier restarts the count and clears the watch and a hidden suggestion", () => {
    const base = makeBlankPlayer("me", "me", "C", "ready");
    const players = [{ ...base, watch: true as const, suggestHiddenAt: 2 }, makeBlankPlayer("p", "p", "C", "ready")];
    const moved = changeTier(players, [], "me", "B", run("WWL"), 1_798_000_000_000).players.find((q) => q.id === "me")!;
    expect(moved.tierSetAt).toBe(1_798_000_000_000);
    expect("tierSince" in moved).toBe(false);
    expect("watch" in moved).toBe(false);
    expect("suggestHiddenAt" in moved).toBe(false);
    const fresh = changeTier(players, [], "me", "B").players.find((q) => q.id === "me")!;
    expect("tierSince" in fresh).toBe(false);
    expect("tierSetAt" in fresh).toBe(false);
  });

  it("the match note names a player on a streak", () => {
    const four = ["Dery", "Ana", "Eko", "Fani"].map((n) => ({ ...makeBlankPlayer(n.toLowerCase(), n, "B", "ready"), ...(n === "Dery" ? { form: "streak" as const } : {}) }));
    const sug = buildSuggestion(four, [], [], [], 0)!;
    expect(sug.balanceNote).toContain(copy.reason.form("Dery", "streak"));
    expect(buildSuggestion(withoutForm(four), [], [], [], 0)!.balanceNote).not.toContain(copy.reason.form("Dery", "streak"));
  });
});

describe("tier suggestions and the watch mark", () => {
  const roster = (level: SkillLevel = "C", over: Partial<Player> = {}): Player[] => [
    { ...makeBlankPlayer("me", "Me", level, "ready"), ...over },
    ...["p", "x", "y"].map((id) => makeBlankPlayer(id, id, level, "ready")),
  ];
  // A: clearly above the prediction, S: about it, B: clearly below
  const results = (codes: string, mode: "score" | "winner" = "score"): Match[] =>
    [...codes].map((c, i) => ({
      ...completed("t" + i, ["me", "p"], ["x", "y"], c === "A" ? 21 : c === "S" ? 21 : 5, c === "A" ? 5 : c === "S" ? 19 : 21),
      resultMode: mode,
    }));
  const check = (players: Player[], matches: Match[]) => buildTierChecks(players, matches).find((c) => c.id === "me");

  it("two matches clearly above and one about suggest one tier up", () => {
    const c = check(roster("C"), results("ASA"))!;
    expect([c.kind, c.suggested, c.level]).toEqual(["suggest", "B", "C"]);
    expect(c.matches).toHaveLength(3);
  });

  it("two clearly below and one about suggest one tier down", () => {
    const c = check(roster("B"), results("BSB"))!;
    expect([c.kind, c.suggested]).toEqual(["suggest", "C"]);
  });

  it("nothing when it is not clear enough", () => {
    expect(check(roster(), results("AA"))).toBeUndefined(); // two matches
    expect(check(roster(), results("ASS"))).toBeUndefined(); // one above
    expect(check(roster(), results("AAB"))).toBeUndefined(); // one the other way
    expect(check(roster(), results("SSS"))).toBeUndefined();
  });

  it("never above A or below D", () => {
    expect(check(roster("A"), results("AAA"))).toBeUndefined();
    expect(check(roster("D"), results("BBB"))).toBeUndefined();
  });

  it("a Winner-only night gives no suggestion, but a watched player still shows", () => {
    expect(check(roster(), results("AAA", "winner"))).toBeUndefined();
    const w = check(roster("C", { watch: true }), results("AAA", "winner"))!;
    expect(w.kind).toBe("watch");
    expect(w.matches).toHaveLength(3);
  });

  it("matches before the tier was set do not count", () => {
    expect(check(roster("C", { tierSince: 2 }), results("AAS"))).toBeUndefined();
    expect(check(roster("C", { tierSince: 1 }), results("SAAA"))!.kind).toBe("suggest");
  });

  it("an unscored match gives no verdict and no suggestion", () => {
    const pending: Match = { ...results("A")[0], id: "pend", counted: false, scorePending: true };
    expect(check(roster(), [pending, ...results("AA")])).toBeUndefined();
  });

  it("Not yet hides it until two more counted matches", () => {
    expect(check(roster("C", { suggestHiddenAt: 3 }), results("ASA"))).toBeUndefined();
    expect(check(roster("C", { suggestHiddenAt: 3 }), results("ASAAS"))!.kind).toBe("suggest");
    expect(check(roster("C", { suggestHiddenAt: 3 }), results("ASAA"))).toBeUndefined();
  });

  it("a watched player is listed once, as a watch, even with a guessed tier; nothing without a match", () => {
    const g = roster("C", { watch: true, tierUnconfirmed: true });
    const found = buildTierChecks(g, results("S")).filter((c) => c.id === "me");
    expect(found).toHaveLength(1);
    expect(found[0].kind).toBe("watch");
    expect(check(roster("C", { watch: true }), [])).toBeUndefined();
  });

  it("a watched player with a guessed tier keeps the guess marked", () => {
    expect(check(roster("C", { watch: true, tierUnconfirmed: true }), results("S"))!.tierUnconfirmed).toBe(true);
    expect(check(roster("C", { watch: true }), results("S"))!.tierUnconfirmed).toBeUndefined();
  });

  it("a guessed tier is still the new-player check", () => {
    expect(check(roster("C", { tierUnconfirmed: true }), results("S"))!.kind).toBe("new");
  });

  it("nobody to show gives an empty list", () => {
    expect(buildTierChecks(roster(), results("SSS"))).toEqual([]);
  });
});
