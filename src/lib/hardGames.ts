import type { Match, Player, SkillLevel } from "../types";

/** An A/B player who has carried a lower-tier (C or D) partner this many
 * times since their last all-A/B ("hard") game is due a hard game. */
export const HARD_GAME_AFTER_CARRIES = 2;

/** The tier a player counts as in relief games and A-with-C avoidance: none
 * while it's still a guess (`tierUnconfirmed`), so they're neither upper nor
 * lower, and no match holding them is hard or D-free. */
export function matchLevel(p: Pick<Player, "level" | "tierUnconfirmed">): SkillLevel | undefined {
  return p.tierUnconfirmed ? undefined : p.level;
}

/** Upper tier: A or B. */
export function isUpper(level: SkillLevel | undefined): boolean {
  return level === "A" || level === "B";
}

/** Lower tier: C or D. Explicit, so a player we no longer know about
 * (deleted, no level) is neither upper nor lower. */
export function isLower(level: SkillLevel | undefined): boolean {
  return level === "C" || level === "D";
}

/** A D-free match: all four known and none in tier D. A C who has carried a D
 * partner is given one as relief (see `dCarriesSinceRelief`). */
export function isDFreeMatch(
  m: Pick<Match, "t1" | "t2">,
  levelOf: (id: string) => SkillLevel | undefined,
): boolean {
  return [...m.t1, ...m.t2].every((id) => {
    const level = levelOf(id);
    return level === "A" || level === "B" || level === "C";
  });
}

/** A hard match has all four players in the upper tier. A player we no longer
 * know about (deleted) has no level, so the match isn't hard. */
export function isHardMatch(
  m: Pick<Match, "t1" | "t2">,
  levelOf: (id: string) => SkillLevel | undefined,
): boolean {
  return [...m.t1, ...m.t2].every((id) => isUpper(levelOf(id)));
}

/** How often a hard game (with a lower game beside it) is due: every round, every
 * 2nd or every 3rd (the Manage setting). */
export type HardEvery = 1 | 2 | 3;

/** The saved setting as a `HardEvery`: 1 and 3 only when exactly those; missing
 * (a session saved before the setting) or anything else means every 2nd round. */
export function hardEveryOf(value: number | undefined): HardEvery {
  return value === 1 || value === 3 ? value : 2;
}

/** A lower match has all four players in the lower tier (C or D). A player we no
 * longer know about, or whose tier is still a guess, has no matching tier, so the
 * match isn't lower. */
export function isLowerMatch(
  m: Pick<Match, "t1" | "t2">,
  levelOf: (id: string) => SkillLevel | undefined,
): boolean {
  return [...m.t1, ...m.t2].every((id) => isLower(levelOf(id)));
}

/** How many matches come after the last hard (all-upper) match in the list, whatever
 * their status and however they came about; null when there is no hard match. */
export function matchesSinceHard(matches: Match[], levelOf: (id: string) => SkillLevel | undefined): number | null {
  for (let i = matches.length - 1; i >= 0; i--) if (isHardMatch(matches[i], levelOf)) return matches.length - 1 - i;
  return null;
}

/** A lower match has started since the last hard match, so the hard game already has its companion. */
export function lowerSinceHard(matches: Match[], levelOf: (id: string) => SkillLevel | undefined): boolean {
  for (let i = matches.length - 1; i >= 0; i--) {
    if (isHardMatch(matches[i], levelOf)) return false;
    if (isLowerMatch(matches[i], levelOf)) {
      // a lower match counts only if a hard match came before it
      return matches.slice(0, i).some((m) => isHardMatch(m, levelOf));
    }
  }
  return false;
}

/** Whether a hard game is due: none has started yet, or `every × openCourts − 1`
 * matches have started since the last one (its own companion lower game included),
 * so with 2 courts every 2nd round it is Hard, Lower, Mixed, Mixed, Hard. */
export function hardDue(matches: Match[], levelOf: (id: string) => SkillLevel | undefined, openCourts: number, every: HardEvery): boolean {
  const since = matchesSinceHard(matches, levelOf);
  return since === null || since >= every * openCourts - 1;
}

/** Carries since each upper player's last hard game, by current tier. Walks
 * the matches in order: any hard match (even one still on court) resets its
 * four to 0; a completed non-hard match adds 1 for each upper player whose
 * partner is lower tier (C or D). */
export function carriesSinceHard(players: Player[], matches: Match[]): Map<string, number> {
  const level = new Map(players.map((p) => [p.id, matchLevel(p)] as const));
  const levelOf = (id: string) => level.get(id);
  const carries = new Map<string, number>();
  for (const p of players) if (isUpper(matchLevel(p))) carries.set(p.id, 0);

  for (const m of matches) {
    if (isHardMatch(m, levelOf)) {
      for (const id of [...m.t1, ...m.t2]) carries.set(id, 0);
      continue;
    }
    if (m.status !== "completed") continue;
    for (const team of [m.t1, m.t2]) {
      const [x, y] = team;
      if (carries.has(x) && isLower(levelOf(y))) carries.set(x, carries.get(x)! + 1);
      if (carries.has(y) && isLower(levelOf(x))) carries.set(y, carries.get(y)! + 1);
    }
  }
  return carries;
}

/** Carries since each C player's last D-free match, by current tier. The same
 * walk as `carriesSinceHard`: any D-free match (even one still on court) resets
 * its C players to 0; a completed match adds 1 for each C whose partner is a D. */
export function dCarriesSinceRelief(players: Player[], matches: Match[]): Map<string, number> {
  const level = new Map(players.map((p) => [p.id, matchLevel(p)] as const));
  const levelOf = (id: string) => level.get(id);
  const carries = new Map<string, number>();
  for (const p of players) if (matchLevel(p) === "C") carries.set(p.id, 0);

  for (const m of matches) {
    if (isDFreeMatch(m, levelOf)) {
      for (const id of [...m.t1, ...m.t2]) if (carries.has(id)) carries.set(id, 0);
      continue;
    }
    if (m.status !== "completed") continue;
    for (const team of [m.t1, m.t2]) {
      const [x, y] = team;
      if (carries.has(x) && levelOf(y) === "D") carries.set(x, carries.get(x)! + 1);
      if (carries.has(y) && levelOf(x) === "D") carries.set(y, carries.get(y)! + 1);
    }
  }
  return carries;
}

/** Decides whether a hard game can be planned from this pool, and who it must
 * include. `pool` is priority-ordered with back-to-back-limited players
 * already removed. Null unless the feature is on and no hard game is already
 * on court or planned. Two kinds, the upper one first:
 * - "upper": all A/B, for an A/B player who has carried a C or D partner
 *   (`carries`). Not while a C or D must play, nor when leaving one out would
 *   take them to the must-play line (`waitLimit`); needs 4+ upper players.
 * - "mid": a match with no D, for a C who has carried a D partner
 *   (`dCarries`). The same, for D players only; needs 4+ players in A–C.
 *
 * The wait guard: a hard game leaves every lower-tier player out, so one who
 * has already waited `waitLimit − 1` matches would reach the must-play line
 * because of it. The game waits for a later match instead; the due players
 * keep their carries. */
export function hardGamePick(args: {
  pool: Player[];
  mustPlay: Player[];
  carries: Map<string, number>;
  /** Carries of C players (see `dCarriesSinceRelief`); without it there are no "mid" games. */
  dCarries?: Map<string, number>;
  enabled: boolean;
  hardActive: boolean;
  /** The must-play line: players who have waited this many matches must play
   * (`mustPlayAfter` in session.ts). Without it only must-play players block. */
  waitLimit?: number;
}): { forced: Player[]; candidates: Player[]; due: Player[]; kind: "upper" | "mid" } | null {
  const { pool, mustPlay, carries, dCarries, enabled, hardActive, waitLimit = Infinity } = args;
  if (!enabled || hardActive) return null;
  const upper = upperPick(pool, mustPlay, carries, waitLimit);
  if (upper) return { ...upper, kind: "upper" };
  const mid = dCarries ? midPick(pool, mustPlay, dCarries, waitLimit) : null;
  return mid ? { ...mid, kind: "mid" } : null;
}

/** Whether leaving out the players `left` matches would make any of them wait
 * to the must-play line: they have waited `waitLimit − 1` or more. */
function nearDue(pool: Player[], left: (p: Player) => boolean, waitLimit: number): boolean {
  return pool.some((p) => left(p) && p.skipped + 1 >= waitLimit);
}

/** Whether a D-free match can hold them: A, B or C, and not just a guess. */
function inDFree(p: Player): boolean {
  const level = matchLevel(p);
  return level === "A" || level === "B" || level === "C";
}

/** A C who has carried a D partner HARD_GAME_AFTER_CARRIES times is due a D-free match. */
function midPick(pool: Player[], mustPlay: Player[], dCarries: Map<string, number>, waitLimit: number): { forced: Player[]; candidates: Player[]; due: Player[] } | null {
  const leftOut = (p: Player) => !inDFree(p);
  if (mustPlay.some(leftOut)) return null;
  if (nearDue(pool, leftOut, waitLimit)) return null;
  const candidates = pool.filter(inDFree);
  if (candidates.length < 4) return null;
  const carriesOf = (p: Player) => dCarries.get(p.id) ?? 0;
  const due = candidates.filter((p) => matchLevel(p) === "C" && carriesOf(p) >= HARD_GAME_AFTER_CARRIES).sort((a, b) => carriesOf(b) - carriesOf(a));
  if (due.length === 0) return null;
  const forced: Player[] = [];
  for (const p of [...mustPlay, ...due]) {
    if (!forced.some((f) => f.id === p.id)) forced.push(p);
  }
  return { forced: forced.slice(0, 4), candidates, due };
}

function upperPick(pool: Player[], mustPlay: Player[], carries: Map<string, number>, waitLimit: number): { forced: Player[]; candidates: Player[]; due: Player[] } | null {
  const upper = (p: Player) => isUpper(matchLevel(p));
  const leftOut = (p: Player) => !upper(p);
  if (mustPlay.some(leftOut)) return null;
  if (nearDue(pool, leftOut, waitLimit)) return null;

  const candidates = pool.filter(upper);
  if (candidates.length < 4) return null;

  const carriesOf = (p: Player) => carries.get(p.id) ?? 0;
  // Array.prototype.sort is stable, so ties keep pool order.
  const due = candidates
    .filter((p) => carriesOf(p) >= HARD_GAME_AFTER_CARRIES)
    .sort((a, b) => carriesOf(b) - carriesOf(a));
  if (due.length === 0) return null;

  const forced: Player[] = [];
  for (const p of [...mustPlay.filter(upper), ...due]) {
    if (!forced.some((f) => f.id === p.id)) forced.push(p);
  }
  return { forced: forced.slice(0, 4), candidates, due };
}
