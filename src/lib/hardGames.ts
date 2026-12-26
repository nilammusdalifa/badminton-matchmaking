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

/** With 8 or fewer players here (hosts left out) and exactly four of them confirmed A or B, every hard match is those same
 * four: 10 different groups in 17 matches with 8 players against 16 or 17 with the setting off (TC-44). Here is ready or resting. */
export function hardRepeatsSameFour(players: readonly Pick<Player, "status" | "isHost" | "level" | "tierUnconfirmed">[]): boolean {
  const here = players.filter((p) => !p.isHost && (p.status === "ready" || p.status === "paused"));
  return here.length <= 8 && here.filter((p) => isUpper(matchLevel(p))).length === 4;
}

/** How often a hard match is due for this group: the setting, but every 3rd round at most when it would be the same four
 * (`hardRepeatsSameFour`), so they meet the others in between. Every 3rd round, not none: with none an A/B player carried a
 * C or D up to 7 times with no hard match to follow (organizer's choice). */
export function effectiveHardEvery(players: readonly Pick<Player, "status" | "isHost" | "level" | "tierUnconfirmed">[], setting: number | undefined): HardEvery {
  return hardRepeatsSameFour(players) ? 3 : hardEveryOf(setting);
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

/** Upper players whose hard matches are more than half of the matches they have played
 * (`hard × 2 > played`, counting matches on court and planned ones in `matches`): the
 * next hard game waits for them, so A and B players alternate hard and mixed matches. */
export function hardShareBlocked(matches: Match[], levelOf: (id: string) => SkillLevel | undefined): Set<string> {
  const played = new Map<string, number>();
  const hard = new Map<string, number>();
  for (const m of matches) {
    const isHard = isHardMatch(m, levelOf);
    for (const id of [...m.t1, ...m.t2]) {
      played.set(id, (played.get(id) ?? 0) + 1);
      if (isHard) hard.set(id, (hard.get(id) ?? 0) + 1);
    }
  }
  return new Set([...hard].filter(([id, h]) => isUpper(levelOf(id)) && h * 2 > (played.get(id) ?? 0)).map(([id]) => id));
}

/** Decides what a plan slot becomes, and who it must include. `pool` is
 * priority-ordered with back-to-back-limited players already removed. Null unless
 * the feature is on. Three kinds:
 * - "upper": all A/B (a hard game), when the rhythm says one is due (`rhythmDue`,
 *   see `hardDue`) and four free upper players are there, and none is already on
 *   court or planned. Held back when a must-play player is neither upper nor lower
 *   (a guess, until they play), or when more lower players than the next slot can
 *   seat (`lowerSeats`: 4 with another open court, else 0) are at the must-play line.
 * - "lower": all C/D, the companion that follows a hard game that is on court or
 *   planned (`lowerFollows`), when four free lower players are there and every
 *   must-play player is lower, so anyone else at the line plays now in a mixed match.
 * - "mid": a match with no D, for a C who has carried a D partner
 *   (`dCarries`); never while a hard game is on.
 *
 * The wait guard: a hard game leaves lower players out, so one who has already
 * waited `waitLimit − 1` matches would reach the must-play line because of it. */
export function hardGamePick(args: {
  pool: Player[];
  mustPlay: Player[];
  /** Carries of C players (see `dCarriesSinceRelief`); without it there are no "mid" games. */
  dCarries?: Map<string, number>;
  enabled: boolean;
  hardActive: boolean;
  /** `hardDue(...)` for this moment. Default false. */
  rhythmDue?: boolean;
  /** A hard game is on court or planned and no lower game has followed it. Default false. */
  lowerFollows?: boolean;
  /** Lower players the next slot can seat. Default 0 (one court). */
  lowerSeats?: number;
  /** The must-play line: players who have waited this many matches must play
   * (`mustPlayAfter` in session.ts). Without it only must-play players block. */
  waitLimit?: number;
  /** Upper players who have had their share of hard games (`hardShareBlocked`): not picked for one unless they must play. */
  hardBlocked?: Set<string>;
}): { forced: Player[]; candidates: Player[]; due: Player[]; kind: "upper" | "mid" | "lower" } | null {
  const { pool, mustPlay, dCarries, enabled, hardActive, rhythmDue = false, lowerFollows = false, lowerSeats = 0, waitLimit = Infinity, hardBlocked = new Set<string>() } = args;
  if (!enabled) return null;
  if (hardActive) {
    const lower = lowerFollows ? lowerPick(pool, mustPlay) : null;
    return lower ? { ...lower, kind: "lower" } : null;
  }
  const upper = rhythmDue ? upperPick(pool, mustPlay, lowerSeats, waitLimit, hardBlocked) : null;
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

function upperPick(pool: Player[], mustPlay: Player[], lowerSeats: number, waitLimit: number, hardBlocked: Set<string>): { forced: Player[]; candidates: Player[]; due: Player[] } | null {
  const upper = (p: Player) => isUpper(matchLevel(p));
  const lower = (p: Player) => isLower(matchLevel(p));
  // a player whose tier is a guess is in neither game: if they must play, or are about to, a mixed match takes them first
  if (mustPlay.some((p) => !upper(p) && !lower(p))) return null;
  if (pool.some((p) => !upper(p) && !lower(p) && p.skipped + 1 >= waitLimit)) return null;
  // lower players at the line must all fit in the next slot
  if (mustPlay.filter(lower).length > lowerSeats) return null;
  if (pool.filter((p) => lower(p) && p.skipped + 1 >= waitLimit).length > lowerSeats) return null;

  // a must-play upper player is in it even on two games in a row, as the must-play rule says everywhere else
  const forced = mustPlay.filter(upper).slice(0, 4);
  // who has had their share of hard games waits for a mixed match, unless they must play
  const candidates = pool.filter((p) => upper(p) && (!hardBlocked.has(p.id) || forced.some((f) => f.id === p.id)));
  if (candidates.length < 4) return null;
  return { forced, candidates, due: [] };
}

function lowerPick(pool: Player[], mustPlay: Player[]): { forced: Player[]; candidates: Player[]; due: Player[] } | null {
  const lower = (p: Player) => isLower(matchLevel(p));
  // anyone at the line who isn't lower plays now, in a mixed match
  if (mustPlay.some((p) => !lower(p))) return null;
  const candidates = pool.filter(lower);
  if (candidates.length < 4) return null;
  return { forced: mustPlay.slice(0, 4), candidates, due: [] };
}
