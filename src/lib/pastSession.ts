// A night as it is kept in the library, and read back for the Past sessions screen.
import type { Court, Match, Player } from "../types";
import { newId, type PastMatch, type PastPlayer, type PastSession } from "./library";
import { buildStandings, lastActivityMs, makeBlankPlayer, matchStartedAt, pointsToOf, recomputePlayerStats, scoreLabel, type Standings } from "./session";

/** The parts of a live session a saved night is made from. */
export interface NightState {
  players: Player[];
  matches: Match[];
  courts: Court[];
  sessionName: string;
  sessionSchedule: string;
  sessionResultMode: PastSession["resultMode"];
  pointsTo?: number;
}

export function snapshotNight(input: { state: NightState; sessionId: string; now: number; savedFrom: "new" | "erase"; linkMoved?: boolean; id?: string }): PastSession {
  const { state, now } = input;
  const played = new Set<string>();
  for (const m of state.matches) for (const id of [...m.t1, ...m.t2]) played.add(id);
  // The stored players carry no results: games, wins and the score are worked out from the matches (as the
  // Rankings tab does), so that is where the score to keep has to come from.
  const withStats = new Map(recomputePlayerStats(state.players, state.matches).map((p) => [p.id, p]));
  // someone on the roster who never came (still "expected") isn't part of the night
  const players: PastPlayer[] = state.players
    .filter((p) => p.status !== "expected" || played.has(p.id))
    .map((stored) => {
      const p = withStats.get(stored.id) ?? stored;
      return {
        id: p.id,
        name: p.name,
        tier: p.level,
        confirmed: !p.tierUnconfirmed,
        host: !!p.isHost,
        ...(p.inRankings === false ? { inRankings: false as const } : {}),
        // the score on the Rankings tab at the end of the night, kept so it can be shown (and shared) later exactly as it was
        ...(state.sessionResultMode !== "none" && p.inRankings !== false && p.rankGames > 0 ? { score: scoreLabel(p) } : {}),
      };
    });
  const matches: PastMatch[] = state.matches.map((m) => ({
    id: m.id,
    num: m.num,
    courtId: m.courtId,
    status: m.status,
    t1: [m.t1[0], m.t1[1]],
    t2: [m.t2[0], m.t2[1]],
    s1: m.s1,
    s2: m.s2,
    startedAt: matchStartedAt(m),
    endedAt: null,
    pointsTo: pointsToOf(m.pointsTo ?? state.pointsTo),
    resultMode: m.resultMode ?? "score",
    madeBy: m.madeBy ?? null,
    ...(m.counted === false ? { counted: false as const } : {}),
    ...(m.endedEarly ? { endedEarly: true as const } : {}),
    ...(m.scorePending ? { scorePending: true as const } : {}),
  }));
  const starts = matches.flatMap((m) => (m.startedAt === null ? [] : [m.startedAt]));
  return {
    id: input.id ?? newId("n", now),
    sessionId: input.sessionId,
    name: state.sessionName,
    schedule: state.sessionSchedule,
    startedAt: starts.length ? Math.min(...starts) : null,
    endedAt: lastActivityMs(state.matches, state.players) ?? now,
    resultMode: state.sessionResultMode,
    pointsTo: pointsToOf(state.pointsTo),
    courts: state.courts.map((c) => ({ id: c.id, name: c.name })),
    players,
    matches,
    kind: "full",
    savedFrom: input.savedFrom,
    ...(input.linkMoved ? { linkMoved: true as const } : {}),
    updatedAt: now,
    deletedAt: null,
  };
}

/** The matches of a saved night as the app's own match type, so the score and rankings code reads them. */
export function nightMatches(night: PastSession): Match[] {
  return night.matches.map((m) => ({
    id: m.id,
    round: 0,
    num: m.num,
    courtId: m.courtId,
    status: m.status,
    t1: m.t1,
    t2: m.t2,
    s1: m.s1,
    s2: m.s2,
    elapsedAtTick0: 0,
    resultMode: m.resultMode,
    pointsTo: m.pointsTo,
    ...(m.madeBy ? { madeBy: m.madeBy } : {}),
    ...(m.counted === false ? { counted: false } : {}),
    ...(m.endedEarly ? { endedEarly: true } : {}),
    ...(m.scorePending ? { scorePending: true as const } : {}),
  }));
}

/** The people of a saved night with the stats that night's matches give them. */
export function nightPlayers(night: PastSession): Player[] {
  const base = night.players.map((p) => ({
    ...makeBlankPlayer(p.id, p.name, p.tier, "ready"),
    ...(p.confirmed ? {} : { tierUnconfirmed: true as const }),
    ...(p.host ? { isHost: true } : {}),
    ...(p.inRankings === false ? { inRankings: false } : {}),
  }));
  return recomputePlayerStats(base, nightMatches(night));
}

export function nightStandings(night: PastSession): Standings {
  return buildStandings(nightPlayers(night), night.resultMode);
}

/** Each ranked player's score for a full night, by player id: the one kept with the night, or, for a night saved
 * before scores were kept, worked out from its saved matches the way Rankings works it out (the matches are all
 * there, so this is a calculation, not a guess). Nobody without a counted match has one. A summary-only night, or one
 * that recorded no results, has none. */
export function nightScores(night: PastSession): Map<string, number> {
  const scores = new Map<string, number>();
  if (night.kind !== "full" || night.resultMode === "none") return scores;
  for (const p of nightPlayers(night)) if (p.inRankings !== false && p.rankGames > 0) scores.set(p.id, scoreLabel(p));
  for (const p of night.players) if (p.score !== undefined && p.inRankings !== false) scores.set(p.id, p.score);
  return scores;
}

/** First place, by name; empty when nobody is ranked (too few games, or no results were recorded). */
export function nightWinners(night: PastSession): string[] {
  if (night.kind === "summary") return night.summary?.topRankings.filter((t) => t.rank === 1).map((t) => t.name) ?? [];
  return nightStandings(night)
    .rows.filter((r) => r.rank === 1)
    .map((r) => r.player.name);
}

export function nightMatchCount(night: PastSession): number {
  return night.kind === "summary" ? (night.summary?.completedCount ?? 0) : night.matches.filter((m) => m.status === "completed").length;
}

export function nightPlayerCount(night: PastSession): number {
  return night.kind === "summary" ? (night.summary?.playersCount ?? 0) : night.players.length;
}
