import type { EditablePlayerOption, GamesPlayedRow, GamesPlayedVM, PlannedChoice } from "../types.viewmodel";
import type { CounterSnapshot, Court, HandPick, HandPickWarning, Match, PauseReason, Player, PlayerStatus, QueueItem, ResultMode, SessionHistoryEntry, SkillLevel, Suggestion, TierCheck } from "../types";
import { copy } from "./copy";
import type { ServeState } from "./serve";
import { APP_TIME_ZONE, zonedDate, zonedToEpoch } from "./locale";
import { dCarriesSinceRelief, effectiveHardEvery, hardDue, hardGamePick, hardShareBlocked, isDFreeMatch, isHardMatch, isLower, isLowerMatch, lowerSinceHard, matchLevel, type HardEvery } from "./hardGames";

const PHOTO_REMINDER_LEAD_MINUTES = 30;

/** Times written in a free-text schedule, as minutes after midnight: "19:00",
 * "19.00" (the usual Indonesian way), "7:30 PM", "7pm". A bare number
 * ("Wed 12 Nov") isn't a time — it needs a colon, a dot or am/pm. A dot only
 * counts when no further ".digits" follow, so a date like "1.12.2026" stays a
 * date. Out-of-range values are dropped. */
function scheduleTimes(schedule: string): number[] {
  const times: number[] = [];
  for (const m of schedule.matchAll(/(\d{1,2})(?:(?::|\.(?=\d{2}(?![.\d])))(\d{2}))?\s*(?:([ap])\.?m\b\.?)?/gi)) {
    const [, h, min, ampm] = m;
    if (min === undefined && !ampm) continue;
    let hour = parseInt(h, 10);
    const minute = min === undefined ? 0 : parseInt(min, 10);
    if (minute > 59) continue;
    if (ampm) {
      if (hour < 1 || hour > 12) continue;
      hour = (hour % 12) + (ampm.toLowerCase() === "p" ? 12 : 0);
    } else if (hour > 23) continue;
    times.push(hour * 60 + minute);
  }
  return times;
}

/** The end of a free-text schedule ("Rabu · 19:00–22:00") as "HH:MM", the
 * same time the photo reminder counts down to; null without a start and an end. */
export function scheduleEndTime(schedule: string): string | null {
  const times = scheduleTimes(schedule);
  if (times.length < 2) return null;
  const end = times[times.length - 1] % 1440;
  return String(Math.floor(end / 60)).padStart(2, "0") + ":" + String(end % 60).padStart(2, "0");
}

/** Minutes left when `now` falls in the last 30 minutes of the session named
 * by a free-text schedule ("Rabu · 19:00–22:00", "7pm-10pm", "22:00–00:30");
 * null otherwise, or when the text doesn't hold a start and an end time. The
 * first time is the start and the last is the end; an end at or before the
 * start means the session runs past midnight. */
export function photoReminderMinutes(schedule: string, now: Date): number | null {
  const times = scheduleTimes(schedule);
  if (times.length < 2) return null;
  const start = times[0];
  let end = times[times.length - 1];
  if (end <= start) end += 1440;
  const nowMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  // the session may have started today, or (past midnight) yesterday
  for (const endToday of [end, end - 1440]) {
    const left = endToday - nowMin;
    if (left > 0 && left <= PHOTO_REMINDER_LEAD_MINUTES) return Math.ceil(left);
  }
  return null;
}

/** How long after the scheduled end a late match can still be played before
 * the session counts as over (and a later start is read as the next day's). */
const SCHEDULE_END_SLACK_MS = 60 * 60000;

/** Whether the session named by a free-text schedule ("Rabu, 19:00–22:00") has
 * passed its end, read in `timeZone`. The text has no date, so `anchorMs` says
 * which day it was held: any moment known to belong to it (a match start, a
 * player coming off court). The end is the first one at most an hour before
 * that anchor or later, so a match that runs a little over doesn't end the
 * session early, and the clock times of the next week don't either. False when
 * the text has no start and end, or when there's no anchor to place it by. */
export function scheduleEnded(schedule: string, anchorMs: number | null, nowMs: number, timeZone: string = APP_TIME_ZONE): boolean {
  const times = scheduleTimes(schedule);
  if (times.length < 2 || anchorMs === null) return false;
  const start = times[0];
  let end = times[times.length - 1];
  if (end <= start) end += 1440; // runs past midnight
  const day = zonedDate(anchorMs, timeZone);
  for (const offset of [-1, 0, 1]) {
    const endMs = zonedToEpoch({ ...day, day: day.day + offset }, end, timeZone);
    if (endMs >= anchorMs - SCHEDULE_END_SLACK_MS) return nowMs > endMs;
  }
  return false;
}

/** When a match started, read from its id ("m" + the epoch ms it was created
 * at); null for an id that isn't one of those. */
export function matchStartedAt(match: Pick<Match, "id">): number | null {
  const m = match.id.match(/^m(\d{12,})$/);
  return m ? Number(m[1]) : null;
}

/** True when a new match can go on this court with these four: the court has
 * no match in progress and none of the four is on any court. Checked against
 * the newest state, so two taps handled before a re-render can't both start one. */
export function canStartOnCourt(matches: Match[], courtId: string, four: string[]): boolean {
  const live = matches.filter((m) => m.status === "in_progress");
  return !live.some((m) => m.courtId === courtId) && !live.some((m) => [...m.t1, ...m.t2].some((id) => four.includes(id)));
}

/** How soon after a match starts a one-tap result ("Team A won", "Match
 * finished") is accepted. The result buttons appear where Start match was, so
 * a double-tap on Start would otherwise also record a result. */
export const QUICK_FINISH_GUARD_MS = 600;

/** True when a one-tap result may be recorded: the match is still in progress
 * and has been running at least `QUICK_FINISH_GUARD_MS` (a match whose id
 * carries no start time is always allowed). */
export function canQuickFinish(match: Match | undefined, nowMs: number): boolean {
  if (!match || match.status !== "in_progress") return false;
  const startedAt = matchStartedAt(match);
  return startedAt === null || nowMs - startedAt >= QUICK_FINISH_GUARD_MS;
}

/** True when a one-tap result was held back only because the match started a
 * moment ago (not because it is already finished): worth telling the umpire,
 * since a deliberate quick back-fill tap is otherwise lost without a word. */
export function quickFinishTooSoon(match: Match | undefined, nowMs: number): boolean {
  return !!match && match.status === "in_progress" && !canQuickFinish(match, nowMs);
}

/** The latest moment known to belong to the session: a match start, or a
 * player becoming free. Null on a session with neither. */
export function lastActivityMs(matches: Match[], players: Pick<Player, "idleSince">[]): number | null {
  let latest: number | null = null;
  for (const t of [...matches.map(matchStartedAt), ...players.map((p) => p.idleSince ?? null)]) {
    if (t !== null && (latest === null || t > latest)) latest = t;
  }
  return latest;
}

const COURT_CLOSE_LEAD_MINUTES = 10;
/** From this long before its closing time a court stops being offered new
 * matches — one started now wouldn't finish in time. */
export const COURT_CLOSING_SOON_MINUTES = 15;
/** How long after its closing time a court keeps being handled. Bounded so a
 * court left over from a past session doesn't act up hours later. */
const COURT_CLOSE_GRACE_MINUTES = 120;

/** "HH:MM" as a time input yields it, as minutes after midnight; null when
 * missing or malformed. */
export function parseClockTime(value: string | undefined): number | null {
  const m = value?.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hour = parseInt(m[1], 10);
  const minute = parseInt(m[2], 10);
  return hour > 23 || minute > 59 ? null : hour * 60 + minute;
}

/** Minutes until a court's closing time (negative once it has passed, down to
 * two hours after); null when it has no valid closing time, or when that time
 * is more than 12 hours away either way. Compared around the clock, so a court
 * closing at 00:15 still counts at 23:55. */
export function minutesToClose(court: Court, now: Date): number | null {
  const closeMin = parseClockTime(court.closesAt);
  if (closeMin === null) return null;
  const nowMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const diff = ((((closeMin - nowMin + 720) % 1440) + 1440) % 1440) - 720; // (-720, 720]
  return diff <= -COURT_CLOSE_GRACE_MINUTES ? null : diff;
}

/** Matches started on a court this session, running or finished. */
function courtMatchCount(courtId: string, matches: Match[]): number {
  return matches.filter((m) => m.courtId === courtId).length;
}

/** The organizer chose to run this court past its closing time and the one
 * more match that allowed hasn't been started yet. */
function keptOpen(court: Court, matches: Match[]): boolean {
  return court.keepOpenFor !== undefined && court.keepOpenFor === court.closesAt && courtMatchCount(court.id, matches) <= (court.keepOpenBase ?? 0);
}

/** Within 15 minutes of closing (or past it), still open, and not kept open:
 * no new match should start here. */
export function isCourtClosingSoon(court: Court, matches: Match[], now: Date): boolean {
  const left = minutesToClose(court, now);
  return left !== null && left <= COURT_CLOSING_SOON_MINUTES && !court.paused && !keptOpen(court, matches);
}

/** Courts that can take a new match: not paused and not closing soon. */
export function openCourts(courts: Court[], matches: Match[], now: Date): Court[] {
  return courts.filter((c) => !c.paused && !isCourtClosingSoon(c, matches, now));
}

/** Open past the closing window on the organizer's say-so, with one more
 * match still to start — what the court card reports as "kept open". */
export function isCourtKeptOpen(court: Court, matches: Match[], now: Date): boolean {
  const left = minutesToClose(court, now);
  return left !== null && left <= COURT_CLOSING_SOON_MINUTES && !court.paused && keptOpen(court, matches);
}

/** Its closing time has passed (within the last two hours). */
export function isCourtPastClosing(court: Court, now: Date): boolean {
  const left = minutesToClose(court, now);
  return left !== null && left <= 0;
}

/** Courts that have reached their closing time with nothing being played on
 * them, and should now pause themselves. */
export function courtsDueToPause(courts: Court[], matches: Match[], now: Date): Court[] {
  return courts.filter((court) => {
    const left = minutesToClose(court, now);
    if (left === null || left > 0 || court.paused || keptOpen(court, matches)) return false;
    return !matches.some((m) => m.status === "in_progress" && m.courtId === court.id);
  });
}

/** Whether a court that is playing offers Next match: not once the session has ended,
 * and not inside the closing window (the same gate a free court has: "Closing soon"),
 * unless the organizer kept it open. */
export function nextMatchAllowed(court: Court, matches: Match[], now: Date, sessionEnded: boolean): boolean {
  return !sessionEnded && !isCourtClosingSoon(court, matches, now);
}

/** Courts as a new session finds them: everything reopened, and last
 * session's "keep open" choices forgotten. Names and closing times carry over. */
export function resetCourtsForNewSession(courts: Court[]): Court[] {
  return courts.map((court) => {
    const next = { ...court };
    delete next.paused;
    delete next.keepOpenFor;
    delete next.keepOpenBase;
    return next;
  });
}

/** Resuming only unpauses. Inside the closing window the court then shows
 * "Closing soon" like any other; it takes an explicit Keep open to run past
 * closing time. */
export function resumeCourt(court: Court): Court {
  const next = { ...court };
  delete next.paused;
  return next;
}

/** Keep open: one more match may start on this court, whether it is idle,
 * mid-match or paused past closing. Pressed again while that match runs, it
 * allows another. The court then closes normally when the match is over. */
export function keepCourtOpen(court: Court, matches: Match[]): Court {
  if (!court.closesAt) return court;
  const next: Court = { ...court, keepOpenFor: court.closesAt, keepOpenBase: courtMatchCount(court.id, matches) };
  delete next.paused;
  return next;
}

export interface CourtCloseReminder {
  courtId: string;
  name: string;
  closesAt: string;
  /** Whole minutes until closing; 0 or negative once it has passed. */
  minutesLeft: number;
  /** A match is still being played there, so it can't be paused yet. */
  busy: boolean;
}

/** Courts whose closing time is within the next 10 minutes, or passed in the
 * last two hours, and that are still open and not overridden — the ones the
 * organizer should hear about. */
export function courtCloseReminders(courts: Court[], matches: Match[], now: Date): CourtCloseReminder[] {
  const reminders: CourtCloseReminder[] = [];
  for (const court of courts) {
    const left = minutesToClose(court, now);
    if (left === null || left > COURT_CLOSE_LEAD_MINUTES || court.paused || keptOpen(court, matches)) continue;
    reminders.push({
      courtId: court.id,
      name: court.name,
      closesAt: court.closesAt!,
      minutesLeft: Math.ceil(left),
      busy: matches.some((m) => m.status === "in_progress" && m.courtId === court.id),
    });
  }
  return reminders;
}

/** Writes points entered in the scorekeeper onto the match itself while it's
 * still being played, so closing the sheet (or a viewer watching) doesn't
 * lose them. A completed match is only ever changed by an explicit save —
 * otherwise retyping a score while fixing it would rewrite rankings live. */
export function applyLiveScore(matches: Match[], matchId: string, s1: number, s2: number, serve?: ServeState | null): Match[] {
  return matches.map((m) => {
    if (m.id !== matchId || m.status !== "in_progress") return m;
    const next: Match = { ...m, s1, s2 };
    // null: the server is no longer known, drop the key (never write
    // `serve: undefined`, Firebase rejects it). undefined: leave it alone.
    if (serve === null) delete next.serve;
    else if (serve) next.serve = serve;
    return next;
  });
}

/** Identity of a session document for sync purposes: everything EXCEPT the
 * running points of matches still being played. Points entered in the
 * scorekeeper change many times a rally; pushing the whole session to
 * Firebase each time makes two devices' writes collide constantly (the
 * server only accepts a strictly higher `rev`, and the loser silently
 * diverges). Live points travel with the next real push instead, and so
 * does who serves, which changes with every point. */
export function syncFingerprint<T extends { matches: Match[] }>(data: T): string {
  return JSON.stringify({ ...data, matches: data.matches.map((m) => (m.status === "in_progress" ? { ...m, s1: 0, s2: 0, serve: undefined } : m)) });
}

/** The points on the board for a match that's still being played — what an
 * open scorekeeper sheet should show when another device changed the match
 * underneath it. Null for a finished or unknown match. */
export function liveScoreFor(matches: Match[], matchId: string | null): { s1: number; s2: number } | null {
  const m = matchId ? matches.find((x) => x.id === matchId) : undefined;
  return m && m.status === "in_progress" ? { s1: m.s1, s2: m.s2 } : null;
}

/** Firebase Realtime Database doesn't store empty arrays, so a snapshot
 * simply lacks a list that was just emptied (last partner request removed,
 * session reset, only match cancelled). Merging that snapshot over local
 * state must reset those lists, not keep the stale copy. */
export function withListDefaults<T extends { players?: Player[]; matches?: Match[]; courts?: Court[]; requestedPairs?: [string, string][]; queue?: QueueItem[] }>(
  payload: T,
): T & { players: Player[]; matches: Match[]; courts: Court[]; requestedPairs: [string, string][]; queue: QueueItem[] } {
  return { players: [], matches: [], courts: [], requestedPairs: [], queue: [], ...payload };
}

/** True when another roster entry already uses this name (trimmed,
 * case-insensitive). `exceptId` lets a player keep their own name while
 * being edited. */
export function nameTaken(players: Player[], name: string, exceptId?: string): boolean {
  const same = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  const key = same(name);
  return players.some((p) => p.id !== exceptId && same(p.name) === key);
}

/** A player can only be deleted outright while nothing refers to them — no
 * games played and no match (live or finished) listing them. Anyone else
 * would leave stats and history pointing at a person who no longer exists;
 * they can "Leave" instead, which keeps their record. */
export function canRemovePlayer(player: Player, matches: Match[]): boolean {
  return player.games === 0 && !matches.some((m) => m.t1.includes(player.id) || m.t2.includes(player.id));
}

/** True on a brand-new install: nothing set up at all. Having players but no
 * courts yet is a half-finished setup, not a first run. */
export function isFirstRun(playersCount: number, courtsCount: number): boolean {
  return playersCount === 0 && courtsCount === 0;
}

/** Games to 21 (win by 2, capped at 30) or to 30 (first to 30 wins). */
export type PointsTo = 21 | 30;

/** A saved points setting as a `PointsTo`: 30 only when exactly 30; missing (saved before the
 * setting existed) or anything else means 21. */
export function pointsToOf(value: number | undefined): PointsTo {
  return value === 30 ? 30 : 21;
}

export function isOverTarget(s1: number, s2: number, pointsTo: PointsTo = 21): boolean {
  if (pointsTo === 30) return s1 >= 30 || s2 >= 30;
  return (s1 >= 21 && s1 - s2 >= 2) || (s2 >= 21 && s2 - s1 >= 2) || s1 >= 30 || s2 >= 30;
}

/** Which team could win the game with the very next point (QA TC-77): neither once it is over, both at 29-29. */
export function gamePointFor(s1: number, s2: number, pointsTo: PointsTo = 21): { a: boolean; b: boolean } {
  if (isOverTarget(s1, s2, pointsTo)) return { a: false, b: false };
  return { a: isOverTarget(s1 + 1, s2, pointsTo), b: isOverTarget(s1, s2 + 1, pointsTo) };
}

/** What a typed or counted score says about the game, judged by that match's own points setting (QA TC-66):
 * "ok" is a finished game that can really happen; "tie" can never be a result; "unfinished" has no winner yet;
 * "impossible" has a winner but a score no game can end on (25-10 in a game to 21). */
export type ScoreCheck = "ok" | "tie" | "unfinished" | "impossible";
export function scoreCheck(s1: number, s2: number, pointsTo: PointsTo = 21): ScoreCheck {
  if (s1 === s2) return "tie";
  if (!isOverTarget(s1, s2, pointsTo)) return "unfinished";
  const hi = Math.max(s1, s2);
  const lo = Math.min(s1, s2);
  if (pointsTo === 30) return hi === 30 ? "ok" : "impossible";
  if (hi === 21) return "ok";
  if (hi > 30) return "impossible";
  // past 21 a game only goes on while it is close: 22-20, 23-21 ... and stops at 30 (30-28 or 30-29)
  return hi === 30 ? (lo >= 28 ? "ok" : "impossible") : lo === hi - 2 ? "ok" : "impossible";
}

/** Two characters for an avatar. Two-word names use both first letters
 * ("Budi Santoso" → BS); a name ending in a number keeps it, so "P01" and
 * "P02" stay apart (P1, P2); anything else is its first two letters. */
export function initialsFor(name: string): string {
  const words = (name || "?").trim().split(/\s+/);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  const numbered = words[0].match(/^(\D)\D*0*(\d+)$/);
  if (numbered) return (numbered[1] + numbered[2]).toUpperCase();
  return words[0].substring(0, 2).toUpperCase();
}

export function isPlaying(playerId: string, matches: Match[]): boolean {
  return matches.some(
    (m) => m.status === "in_progress" && (m.t1.includes(playerId) || m.t2.includes(playerId)),
  );
}

export function teamNames(ids: readonly string[], players: Player[]): string[] {
  return ids.map((id) => players.find((p) => p.id === id)?.name ?? "?");
}

/** Captures the rotation-fairness fields a match-start is about to touch —
 * the four joining players (about to have skipped reset and consecutiveGames
 * bumped) and every other ready, not-yet-playing player (about to have
 * skipped bumped) — using the *same* eligibility condition the mutation
 * itself uses, so nothing it will touch is missed. See `Match.counterSnapshot`. */
export function buildCounterSnapshot(players: Player[], matches: Match[], four: readonly string[]): Record<string, CounterSnapshot> {
  const snapshot: Record<string, CounterSnapshot> = {};
  for (const p of players) {
    if (four.includes(p.id) || (p.status === "ready" && !isPlaying(p.id, matches))) {
      snapshot[p.id] = { skipped: p.skipped, consecutiveGames: p.consecutiveGames, skipNextRound: p.skipNextRound, maxConsecutive: p.maxConsecutive };
      if (p.skipUntil) snapshot[p.id].skipUntil = p.skipUntil;
      // only the four lose their place in line (cancelling stamps them); the key is
      // left out rather than undefined, which Firebase rejects
      if (four.includes(p.id) && p.idleSince !== undefined) snapshot[p.id].idleSince = p.idleSince;
    }
  }
  return snapshot;
}

/** Restores each player's pre-match rotation fields from a snapshot — used
 * when cancelling a match that never actually finished, so it doesn't leave
 * permanent fairness drift behind. Players no longer on the roster, or not
 * covered by the snapshot, are left untouched; `idleSince` only where the
 * snapshot holds one. */
export function reverseCounterSnapshot(players: Player[], snapshot: Record<string, CounterSnapshot> | undefined): Player[] {
  if (!snapshot) return players;
  return players.map((p) => {
    const snap = snapshot[p.id];
    if (!snap) return p;
    const next: Player = { ...p, ...snap };
    // a skip that wasn't waiting on a match before this one started goes back to waiting
    if (!snap.skipUntil) delete next.skipUntil;
    return next;
  });
}

/** The roster after cancelling a match still on court: everyone's rotation
 * fields go back to just before it started (see `reverseCounterSnapshot`) —
 * including the four's place in line, so a mis-started round-1 match doesn't
 * send them to the back — and any "after this match" choice takes effect. A
 * snapshot saved without arrival times stamps the four free at `now`. */
export function cancelMatchPlayers(players: Player[], match: Pick<Match, "t1" | "t2" | "counterSnapshot">, now: number): Player[] {
  return reverseCounterSnapshot(applyAfterMatch(players, match, now), match.counterSnapshot);
}

/** Seconds a match has been running. Counted from its start time (in its id),
 * so a reload or another device reads the same; `elapsedAtTick0` is relative
 * to the tick of the page that started it, which restarts at 0 on every load,
 * so it is only the fallback for an id that carries no start time. */
export function matchElapsedSeconds(match: Match, nowMs: number, tick: number): number {
  const startedAt = matchStartedAt(match);
  const secs = startedAt !== null ? Math.floor((nowMs - startedAt) / 1000) : match.elapsedAtTick0 + tick;
  return Math.max(0, secs);
}

export function formatElapsed(match: Match, nowMs: number, tick: number): string {
  const secs = matchElapsedSeconds(match, nowMs, tick);
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}

/** Higher score = waited longer / more overdue for a game. Drives who gets
 * suggested next: rounds skipped dominate, back-to-back play and total
 * games act as tiebreakers so no one gets stuck sitting out forever. */
export function priorityScore(p: Player): number {
  return p.skipped * 10 - p.consecutiveGames * 3 - rotationGames(p) * 0.5;
}

/** Games as the rotation counts them: played plus any credited on joining late
 * (`Player.creditGames`). What who-plays-next and "behind" read; the numbers
 * players see and rankings use real games. */
export function rotationGames(p: Pick<Player, "games" | "creditGames">): number {
  return p.games + (p.creditGames ?? 0);
}

/** Highest priority first. Equal scores go to whoever became free earliest
 * (`idleSince`); players with no recorded time sort after any with one; still
 * equal keeps the input (roster) order, since the sort is stable. */
export function playerPriority(pool: Player[]): Player[] {
  return [...pool].sort((a, b) => {
    const byScore = priorityScore(b) - priorityScore(a);
    if (byScore !== 0) return byScore;
    const ai = a.idleSince ?? Infinity;
    const bi = b.idleSince ?? Infinity;
    if (ai === bi) return 0;
    return ai < bi ? -1 : 1;
  });
}

/** Marks a player ready and records when they became free to play. */
export function markReady(p: Player, now: number): Player {
  return { ...p, status: "ready", idleSince: now };
}

/** Puts `ids` into the rotation at `now` (check-in, back from a rest, rejoin,
 * added as ready). Someone behind everyone already in it (ready, not a host,
 * not joining now) is credited up to the fewest anyone there has, counting
 * completed matches plus credit, so they join the line and take turns instead
 * of playing every other match to catch up. Their wait count starts at 0, so a
 * rest doesn't keep a place ahead of the people who stayed. Credit is never
 * lowered; hosts get none; at the start of a night there is nobody to be behind. */
export function joinRotation(players: Player[], matches: Match[], ids: readonly string[], now: number): Player[] {
  const played = new Map<string, number>();
  for (const m of matches) if (m.status === "completed") for (const id of [...m.t1, ...m.t2]) played.set(id, (played.get(id) ?? 0) + 1);
  const total = (p: Player) => (played.get(p.id) ?? 0) + (p.creditGames ?? 0);
  const here = players.filter((p) => p.status === "ready" && !p.isHost && !ids.includes(p.id));
  const target = here.length > 0 ? Math.min(...here.map(total)) : null;
  return players.map((p) => {
    if (!ids.includes(p.id)) return p;
    const ready = { ...markReady(p, now), skipped: 0 };
    if (target === null || p.isHost || total(p) >= target) return ready;
    return { ...ready, creditGames: (p.creditGames ?? 0) + target - total(p) };
  });
}

/** Rest from the waiting list: paused, remembering their place in line (see
 * `Player.restUndo`). */
export function restPlayer(players: Player[], id: string, reason: PauseReason, now: number): Player[] {
  return players.map((p) => {
    if (p.id !== id) return p;
    const undo = { since: now, skipped: p.skipped, ...(p.idleSince !== undefined ? { idleSince: p.idleSince } : {}) };
    return { ...p, status: "paused" as const, pauseReason: reason, ...(p.status === "ready" ? { restUndo: undo } : {}) };
  });
}

/** Back to queue. Undoing a Rest before any match has started since puts them
 * back exactly where they were; otherwise they sat a match out by choice and
 * join the rotation afresh (`joinRotation`). */
export function backFromRest(players: Player[], matches: Match[], id: string, now: number): Player[] {
  const p = players.find((x) => x.id === id);
  const undo = p?.restUndo;
  const missedOne = !undo || matches.some((m) => (matchStartedAt(m) ?? 0) >= undo.since);
  const next = missedOne
    ? joinRotation(players, matches, [id], now).map((x) => (x.id === id ? { ...x, pauseReason: null, consecutiveGames: 0 } : x))
    : players.map((x) => {
        if (x.id !== id || !undo) return x;
        const back: Player = { ...x, status: "ready", pauseReason: null, skipped: undo.skipped };
        if (undo.idleSince !== undefined) back.idleSince = undo.idleSince;
        return back;
      });
  return next.map((x) => {
    if (x.id !== id || !x.restUndo) return x;
    const out = { ...x };
    delete out.restUndo;
    return out;
  });
}

/** Leave from the waiting list: gone from the rotation, remembering their place in line the way a Rest
 * does (`Player.restUndo`), so rejoining straight away (`backFromLeft`) puts them back exactly. Someone who
 * was resting or not waiting has no place to remember. */
export function leavePlayer(players: Player[], id: string, now: number): Player[] {
  return players.map((p) => {
    if (p.id !== id) return p;
    const undo = { since: now, skipped: p.skipped, ...(p.idleSince !== undefined ? { idleSince: p.idleSince } : {}) };
    return { ...p, status: "left" as const, ...(p.status === "ready" ? { restUndo: undo } : {}) };
  });
}

/** Whether rejoining would put them back exactly where they were: they left from the waiting list and no match
 * has started since. */
export function canUndoLeave(p: Pick<Player, "status" | "restUndo">, matches: Match[]): boolean {
  const undo = p.restUndo;
  return p.status === "left" && !!undo && !matches.some((m) => (matchStartedAt(m) ?? 0) >= undo.since);
}

/** Rejoin after Leave: exactly where they were when `canUndoLeave`, otherwise afresh (`joinRotation`). */
export function backFromLeft(players: Player[], matches: Match[], id: string, now: number): Player[] {
  const p = players.find((x) => x.id === id);
  const exact = !!p && canUndoLeave(p, matches);
  const next = exact
    ? players.map((x) => {
        if (x.id !== id || !x.restUndo) return x;
        const back: Player = { ...x, status: "ready", pauseReason: null, skipNextRound: false, skipped: x.restUndo.skipped };
        delete back.skipUntil;
        if (x.restUndo.idleSince !== undefined) back.idleSince = x.restUndo.idleSince;
        return back;
      })
    : joinRotation(players, matches, [id], now);
  return next.map((x) => {
    if (x.id !== id || !x.restUndo) return x;
    const out = { ...x };
    delete out.restUndo;
    return out;
  });
}

/** Tier as points, for comparing two teams: A=3, B=2, C=1, D=0. Only the
 * gaps between teams are ever used, so D extends the scale downward without
 * changing anything for players in A–C. */
const LEVEL_RANK: Record<SkillLevel, number> = { A: 3, B: 2, C: 1, D: 0 };

/** A player's tier points (`LEVEL_RANK`). A level this version doesn't know
 * (data saved by a newer app) counts as B rather than breaking the sums. */
export function tierPointsOf(level: SkillLevel | undefined): number {
  return (level ? LEVEL_RANK[level] : undefined) ?? 2;
}

/** Half the checked-in group or more is new (tier still a guess), hosts left out. Then guesses count in full for team
 * balance (`splitPoints`): with a few new players halving guards against an over-rated guest, but when most of the
 * group is new it halves nearly everyone, so every gap halves too and a 2-point mismatch looks like 1 (TC-41). */
export function mostlyNew(players: readonly Pick<Player, "status" | "isHost" | "tierUnconfirmed">[]): boolean {
  const here = players.filter((p) => !p.isHost && (p.status === "ready" || p.status === "paused"));
  return here.length > 0 && here.filter((p) => p.tierUnconfirmed).length * 2 >= here.length;
}

/** Tier points as team balance counts them. A tier that's still a guess
 * (`tierUnconfirmed`) counts halfway to D: overclaims are common and big, so a
 * newcomer's first match stays reasonable whichever way the guess is wrong.
 * Not when most of the group is new (`splitFull`, set for everyone by `recomputePlayerStats`): then the
 * listed tier counts. Rankings keep the listed tier (`tierPointsOf`). */
export function splitPoints(p: Pick<Player, "level" | "tierUnconfirmed" | "splitFull">): number {
  const points = tierPointsOf(p.level);
  return p.tierUnconfirmed && !p.splitFull ? points / 2 : points;
}

/** How many tier points apart two teams are, as team balance counts them (`splitPoints`). A host plays to
 * whoever they are with and against, within their own level: each team's total is a range, from the host
 * playing as a D to playing at their level, and the gap is the distance between the two ranges (0 when
 * they overlap). With no host in the four the ranges are single numbers, so it is just the difference. */
export function teamGap(
  team1: readonly Pick<Player, "level" | "tierUnconfirmed" | "isHost" | "splitFull">[],
  team2: readonly Pick<Player, "level" | "tierUnconfirmed" | "isHost" | "splitFull">[],
  points: (p: Pick<Player, "level" | "tierUnconfirmed" | "splitFull">) => number = splitPoints,
): number {
  const range = (team: readonly Pick<Player, "level" | "tierUnconfirmed" | "isHost" | "splitFull">[]) =>
    team.reduce(([lo, hi], p) => [lo + (p.isHost ? 0 : points(p)), hi + points(p)], [0, 0]);
  const [lo1, hi1] = range(team1);
  const [lo2, hi2] = range(team2);
  return Math.max(0, lo1 - hi2, lo2 - hi1);
}

/** Every match they finished whose result counts, in play order. */
export function countedMatchesOf(id: string, matches: Match[]): Match[] {
  return matches.filter((m) => m.status === "completed" && m.counted !== false && (m.t1.includes(id) || m.t2.includes(id)));
}

/** When a player's tier was last set: a time (`tierSetAt`, new) or a count of matches started (`tierSince`,
 * sessions saved before the time existed), or a plain count. */
export type TierMark = number | Pick<Player, "tierSince" | "tierSetAt"> | undefined;

/** The matches that started after the tier was set. By time when there is one (a match's start is in its
 * id, so deleting or merging matches never moves it); by position for an older saved count. All of them
 * when there is neither. */
function matchesAfterTier(mark: TierMark, matches: Match[]): Match[] {
  if (mark !== undefined && typeof mark === "object" && mark.tierSetAt !== undefined) {
    const at = mark.tierSetAt;
    // a match whose start can't be read (not made by this app) is counted: it can't be placed before the change
    return matches.filter((m) => (matchStartedAt(m) ?? Infinity) >= at);
  }
  const count = typeof mark === "number" ? mark : mark?.tierSince;
  return matches.slice(count ?? 0);
}

/** Their finished matches (counted or not) among those that came after their tier was last set
 * (`TierMark`), so a score added later to an earlier match never moves it. */
export function matchesSinceTier(id: string, mark: TierMark, matches: Match[]): Match[] {
  return matchesAfterTier(mark, matches).filter((m) => m.status === "completed" && (m.t1.includes(id) || m.t2.includes(id)));
}

/** A tier as the umpire reads it: "A?" while it's still a guess. */
export function tierLabel(p: Pick<Player, "level" | "tierUnconfirmed">): string {
  return p.tierUnconfirmed ? p.level + "?" : p.level;
}

/** Sets a player's tier and so confirms it, even when it's the same tier. */
export function setTier(players: Player[], id: string, level: SkillLevel, matches: Match[] = [], now: number = Date.now()): Player[] {
  return players.map((p) => {
    if (p.id !== id) return p;
    const next: Player = { ...p, level };
    delete next.tierUnconfirmed;
    delete next.watch;
    delete next.suggestHiddenAt;
    // the time, not a place in the list: deleting or merging matches can't move it. Nothing to mark before any match.
    delete next.tierSince;
    if (matches.length > 0) next.tierSetAt = now;
    else delete next.tierSetAt;
    return next;
  });
}

/** A tier change as the app applies it: sets (and so confirms) the tier and,
 * when that changes how matchmaking counts the player, drops the planned matches
 * from the first one the app picked with them, so it's picked again on the new
 * tier rather than started split on the old guess. A match the umpire set by
 * hand stays as set. */
export function changeTier(players: Player[], queue: QueueItem[], id: string, level: SkillLevel, matches: Match[] = [], now: number = Date.now()): { players: Player[]; queue: QueueItem[] } {
  const next = setTier(players, id, level, matches, now);
  const before = players.find((p) => p.id === id);
  if (!before || tierLabel(before) === tierLabel(next.find((p) => p.id === id)!)) return { players: next, queue };
  const from = queue.findIndex((item) => !item.reasons.includes(copy.reason.setByUmpire) && [...item.team1, ...item.team2].includes(id));
  return { players: next, queue: from === -1 ? queue : queue.slice(0, from) };
}

function pairKey(aId: string, bId: string): string {
  return [aId, bId].sort().join("|");
}

/** One key per matchup, whichever team is listed first: "a|b v c|d". */
function matchupKey(t1: readonly [string, string], t2: readonly [string, string]): string {
  return [pairKey(t1[0], t1[1]), pairKey(t2[0], t2[1])].sort().join(" v ");
}

/** How many times each pair has shared a match this session, as opponents or
 * partners (`meet`) and as partners only (`partner`), and how many times each
 * exact matchup (the same two teams) has been played (`matchup`). Counts
 * matches that are still being played too — they're part of tonight's history
 * already. */
export function pairCounts(matches: Match[]): { meet: Map<string, number>; partner: Map<string, number>; matchup: Map<string, number> } {
  const meet = new Map<string, number>();
  const partner = new Map<string, number>();
  const matchup = new Map<string, number>();
  const bump = (map: Map<string, number>, a: string, b: string) => map.set(pairKey(a, b), (map.get(pairKey(a, b)) || 0) + 1);
  for (const m of matches) {
    const four = [...m.t1, ...m.t2];
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) bump(meet, four[i], four[j]);
    bump(partner, m.t1[0], m.t1[1]);
    bump(partner, m.t2[0], m.t2[1]);
    const key = matchupKey(m.t1, m.t2);
    matchup.set(key, (matchup.get(key) || 0) + 1);
  }
  return { meet, partner, matchup };
}

/** Fewest ready players the small-group rules apply to (with 4, all four play every match). */
const MIN_VARIETY_PLAYERS = 5;
/** Most ready players, counting those on court, that make a small group. */
const SMALL_GROUP_MAX = 9;
/** Most ready players that make a tiny group (uneven splits allowed on one court). */
const TINY_GROUP_MAX = 6;
/** With this many on one court two sit out at a time, in pairs, so `pickFour` looks ahead. */
const LOOKAHEAD_PLAYERS = 6;
/** Most tier points apart the teams of an uneven split may be (A+B vs B+C, A+A vs B+B). */
const UNEVEN_MAX_GAP = 2;

/** Ready players, counting those on court (they stay "ready" while they play).
 * Hosts are left out: they are on standby and only fill a short court. */
function readyCount(players: Player[]): number {
  return players.filter((p) => p.status === "ready" && !p.isHost).length;
}

const isSmall = (ready: number) => ready >= MIN_VARIETY_PLAYERS && ready <= SMALL_GROUP_MAX;
const isTiny = (ready: number) => isSmall(ready) && ready <= TINY_GROUP_MAX;

/** 5 to 9 ready players, counting those on court. On one court such a group
 * meets the same few foursomes again and again, so matchmaking also steers
 * them into matchups they haven't played. */
export function smallGroup(players: Player[]): boolean {
  return isSmall(readyCount(players));
}

/** 5 or 6 ready players, counting those on court. On one court the
 * 3-in-a-row rule all but decides who sits out (6 players sit out in fixed
 * pairs), so the same three to five foursomes come round all night: variety
 * has to come from how they are split (`pickBalancedFoursome`'s `uneven`) and,
 * with 6, from who is paired off early (`pickFour`'s `lookahead`). */
export function tinyGroup(players: Player[]): boolean {
  return isTiny(readyCount(players));
}

/** `splitPoints` by id; a player no longer known counts as B, as `tierPointsOf` does. */
function pointsById(byId: Map<string, Player>, id: string): number {
  const p = byId.get(id);
  return p ? splitPoints(p) : tierPointsOf(undefined);
}

/** Players who have played an uneven match tonight (teams 2+ tier points
 * apart), counting matches on court and planned ones in `matches`. */
function unevenPlayers(players: Player[], matches: Match[]): Set<string> {
  const byId = new Map(players.map((p) => [p.id, p] as const));
  const team = (ids: readonly string[]) => ids.map((id) => byId.get(id) ?? { level: undefined as unknown as SkillLevel });
  const out = new Set<string>();
  for (const m of matches) if (teamGap(team(m.t1), team(m.t2)) >= 2) for (const id of [...m.t1, ...m.t2]) out.add(id);
  return out;
}

/** Splits a foursome into two teams by skill tier so the average skill on
 * each side of the net is close. Deliberately keyed on the organizer-set
 * tier, not a performance-derived rating — the audit backing this rework
 * calls out result-driven rating as a live matchmaking input as hard to
 * trust/explain; tier is visible, organizer-controlled, and doesn't drift
 * mid-session.
 *
 * `partnerCount` — how often each pair (by id, order-independent) has been
 * partners this session. Of the 3 ways to split 4 people into two pairs, this
 * picks whichever repeats the fewest partnerships, then the smallest skill
 * gap. Only splits within one tier point of the best balance are considered,
 * so avoiding a repeat never means putting both strongest players against
 * both weakest. The extremes-vs-middle split is listed first so it still wins
 * a full tie.
 *
 * Small groups (`smallGroup`) also pass `matchupCount` — how often each exact
 * matchup has been played (`pairCounts`): the split that repeats a matchup the
 * fewest times then comes first, then partner repeats, then the gap.
 *
 * Tiny groups on one court (`tinyGroup`) also pass `uneven`, the players who
 * have already played an uneven match tonight (`unevenPlayers`). When no
 * split within one point gives anyone a new partner, a split 2 points off the
 * best may then be taken if its teams are at most `UNEVEN_MAX_GAP` (2) points
 * apart (A+B vs B+C, A+A vs B+B; never A+A vs B+C), it is a matchup not yet
 * played, it gives someone a new partner, and none of the four has played an
 * uneven match tonight: at most one a night each, and only for a new partner
 * (with 5 players, A+A+B+B+C, the C could otherwise only ever partner an A).
 * With neither given, nothing changes. */
export function pickBalancedFoursome(
  four: Player[],
  partnerCount: Map<string, number> = new Map(),
  matchupCount: Map<string, number> = new Map(),
  uneven?: Set<string>,
): { team1: [Player, Player]; team2: [Player, Player] } {
  const [a, b, c, d] = [...four].sort((x, y) => splitPoints(y) - splitPoints(x));
  const candidates: [[Player, Player], [Player, Player]][] = [
    [[a, d], [b, c]],
    [[a, c], [b, d]],
    [[a, b], [c, d]],
  ];
  const skillGap = (t1: [Player, Player], t2: [Player, Player]) => teamGap(t1, t2);
  const repeatCount = (t1: [Player, Player], t2: [Player, Player]) =>
    (partnerCount.get(pairKey(t1[0].id, t1[1].id)) || 0) + (partnerCount.get(pairKey(t2[0].id, t2[1].id)) || 0);
  const matchupRepeats = (t1: [Player, Player], t2: [Player, Player]) => matchupCount.get(matchupKey([t1[0].id, t1[1].id], [t2[0].id, t2[1].id])) || 0;
  const scored = candidates.map(([team1, team2]) => ({ team1, team2, matchups: matchupRepeats(team1, team2), repeats: repeatCount(team1, team2), gap: skillGap(team1, team2) }));
  const bestGap = Math.min(...scored.map((x) => x.gap));
  const near = scored.filter((x) => x.gap <= bestGap + 1);
  const isNew = (team: [Player, Player]) => !partnerCount.get(pairKey(team[0].id, team[1].id));
  const newPartner = (x: (typeof scored)[number]) => isNew(x.team1) || isNew(x.team2);
  const unevenOk = (x: (typeof scored)[number]) =>
    x.gap === bestGap + 2 && x.gap <= UNEVEN_MAX_GAP && x.matchups === 0 && newPartner(x) && ![...x.team1, ...x.team2].some((p) => uneven!.has(p.id));
  const allowed = uneven && !near.some(newPartner) ? [...near, ...scored.filter(unevenOk)] : near;
  const best = allowed.sort((x, y) => x.matchups - y.matchups || x.repeats - y.repeats || x.gap - y.gap)[0];
  return { team1: best.team1, team2: best.team2 };
}

/** How many ways of splitting these four, as even as the best one (within one
 * tier point), are matchups not yet played. */
function freshSplits(four: Player[], matchupCount: Map<string, number>): number {
  const [a, b, c, d] = [...four].sort((x, y) => splitPoints(y) - splitPoints(x));
  const splits: [Player, Player][][] = [[[a, d], [b, c]], [[a, c], [b, d]], [[a, b], [c, d]]];
  const gaps = splits.map(([t1, t2]) => teamGap(t1, t2));
  const bestGap = Math.min(...gaps);
  return splits.filter(([t1, t2], i) => gaps[i] <= bestGap + 1 && !matchupCount.get(matchupKey([t1[0].id, t1[1].id], [t2[0].id, t2[1].id]))).length;
}

/** The smallest gap in tier points (`LEVEL_RANK`) any split of these four
 * into two pairs can reach: 0 when they can be split evenly (A+C vs B+B),
 * 2 for groups no split can even out (A+A+A+C, A+C+C+C). */
export function bestSplitGap(four: Player[]): number {
  const [a, b, c, d] = four;
  return Math.min(teamGap([a, b], [c, d]), teamGap([a, c], [b, d]), teamGap([a, d], [b, c]));
}

/** What a match picked by hand costs, next to the app's pick (`baseline`, the
 * teams the edit sheet opened with or last auto-filled; null when it opened
 * empty, and the rules then apply to anyone). In this order, each at most once:
 * - waited: players left out who have waited more matches than someone picked
 *   (only those the app had picked; waiting means ready, not a host, not
 *   skipping, not on court). The two longest waiters by name, a count for the rest.
 * - inARow: picked players at the back-to-back limit whom the app didn't pick.
 * - uneven: a split further apart on tiers than the app's split of the same
 *   four, or than the best split of a different four.
 * Nothing when the four aren't four different players, or match the baseline.
 * `afterOtherPlanned`: a planned match with another planned before it, which
 * starts first and breaks everyone's streak, so nobody can reach 3 in a row. */
export function handPickWarnings(
  players: Player[],
  matches: Match[],
  chosen: HandPick,
  baseline: HandPick | null,
  opts: { afterOtherPlanned?: boolean } = {},
): HandPickWarning[] {
  const four = [...chosen.t1, ...chosen.t2];
  if (four.some((id) => !id) || new Set(four).size < 4) return [];
  if (baseline && matchupKey(chosen.t1, chosen.t2) === matchupKey(baseline.t1, baseline.t2)) return [];
  const byId = new Map(players.map((p) => [p.id, p] as const));
  const base4 = baseline ? [...baseline.t1, ...baseline.t2] : null;
  const out: HandPickWarning[] = [];

  const minWait = Math.min(...four.map((id) => byId.get(id)?.skipped ?? 0));
  const waiting = players
    .filter((p) => p.status === "ready" && !p.isHost && !isSkipping(p, matches) && !four.includes(p.id) && !isPlaying(p.id, matches))
    .filter((p) => p.skipped > minWait && (!base4 || base4.includes(p.id)))
    .sort((a, b) => b.skipped - a.skipped || a.name.localeCompare(b.name));
  if (waiting.length > 0) out.push({ kind: "waited", people: waiting.slice(0, 2).map((p) => ({ name: p.name, waited: p.skipped })), more: Math.max(0, waiting.length - 2) });

  const streak = four.flatMap((id) => {
    const p = byId.get(id);
    return p && !opts.afterOtherPlanned && p.consecutiveGames >= MAX_CONSECUTIVE && !base4?.includes(id) ? [p.name] : [];
  });
  if (streak.length > 0) out.push({ kind: "inARow", names: streak });

  const points = (team: readonly string[]) => team.reduce((sum, id) => sum + pointsById(byId, id), 0);
  const pair = (t1: readonly string[], t2: readonly string[]): [number, number] => {
    const [x, y] = [points(t1), points(t2)];
    return x >= y ? [x, y] : [y, x];
  };
  const chosenPts = pair(chosen.t1, chosen.t2);
  const sameFour = !!base4 && base4.every((id) => four.includes(id));
  const gapOf = (t1: readonly string[], t2: readonly string[]) => teamGap(t1.map((id) => byId.get(id) ?? { level: undefined as unknown as SkillLevel }), t2.map((id) => byId.get(id) ?? { level: undefined as unknown as SkillLevel }));
  const chosenGap = gapOf(chosen.t1, chosen.t2);
  let even: [number, number];
  let evenGap: number;
  if (sameFour) {
    even = pair(baseline!.t1, baseline!.t2);
    evenGap = gapOf(baseline!.t1, baseline!.t2);
  } else {
    const fourPlayers = four.map((id) => byId.get(id)).filter((p): p is Player => !!p);
    if (fourPlayers.length < 4) return out;
    const best = pickBalancedFoursome(fourPlayers);
    even = pair(best.team1.map((p) => p.id), best.team2.map((p) => p.id));
    evenGap = teamGap(best.team1, best.team2);
  }
  if (chosenGap > evenGap) out.push({ kind: "uneven", chosen: chosenPts, even });
  return out;
}

export function readyPool(players: Player[], matches: Match[]): Player[] {
  return players.filter((p) => p.status === "ready" && !isSkipping(p, matches) && !isPlaying(p.id, matches));
}

/** "Skip next" is on: until a match starts without them, then until that match
 * (`skipUntil`) finishes or is closed. A skip whose match is gone (finished on
 * another device, deleted or merged away) is over, so nobody stays skipped. */
export function isSkipping(p: Pick<Player, "skipNextRound" | "skipUntil">, matches: Match[]): boolean {
  if (!p.skipNextRound) return false;
  return !p.skipUntil || matches.some((m) => m.id === p.skipUntil && m.status === "in_progress");
}

/** Ends the skips that were sitting out `matchId`. */
function endSkips(players: Player[], matchId: string): Player[] {
  return players.map((p) => {
    if (p.skipUntil !== matchId) return p;
    const next: Player = { ...p, skipNextRound: false };
    delete next.skipUntil;
    return next;
  });
}

function combinations<T>(items: T[], k: number): T[][] {
  if (k === 0) return [[]];
  const out: T[][] = [];
  items.forEach((item, i) => {
    for (const rest of combinations(items.slice(i + 1), k - 1)) out.push([item, ...rest]);
  });
  return out;
}

/** Nobody is picked for a third match in a row while others are available. */
export const MAX_CONSECUTIVE = 2;

/** A foursome as a key: its ids sorted. */
const fourKey = (ids: readonly string[]) => [...ids].sort().join("|");

/** Every foursome that has played (or is playing) tonight, by `fourKey`. */
export function playedFoursomes(matches: Match[]): Set<string> {
  return new Set(matches.map((m) => fourKey([...m.t1, ...m.t2])));
}

/** How many of the highest-priority players are weighed against each other. */
const CANDIDATE_WINDOW = 8;
/** How many of the best-scoring groups Shuffle cycles through. */
const SHUFFLE_CHOICES = 6;

/** Waiting this many matches makes a player a must-play: a quarter of the
 * ready players, rounded up. A fixed number breaks down as the group grows —
 * with 16 on two courts every waiting player has already waited 2 whenever a
 * court frees, so the rule would fill all four places with the waiting group,
 * in roster order, and the same foursomes would repeat all night. */
function mustPlayAfter(readyCount: number): number {
  return Math.ceil(readyCount / 4);
}

/** With a single court open, a waiting player's turn is a whole match away, so
 * waiting counts double against the other terms. */
export const SINGLE_COURT_WAIT_WEIGHT = 2;

/** Added to the cost of a foursome holding both an A and a C while a hard game
 * is planned or on court (same scale as `8 × familiarity`). A preference, not a
 * ban: if every choice has one, the match is still made. "A C" here and in the
 * other "an A with a C" notes means any lower tier, C or D (`isLower`). */
const AVOID_AC_PENALTY = 20;

/** The must-play players of a pool: those who have waited a quarter of the
 * ready players (rounded up), by priority, at most 4. `extraReady`: players
 * about to join the pool (planned into a match ahead, or on a court about to
 * finish) count towards the cap too. Without it the cap sees only the players
 * waiting right now and forces the longest waiters together again, so the same
 * groups come back. */
function mustPlayers(pool: Player[], extraReady: number): Player[] {
  const mustAfter = mustPlayAfter(pool.length + extraReady);
  return playerPriority(pool)
    .filter((p) => p.skipped >= mustAfter)
    .slice(0, 4);
}

/** Added to the cost of a foursome for each tier point its best split can't even out beyond 1
 * (`bestSplitGap` of 2 costs one of these, 3 costs two). Weights 2 to 16 were compared on the
 * scorecard (100 nights, 7 cases) and the simulator checks (agreed with the organizer): waits,
 * matches and games gap identical at 8, 12 and 16; uneven matches with 11 players on 2 courts
 * (5A/3B/3C) 11.7% -> 9.6 / 9.1 / 8.9%, 12 players on 2 courts 4.8% -> 4.4 / 4.3 / 4.3% (gap 3 -> 2).
 * 8 is the smallest weight that keeps that gain: up to 3 changes almost nothing, from 4 the
 * worst wait with 15 players on 2 courts is one minute longer on one night in 60 (62 vs 61, the
 * one limit moved), and from 10 two more checks break. Close to one extra match waited (10) for
 * one player, so balance decides between fours that waited about the same, while the must-play
 * rule (applied before costs) still wins. */
const BALANCE_WEIGHT = 8;

/** What `pickFour` weighs a foursome by (rule 3 there): `cost` =
 * `8 × familiarity − waitWeight × Σ priority + 6 × spread + BALANCE_WEIGHT × max(0, best split gap − 1)`
 * (the last term not while `avoidAC`), plus `AVOID_AC_PENALTY` for an A with a C when `avoidAC`. `familiarity` is how
 * often each pair of the four has shared a match tonight (`meet`), `spread` is
 * `Σ (rotationGames − minGames)` (credited games count, see `rotationGames`). Lower is better. */
export function groupCost(
  four: Player[],
  meet: Map<string, number>,
  minGames: number,
  waitWeight: number,
  avoidAC?: boolean,
): { cost: number; familiarity: number; spread: number; balance: number } {
  let familiarity = 0;
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) familiarity += meet.get(pairKey(four[i].id, four[j].id)) || 0;
  const mixesAC = avoidAC && four.some((p) => matchLevel(p) === "A") && four.some((p) => isLower(matchLevel(p)));
  const spread = four.reduce((sum, p) => sum + (rotationGames(p) - minGames), 0);
  // not while `avoidAC` is on: that rule steers away from the even A+C groups on purpose
  const balance = avoidAC ? 0 : BALANCE_WEIGHT * Math.max(0, bestSplitGap(four) - 1);
  const cost = 8 * familiarity - waitWeight * four.reduce((sum, p) => sum + priorityScore(p), 0) + 6 * spread + (mixesAC ? AVOID_AC_PENALTY : 0) + balance;
  return { cost, familiarity, spread, balance };
}

/** Added to a four's cost when exactly those four have already played tonight (`pickFour`'s `played`), so players meet different
 * people: a/b/c/d, then e/f/g/h, then a mix of both, even if someone plays twice in a row to make it. Swept at 0, 10, 16, 24, 48 and 96
 * on the scorecard: from 10 up the results are identical (8 players on one court 2 repeated fours a night to 0; the real roster 3.0 to
 * 1.5), 0 is today's. 24 sits in the middle of that flat stretch. */
export const REPEAT_FOUR_COST = 24;

/** Picks who plays next from the ready pool. Rules, in order:
 *  1. Anyone who has waited a quarter of the pool's size (rounded up) must
 *     play (at most 4, by priority). `opts.forced`, when given, replaces this
 *     group (a hard game's must-play and due players); its players need not be
 *     in `pool`, which then only supplies the rest.
 *  2. Nobody plays a third match in a row, unless too few others are ready:
 *     then every rested player plays, and a third in a row comes before a fourth.
 *  3. The rest are chosen from the next 8 by priority: every combination is
 *     costed as `8 × familiarity − Σ priority + 6 × Σ (rotation games − fewest)`,
 *     where familiarity is how often each pair of the four has already shared
 *     a match tonight, plus `AVOID_AC_PENALTY` for an A with a C when
 *     `opts.avoidAC`. Lowest cost wins. Equal costs are settled, in order, by:
 *     (a) not a group no split can even out (`bestSplitGap` of 2 or more;
 *     skipped while `opts.avoidAC` holds, when even groups like A+C vs A+C are
 *     just what it steers away from); (b) fewer partnerships repeated when
 *     the four are split (`opts.partner`, the split `pickBalancedFoursome`
 *     will make, given `opts.matchup` and `opts.uneven` too); (c) the more
 *     even split; (d) 6 players on one court only (`opts.lookahead`): more
 *     matchups not yet played, as even as the best split, in this four plus
 *     the four expected to play next (the next pick, as if this one had
 *     played), since early picks pair off who sits out together all night.
 *     `seed` (Shuffle) steps through the next-best few. So four people who
 *     just finished together get split up rather than sent straight back out
 *     as the same group. Balance counts for more than a tie-break (a four no
 *     split can even out costs `BALANCE_WEIGHT` per extra tier point), but
 *     never over rule 1: anyone who must play still plays, so the longest
 *     wait does not grow.
 *  4. No exact repeats (`opts.played`, the foursomes already played): when the
 *     pick is a foursome that has played before and rule 2 held someone back,
 *     one player on two in a row may play a third instead, once a night
 *     (`maxConsecutive` not past 2), taking the place of a rested player who
 *     has also just played. Nobody who has waited is left out for it. With 10
 *     on 2 courts rule 2 otherwise leaves one choice at every start, the same
 *     two sit out together all night and the same five matches come round.
 *     Only with 6 or fewer free (the four just off court and two waiting), and
 *     not on a single court: 5 or 6 players there have only a few foursomes,
 *     so it would fire all night (their variety comes from the split instead),
 *     and a bigger pool has other groups to choose from. */
export function pickFour(
  pool: Player[],
  meet: Map<string, number>,
  seed = 0,
  singleCourt = false,
  extraReady = 0,
  opts: { forced?: Player[]; avoidAC?: boolean; partner?: Map<string, number>; matchup?: Map<string, number>; uneven?: Set<string>; lookahead?: boolean; played?: Set<string> } = {},
): Player[] | null {
  if (pool.length < 4) return null;
  const waitWeight = singleCourt ? SINGLE_COURT_WAIT_WEIGHT : 1;
  const must = opts.forced
    ? opts.forced.filter((p, i, all) => all.findIndex((q) => q.id === p.id) === i).slice(0, 4)
    : mustPlayers(pool, extraReady);
  const sorted = playerPriority(pool);
  let rest = sorted.filter((p) => !must.some((m) => m.id === p.id));
  const rested = rest.filter((p) => p.consecutiveGames < MAX_CONSECUTIVE);
  // rule 4: who may play a third in a row, if rule 2 holds them back
  const third = !singleCourt && pool.length <= LOOKAHEAD_PLAYERS && rested.length >= 4 - must.length ? rest.filter((p) => p.consecutiveGames === MAX_CONSECUTIVE && (p.maxConsecutive || 0) <= MAX_CONSECUTIVE) : [];
  // too few rested: every rested player plays, and the places left go to a third in a row before a fourth
  const lead = rested.length >= 4 - must.length ? must : [...must, ...rested];
  if (rested.length >= 4 - must.length) rest = rested;
  else {
    rest = rest.filter((p) => !rested.includes(p));
    const onTwo = rest.filter((p) => p.consecutiveGames <= MAX_CONSECUTIVE);
    if (onTwo.length >= 4 - lead.length) rest = onTwo;
  }
  rest = rest.slice(0, CANDIDATE_WINDOW);

  const minGames = Math.min(...[...pool, ...must].map(rotationGames));
  const rank = (combos: Player[][]) => combos
    .map((combo) => {
      const four = [...lead, ...combo];
      const groupCosts = groupCost(four, meet, minGames, waitWeight, opts.avoidAC);
      const familiarity = groupCosts.familiarity;
      // the same four again costs more than a mixed one: players meet different people, even at the price of playing twice in a row
      const cost = groupCosts.cost + (opts.played?.has(fourKey(four.map((p) => p.id))) ? REPEAT_FOUR_COST : 0);
      // how the four would be split, for the tie-breaks: unsplittable, repeated partnerships, tier gap
      const split = pickBalancedFoursome(four, opts.partner, opts.matchup, opts.uneven);
      const repeats =
        (opts.partner?.get(pairKey(split.team1[0].id, split.team1[1].id)) || 0) + (opts.partner?.get(pairKey(split.team2[0].id, split.team2[1].id)) || 0);
      const unsplittable = !opts.avoidAC && bestSplitGap(four) >= 2;
      const gap = teamGap(split.team1, split.team2);
      const ahead = opts.lookahead ? freshAhead(pool, four, split, meet, singleCourt, extraReady, opts, gap) : 0;
      return { four, familiarity, cost, unsplittable, repeats, gap: opts.avoidAC ? 0 : gap, ahead };
    })
    .sort((x, y) => x.cost - y.cost || Number(x.unsplittable) - Number(y.unsplittable) || x.repeats - y.repeats || x.gap - y.gap || y.ahead - x.ahead);
  const ranked = rank(combinations(rest, 4 - lead.length));
  // never empty: `pool` has 4+ players and at most `lead.length` of them are in `lead`,
  // so `rest` always holds the 4 - lead.length still needed
  const picked = ranked[seed % Math.min(ranked.length, SHUFFLE_CHOICES)].four;
  if (!opts.played?.has(fourKey(picked.map((p) => p.id))) || third.length === 0 || must.length === 4) return picked;
  // rule 4: everyone in the pick who has waited stays in; one third-in-a-row player takes another's place
  const waited = picked.filter((p) => p.skipped > 0 && !must.includes(p));
  const swappable = picked.filter((p) => p.skipped === 0 && !must.includes(p));
  const options = third.flatMap((t) => swappable.map((out) => [...waited, ...swappable.filter((p) => p !== out), t]));
  const fresh = rank(options).filter((x) => !opts.played!.has(fourKey(x.four.map((p) => p.id))));
  return fresh.length > 0 ? fresh[0].four : picked;
}

/** `pickFour`'s tie-break (d): the fresh splits (`freshSplits`) of `four`
 * plus those of the four `pickFour` would pick next, as if `four` had just
 * played as `split` (counts, games and waits moved on by that match). */
function freshAhead(
  pool: Player[],
  four: Player[],
  split: { team1: [Player, Player]; team2: [Player, Player] },
  meet: Map<string, number>,
  singleCourt: boolean,
  extraReady: number,
  opts: { partner?: Map<string, number>; matchup?: Map<string, number>; uneven?: Set<string>; avoidAC?: boolean },
  gap: number,
): number {
  const ids = four.map((p) => p.id);
  const bumped = (map: Map<string, number> | undefined, keys: string[]) => {
    const out = new Map(map);
    for (const k of keys) out.set(k, (out.get(k) || 0) + 1);
    return out;
  };
  const pairs: string[] = [];
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) pairs.push(pairKey(ids[i], ids[j]));
  const t1: [string, string] = [split.team1[0].id, split.team1[1].id];
  const t2: [string, string] = [split.team2[0].id, split.team2[1].id];
  const matchup = bumped(opts.matchup, [matchupKey(t1, t2)]);
  const nextPool = applyMatchStart(pool, [], ids).map((p) => (ids.includes(p.id) ? { ...p, games: p.games + 1 } : p));
  const next = pickFour(nextPool, bumped(meet, pairs), 0, singleCourt, extraReady, {
    avoidAC: opts.avoidAC,
    partner: bumped(opts.partner, [pairKey(...t1), pairKey(...t2)]),
    matchup,
    uneven: opts.uneven && gap >= 2 ? new Set([...opts.uneven, ...ids]) : opts.uneven,
  });
  return freshSplits(four, opts.matchup ?? new Map()) + (next ? freshSplits(next, matchup) : 0);
}

/** How many players at the front of the line are weighed as opponents for a requested pair. */
const FILLER_WINDOW = 4;

/** The two opponents for a requested pair, from the rest of the line
 * (priority order). Players at the back-to-back limit sit out while two others
 * can play. Must-play players are always taken (the first two, if more); the
 * other places go to the pair from the next few in line whose tier points
 * (`LEVEL_RANK`) come closest to the requested pair's, earlier in line first.
 * `seed` (Shuffle) steps through that order. */
function pickFillers(pair: [Player, Player], rest: Player[], must: Player[], seed: number): [Player, Player] {
  const rested = rest.filter((p) => p.consecutiveGames < MAX_CONSECUTIVE);
  const line = rested.length >= 2 ? rested : rest;
  const forced = line.filter((p) => must.some((m) => m.id === p.id)).slice(0, 2);
  if (forced.length === 2) return [forced[0], forced[1]];
  const window = line.filter((p) => !forced.includes(p)).slice(0, FILLER_WINDOW - forced.length);
  const options: [Player, Player][] = forced.length === 1 ? window.map((p) => [forced[0], p]) : combinations(window, 2).map(([x, y]) => [x, y]);
  const points = (team: [Player, Player]) => splitPoints(team[0]) + splitPoints(team[1]);
  const gap = (team: [Player, Player]) => Math.abs(points(pair) - points(team));
  const place = (team: [Player, Player]) => line.indexOf(team[0]) + line.indexOf(team[1]);
  const ranked = [...options].sort((x, y) => gap(x) - gap(y) || place(x) - place(y));
  return ranked[seed % ranked.length];
}

export interface SuggestionOptions {
  /** Only one court can take a match, so waiting players count for more. */
  singleCourt?: boolean;
  /** Players beyond the pool that the must-play cap should also count (see `pickFour`). */
  extraReady?: number;
  /** The "Hard games" switch: every `hardEvery` rounds a hard game for four free
   * upper players, with a lower game beside it (see `hardGamePick` and `hardDue`),
   * unless it would leave lower players waiting to the must-play line. */
  hardGames?: boolean;
  /** How often a hard game is due: every round, every 2nd (the default) or every 3rd. */
  hardEvery?: HardEvery;
  /** How many courts are open when the plan is made (default 1): the rhythm counts rounds of this many matches. */
  openCourts?: number;
  /** A lower game is already planned after the planned hard game (outside `matches`). */
  lowerPlanned?: boolean;
  /** A hard game exists outside `matches` (e.g. in the plan), so no other may
   * be picked and this pick avoids an A with a C. */
  hardPlanned?: boolean;
  /** What has really happened (not the plan's pretend world): the wait and streak the reason line reads,
   * so a match planned after another doesn't say its players "waited" for a match that hasn't started. */
  reasonStats?: Map<string, { skipped: number; consecutiveGames: number }>;
  /** A hard game is planned to start after this pick: avoid an A with a C, but
   * (unlike `hardPlanned`) a hard game may still be picked. Only with `hardGames`. */
  avoidAC?: boolean;
}

/** How many games more than the room's average the four of a hard or lower game may have
 * had before the game waits a round (measured on the 2 December roster: 0.5 and above let
 * the busiest player get 3 ahead; 0.25 holds the gap at 2). */
const LEVEL_GAME_LEAD = 0.25;

/** Why a partner request can't be used in the next match yet (the request is kept, and the umpire is told):
 * - notHere: one of them isn't checked in, has left or was removed.
 * - resting: one of them is resting.
 * - playing: one of them is on a court.
 * - skipping: one of them has Skip next on.
 * - host: one of them is a host on standby (hosts play only when a court is a player short, or so the others get a rest).
 * - streak: one of them played two in a row and enough rested players are free to fill the match.
 * - dueFirst: more than two other players are due to play (they have waited longest), so they go first.
 * A request jumps the normal order otherwise, but never causes a third match in a row while rested players are
 * free, and never passes someone who must play (audit 2026-12-25). `locked` (a locked planned match goes first)
 * is for the store to add: it knows the plan. */
export type RequestWait = "notHere" | "resting" | "playing" | "skipping" | "host" | "streak" | "dueFirst" | "locked";

/** `pool`: the free players the pick is made from (ready, not skipping, hosts left out while others fill a court). */
function requestBlocker(pair: readonly [string, string], players: Player[], matches: Match[], pool: Player[], extraReady: number): RequestWait | null {
  const [a, b] = pair.map((id) => players.find((p) => p.id === id));
  if (!a || !b || a.status === "expected" || b.status === "expected" || a.status === "left" || b.status === "left") return "notHere";
  if (a.status === "paused" || b.status === "paused") return "resting";
  if (isPlaying(a.id, matches) || isPlaying(b.id, matches)) return "playing";
  if (isSkipping(a, matches) || isSkipping(b, matches)) return "skipping";
  if (!pool.some((p) => p.id === a.id) || !pool.some((p) => p.id === b.id)) return a.isHost || b.isHost ? "host" : "skipping";
  const others = pool.filter((p) => p.id !== a.id && p.id !== b.id);
  // "never causes a third match in a row while enough rested players are free": the request must not put
  // more players on a third in a row than the best match without it would (with only two rested players
  // free, someone plays a third in a row either way, so the request doesn't cause it)
  const tired = [a, b].filter((p) => p.consecutiveGames >= MAX_CONSECUTIVE).length;
  const restedOthers = others.filter((p) => p.consecutiveGames < MAX_CONSECUTIVE).length;
  const withRequest = tired + Math.max(0, 2 - restedOthers);
  const without = Math.max(0, 4 - (restedOthers + 2 - tired));
  if (withRequest > without) return "streak";
  if (mustPlayers(pool, extraReady).filter((p) => p.id !== a.id && p.id !== b.id).length > 2) return "dueFirst";
  return null;
}

/** Why a request waits, or null when it goes in the next match (see `RequestWait`). Computed from who is free now,
 * the way `buildSuggestion` picks. */
export function requestStatus(pair: readonly [string, string], players: Player[], matches: Match[]): RequestWait | null {
  let pool = readyPool(players, matches);
  const others = pool.filter((p) => !p.isHost);
  if (others.length >= 4) pool = [...others, ...hostRelief(pool)];
  return requestBlocker(pair, players, matches, pool, 0);
}

/** Hosts who step in so the others get a rest. A host is on standby, but when fewer than four of the others are
 * rested (everyone else would play a third in a row, as with 8 others on 2 courts) the places they can't fill go to
 * rested hosts, one for each, the longest waiting first; `pickFour` then plays every rested player. With four rested
 * others it is nobody, and a host on two in a row doesn't step in either. */
function hostRelief(pool: Player[]): Player[] {
  const restedOthers = pool.filter((p) => !p.isHost && p.consecutiveGames < MAX_CONSECUTIVE).length;
  const places = Math.max(0, 4 - restedOthers);
  if (places === 0) return [];
  return playerPriority(pool.filter((p) => p.isHost && p.consecutiveGames < MAX_CONSECUTIVE)).slice(0, places);
}

export function buildSuggestion(
  players: Player[],
  matches: Match[],
  requestedPairs: [string, string][],
  excludeIds: string[],
  seed: number,
  options: SuggestionOptions = {},
): Suggestion | null {
  return suggest(players, matches, requestedPairs, excludeIds, seed, options)?.suggestion ?? null;
}

/** A pick and what `regroupFours` needs to know about it: whether it is an ordinary mixed match (not from a
 * partner request, not a hard, lower or D-free game: those are made for particular players) and whether it was
 * costed avoiding an A with a C. */
interface SuggestedMatch {
  suggestion: Suggestion;
  plain: boolean;
  avoidAC: boolean;
}

function suggest(
  players: Player[],
  matches: Match[],
  requestedPairs: [string, string][],
  excludeIds: string[],
  seed: number,
  options: SuggestionOptions = {},
): SuggestedMatch | null {
  let pool = readyPool(players, matches).filter((p) => !excludeIds.includes(p.id));
  // A skip waits for a match to sit out. With none running there is nothing to wait for, so a
  // court that can't fill without the skippers takes them (nobody stays skipped forever).
  // (judged on everyone free, not on what other courts have already taken, so a court's offer doesn't change when another starts)
  if (pool.length < 4 && readyPool(players, matches).length < 4 && !matches.some((m) => m.status === "in_progress"))
    pool = [...pool, ...players.filter((p) => p.status === "ready" && isSkipping(p, matches) && !excludeIds.includes(p.id))];
  // Hosts are on standby all night: they play when four others can't fill the court, so a court never
  // sits empty for a host, and when fewer than four others are rested, so the others get a rest (`hostRelief`).
  const others = pool.filter((p) => !p.isHost);
  if (others.length >= 4) pool = [...others, ...hostRelief(pool)];
  if (pool.length < 4) return null;
  const ordered = playerPriority(pool);
  const counts = pairCounts(matches);
  const { meet, partner } = counts;
  // small groups keep meeting the same four: steer them into matchups they haven't played; tiny
  // groups on one court may also take one uneven split each a night for a new partner, and with
  // exactly 6 (two sit out each match, paired off all night by the 3-in-a-row rule) pair off who
  // sits out with variety in mind (see pickBalancedFoursome and pickFour)
  const ready = readyCount(players);
  const matchup = isSmall(ready) ? counts.matchup : undefined;
  const tiny = !!options.singleCourt && isTiny(ready);
  const uneven = tiny ? unevenPlayers(players, matches) : undefined;
  const lookahead = tiny && ready === LOOKAHEAD_PLAYERS;

  const reqPair = requestedPairs.find((pair) => requestBlocker(pair, players, matches, pool, options.extraReady ?? 0) === null);
  if (reqPair) {
    const a = ordered.find((p) => p.id === reqPair[0])!;
    const b = ordered.find((p) => p.id === reqPair[1])!;
    const rest = ordered.filter((p) => p.id !== a.id && p.id !== b.id);
    if (rest.length >= 2) {
      // Requested partners stay fixed; Shuffle steps through who fills the
      // other side — otherwise Shuffle would silently do nothing while a request is pending.
      const fillers = pickFillers([a, b], rest, mustPlayers(pool, options.extraReady ?? 0), seed);
      const tiers = (team: [Player, Player]) => team.map(tierLabel).join("+");
      return {
        suggestion: {
          team1: [a, b],
          team2: fillers,
          four: [a, b, ...fillers],
          reasons: [copy.reason.requestedPartners(a.name, b.name), copy.reason.othersByWait],
          balanceNote: copy.reason.opponentsClosest(tiers([a, b]), tiers(fillers)),
        },
        plain: false,
        avoidAC: false,
      };
    }
  }

  const extraReady = options.extraReady ?? 0;
  const played = playedFoursomes(matches);
  // Hard games only with the switch on: with it off the night runs as before,
  // even when an all-A/B match happens to be on court.
  let four: Player[] | null = null;
  let hardNote: string | null = null;
  let reliefKind: "upper" | "mid" | "lower" | null = null;
  let avoidAC = false;
  if (options.hardGames) {
    const level = new Map(players.map((p) => [p.id, matchLevel(p)] as const));
    const levelOf = (id: string) => level.get(id);
    const hardActive = !!options.hardPlanned || matches.some((m) => m.status === "in_progress" && isHardMatch(m, levelOf));
    const dCarries = dCarriesSinceRelief(players, matches);
    const openCourts = options.openCourts ?? 1;
    // how often a hard game is due: the setting, every 3rd round at most for 8 or fewer players with exactly four A/B (the same four each time)
    const every = effectiveHardEvery(players, options.hardEvery);
    // the same 2-in-a-row rule as `pickFour`, with its fallback: when fewer than four are
    // rested (everyone plays every match, as with 8 on 2 courts) a third in a row comes
    // before a fourth, and only when even that is too few can it hold nobody back
    const rested = ordered.filter((p) => p.consecutiveGames < MAX_CONSECUTIVE);
    const onTwo = ordered.filter((p) => p.consecutiveGames <= MAX_CONSECUTIVE);
    const pick = hardGamePick({
      pool: rested.length >= 4 ? rested : onTwo.length >= 4 ? onTwo : ordered,
      mustPlay: mustPlayers(pool, extraReady),
      dCarries,
      enabled: true,
      hardActive,
      rhythmDue: hardDue(matches, levelOf, openCourts, every),
      // a hard game on court or planned gets its lower game as the next pick, once
      lowerFollows: hardActive && !options.lowerPlanned && !lowerSinceHard(matches, levelOf),
      lowerSeats: openCourts > 1 ? 4 : 0,
      // the same line `mustPlayers` draws, so the guard and must-play agree on "too long"
      waitLimit: mustPlayAfter(pool.length + extraReady),
      // upper players alternate hard and mixed matches only when a hard game is due every round; every 2nd or 3rd round already leaves mixed matches between (agreed with the organizer, 2026-12-07)
      hardBlocked: every === 1 ? hardShareBlocked(matches, levelOf) : new Set<string>(),
    });
    if (pick) {
      four = pickFour(pick.candidates, meet, seed, options.singleCourt, extraReady, { forced: pick.forced, partner, matchup, uneven, lookahead, played });
      // A no-D game is for a C's sake, so it has to be one the teams can even out (TC-45): with few A/B players the D-free pool is Cs plus one or
      // two upper players, and A+C+C+C splits 4 against 2 (19% to 50% of them were uneven). Another four with the due C is taken if one splits
      // evenly; otherwise there is no no-D game this time and the pick below is a normal match.
      if (four && pick.kind === "mid" && bestSplitGap(four) >= 2) four = evenNoDFour(pick.forced, pick.candidates, pool, meet, options.singleCourt ? SINGLE_COURT_WAIT_WEIGHT : 1);
      // A level game takes its four from one half of the room, so that half must not get
      // ahead: if the four already have more games than the room's average (by more than
      // LEVEL_GAME_LEAD), the round stays mixed and the level game comes at the next chance.
      const roomGames = players.filter((p) => p.status === "ready" && !p.isHost).map(rotationGames);
      const roomMean = roomGames.reduce((a, b) => a + b, 0) / Math.max(1, roomGames.length);
      if (four && pick.kind !== "mid" && four.reduce((sum, p) => sum + rotationGames(p), 0) / 4 - roomMean >= LEVEL_GAME_LEAD) four = null;
      if (four) {
        const due = pick.due.filter((p) => four!.some((q) => q.id === p.id));
        const label = pick.kind === "mid" ? copy.reason.noDMatch : pick.kind === "lower" ? copy.reason.lowerMatch : copy.reason.hardMatch;
        reliefKind = pick.kind;
        hardNote =
          due.length > 0
            ? copy.reason.carried(label, due.map((p) => p.name).join(" & "), Math.max(...due.map((p) => dCarries.get(p.id) ?? 0)))
            : copy.reason.plain(label);
      }
    }
    avoidAC = hardActive || !!options.avoidAC;
    four ??= pickFour(pool, meet, seed, options.singleCourt, extraReady, { avoidAC, partner, matchup, uneven, lookahead, played });
  } else {
    four = pickFour(pool, meet, seed, options.singleCourt, extraReady, { partner, matchup, uneven, lookahead, played });
  }
  if (!four) return null;
  const suggestion = suggestionFor(four, { players, matches, meet, partner, matchup, uneven, reasonStats: options.reasonStats }, hardNote, reliefKind);
  return { suggestion, plain: reliefKind === null, avoidAC };
}

/** The best four for a no-D game that holds everyone in `forced` and can be split evenly (`bestSplitGap` 1 or less), by the
 * pick's own cost; null when there is none. */
function evenNoDFour(forced: Player[], candidates: Player[], pool: Player[], meet: Map<string, number>, waitWeight: number): Player[] | null {
  const rest = candidates.filter((p) => !forced.some((f) => f.id === p.id)).slice(0, CANDIDATE_WINDOW);
  const minGames = Math.min(...pool.map(rotationGames));
  let best: { four: Player[]; cost: number } | null = null;
  for (const combo of combinations(rest, 4 - forced.length)) {
    const four = [...forced, ...combo];
    if (bestSplitGap(four) >= 2) continue;
    const { cost } = groupCost(four, meet, minGames, waitWeight);
    if (!best || cost < best.cost) best = { four, cost };
  }
  return best?.four ?? null;
}

/** What `suggestionFor` reads besides the four: the world they are picked in (`players`, `matches`), the counts of
 * who has met, partnered and faced whom, who has had an uneven match (tiny groups), and the real wait and streak
 * of each player for the reason line (see `SuggestionOptions.reasonStats`). */
export interface FourContext {
  players: Player[];
  matches: Match[];
  meet: Map<string, number>;
  partner: Map<string, number>;
  matchup?: Map<string, number>;
  uneven?: Set<string>;
  reasonStats?: SuggestionOptions["reasonStats"];
}

/** The reasons of a planned match with its first one counted again for now. The plan is made ahead and kept, so the
 * "X has waited N matches" it holds is the count from when it was planned; the wait shown beside it ("Longest wait")
 * is the live one, and the two must agree. */
export function liveReasons(reasons: string[], waitLead: string | undefined, players: Player[]): string[] {
  const lead = waitLead ? players.find((p) => p.id === waitLead) : undefined;
  if (!lead || reasons.length === 0) return reasons;
  const first = lead.skipped === 0 ? copy.reason.firstInLine(lead.name) : copy.reason.hasWaited(lead.name, lead.skipped);
  return [first, ...reasons.slice(1)];
}

/** The note under a match about its two teams: their tiers as listed ("A?" while a guess) and whether they are balanced,
 * uneven, or even only if a standby host plays easier. One rule and one set of words for the court card, the planned
 * matches and the Edit match sheet. `prefix` is the hard, lower or no-D label that goes in front, if any. */
export function balanceNoteFor(team1: [Player, Player], team2: [Player, Player], prefix = ""): string {
  const levels = (team: [Player, Player]) => team.map(tierLabel).join("+");
  // by the tiers on the card (listed, not halved for a guess, form left out), so what it says is what the umpire reads
  const unevenTeams = teamGap(team1, team2, (p) => tierPointsOf(p.level)) >= 2;
  // The tiers on the card can be 2 or more apart and the match still even, because a standby host plays to the team they
  // are on: then "balanced by tier" would read as false, so it says that the host evens it out.
  const listed = (team: [Player, Player]) => team.reduce((t, p) => t + tierPointsOf(p.level), 0);
  const hostEvens = !unevenTeams && [...team1, ...team2].some((p) => p.isHost) && Math.abs(listed(team1) - listed(team2)) >= 2;
  return copy.reason[unevenTeams ? "uneven" : hostEvens ? "hostEvens" : "balanced"](prefix, levels(team1), levels(team2));
}

/** The match for these four: teams, why them, and how the teams were balanced. `hardNote` / `reliefKind`
 * are set for a hard, lower or D-free game. */
function suggestionFor(four: Player[], ctx: FourContext, hardNote: string | null, reliefKind: "upper" | "mid" | "lower" | null): Suggestion {
  const { players, matches, meet, partner, matchup, uneven, reasonStats } = ctx;
  const split = pickBalancedFoursome(four, partner, matchup, uneven);

  // What actually drove the pick, not how the teams were split.
  const lead = playerPriority(four)[0];
  const real = (p: Player) => reasonStats?.get(p.id) ?? p;
  const reasons = [
    real(lead).skipped === 0
      ? copy.reason.firstInLine(lead.name)
      : copy.reason.hasWaited(lead.name, real(lead).skipped),
  ];
  let familiarity = 0;
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) familiarity += meet.get(pairKey(four[i].id, four[j].id)) || 0;
  // "New group" only means something once everyone has been on court (hosts on standby aside)
  const everyonePlayed = players.filter((p) => p.status === "ready" && !p.isHost).every((p) => matches.some((m) => m.t1.includes(p.id) || m.t2.includes(p.id)));
  if (everyonePlayed && familiarity === 0) reasons.push(copy.reason.newGroup);
  const streak = four.find((p) => real(p).consecutiveGames >= 2);
  if (streak) reasons.push(copy.reason.backToBack(streak.name));
  const balanceNote = balanceNoteFor(split.team1, split.team2, hardNote ?? "");
  // `hard` is the all-A/B game, `lower` the all-C/D one beside it, `noD` the D-free one for a C who carried a D; each only when true
  return {
    team1: split.team1,
    team2: split.team2,
    four,
    reasons,
    waitLead: lead.id,
    balanceNote,
    ...(reliefKind === "upper" ? { hard: true } : {}),
    ...(reliefKind === "lower" ? { lower: true as const } : {}),
    ...(reliefKind === "mid" ? { noD: true } : {}),
  };
}

/** The counts a pick reads, for `world`: who has met, partnered and faced whom (`pairCounts`), the last only in small groups. */
function fourContext(players: Player[], matches: Match[], reasonStats?: SuggestionOptions["reasonStats"]): FourContext {
  const counts = pairCounts(matches);
  return { players, matches, meet: counts.meet, partner: counts.partner, matchup: isSmall(readyCount(players)) ? counts.matchup : undefined, reasonStats };
}

/** Added to a four's cost in `regroupFours` for each tier point its actual teams are apart beyond 1 (`pickBalancedFoursome`'s
 * split, form counted), on top of `BALANCE_WEIGHT` for fours no split can even out. A four whose best split is even can still be
 * split unevenly (a partnership or matchup not yet played within a point of the best, form moving someone half a tier), which
 * the picks one court at a time never see. Swept on the scorecard (100 nights): 8 players on 2 courts uneven 9.4% at 0, 8.3 at 8,
 * 6.8 at 24, 5.7 at 48, 4.9 at 100 and the same at 300; 12 on 3 courts 8.6, 7.0, 7.1, 6.7, 6.6 and the same. Who plays is not
 * touched, so waits and games are not affected; only how often the same four meet again (distinct foursomes 17.1 of 17.2 matches
 * with 8 players, worst night 14 against 16). 100 is where the gain stops. */
const REGROUP_GAP_WEIGHT = 100;

/** Most players whose partition into fours is tried in full (12 players: 5,775 ways); more are improved by swaps. */
const PARTITION_EXACT_MAX = 12;

/** Every way of splitting `items` into fours. */
function* partitionsInto(items: Player[]): Generator<Player[][]> {
  if (items.length === 0) {
    yield [];
    return;
  }
  const [first, ...rest] = items;
  for (const others of combinations(rest, 3)) {
    const left = rest.filter((p) => !others.includes(p));
    for (const tail of partitionsInto(left)) yield [[first, ...others], ...tail];
  }
}

/** The fours for courts that are free at the same moment, picked together: the players of `fours` (the picks made
 * one court at a time, each from what the court before left) split again into fours in the way that costs least
 * overall. Who plays is not touched, so who has waited longest, who must play and who has played two in a row are
 * decided as before; only who is on which court changes. The first court no longer takes the best four and leaves the
 * second whoever is left.
 *
 * A partition costs what `pickFour` weighs each four by (`groupCost`: how often its pairs have met, plus the
 * balance cost, or the A-with-C one with `avoidAC`), added up, plus `REGROUP_GAP_WEIGHT` per tier point the teams
 * `pickBalancedFoursome` would make are apart beyond 1. Ties go, in order, to fewer fours no split can even out, fewer
 * partnerships repeated and the smaller tier gap in the teams (`pickFour`'s tie-breaks), and then to the partition
 * already chosen. With more than 12 players the partition is improved by swapping players between fours.
 * Null when `fours` is already the best partition. Only for ordinary matches: not a partner request, not a hard,
 * lower or D-free game (those are made for particular players), and not a Shuffle's pick. */
export function regroupFours(fours: Player[][], ctx: FourContext, avoidAC: boolean): Player[][] | null {
  if (fours.length < 2) return null;
  const keyOf = (four: Player[]) => four.map((p) => p.id).sort().join("|");
  const memo = new Map<string, number[]>();
  // [cost, fours no split can even out, repeated partnerships, tier gap]: lower is better, compared in this order
  const score = (four: Player[]): number[] => {
    const key = keyOf(four);
    let got = memo.get(key);
    if (!got) {
      const split = pickBalancedFoursome(four, ctx.partner, ctx.matchup, ctx.uneven);
      const repeats = (ctx.partner.get(pairKey(split.team1[0].id, split.team1[1].id)) || 0) + (ctx.partner.get(pairKey(split.team2[0].id, split.team2[1].id)) || 0);
      const realizedGap = teamGap(split.team1, split.team2);
      got = [
        groupCost(four, ctx.meet, 0, 0, avoidAC).cost + (avoidAC ? 0 : REGROUP_GAP_WEIGHT * Math.max(0, realizedGap - 1)),
        !avoidAC && bestSplitGap(four) >= 2 ? 1 : 0,
        repeats,
        avoidAC ? 0 : realizedGap,
      ];
      memo.set(key, got);
    }
    return got;
  };
  const total = (partition: Player[][]) => partition.reduce((sum, four) => sum.map((x, i) => x + score(four)[i]), [0, 0, 0, 0]);
  /** Tier points the teams of these fours are apart beyond 1, added up (what `REGROUP_GAP_WEIGHT` prices). */
  const excess = (partition: Player[][]) => partition.reduce((sum, four) => sum + (avoidAC ? 0 : Math.max(0, score(four)[3] - 1)), 0);
  const better = (x: number[], y: number[]) => {
    for (let i = 0; i < x.length; i++) {
      if (Math.abs(x[i] - y[i]) > 1e-9) return x[i] < y[i];
    }
    return false;
  };
  let best = fours;
  let bestScore = total(fours);
  const players = fours.flat();
  if (players.length <= PARTITION_EXACT_MAX) {
    for (const partition of partitionsInto(players)) {
      const t = total(partition);
      if (better(t, bestScore)) {
        best = partition;
        bestScore = t;
      }
    }
  } else {
    // swap two players between two fours while that costs less
    let improved = true;
    while (improved) {
      improved = false;
      for (let a = 0; a < best.length; a++)
        for (let b = a + 1; b < best.length; b++)
          for (let x = 0; x < 4; x++)
            for (let y = 0; y < 4; y++) {
              const next = best.map((four) => [...four]);
              [next[a][x], next[b][y]] = [best[b][y], best[a][x]];
              const t = total(next);
              if (better(t, bestScore)) {
                best = next;
                bestScore = t;
                improved = true;
              }
            }
    }
  }
  if (best === fours) return null;
  // only worth changing the courts' fours when it takes at least a tier point out of the teams' gaps: a partition that
  // is merely different would change who plays with whom all night, and with it the rare nights the rotation rules leave to chance
  if (excess(fours) - excess(best) < 0.5) return null;
  // the courts keep the order of the line: the four holding the player first in line comes first
  const line = playerPriority(best.flat()).map((p) => p.id);
  const first = (four: Player[]) => Math.min(...four.map((p) => line.indexOf(p.id)));
  return [...best].sort((x, y) => first(x) - first(y));
}

/** Everyone on the roster by games played, fewest first. A player two or more
 * games behind the busiest gets a line of their own with where they are
 * (waiting, resting, left…) and a warning; the rest are grouped by count.
 * Players not checked in (and with no games) come last. Counts every game
 * played, including matches that ended early. */
/** The most matches anyone who has been here has played: the bar "behind" is measured from.
 * Players not yet checked in (and with no matches) aren't counted. */
export function mostMatchesPlayed(players: Pick<Player, "status" | "games">[]): number {
  return Math.max(0, ...players.filter((p) => p.status !== "expected" || p.games > 0).map((p) => p.games));
}

/** Two or more matches fewer than the busiest player. Someone who has left can't
 * catch up, and a host only plays when a court is short, so neither is ever
 * flagged. Used for the Session tab's "behind" count and for the "Behind" tag
 * on Rankings, so the two always agree. */
export function isBehind(p: Pick<Player, "status" | "games" | "isHost" | "creditGames">, most: number): boolean {
  return most - rotationGames(p) >= 2 && p.status !== "left" && !p.isHost;
}

/** The Session tab's Fewest matches list. Once the night is over (`nightOver`) it keeps the average and the list but says
 * nobody is behind and marks no one: the night can't be caught up (TC-43; Rankings already did this). */
export function buildGamesPlayed(players: Player[], playingIds: Set<string>, nightOver = false): GamesPlayedVM {
  const where = (p: Player) =>
    playingIds.has(p.id)
      ? copy.status.where.onCourt
      : p.status === "ready"
        ? copy.status.where.queue
        : p.status === "paused"
          ? copy.status.where.resting
          : p.status === "left"
            ? copy.status.where.left
            : copy.status.where.absent;
  const here = players.filter((p) => p.status !== "expected" || p.games > 0);
  const absent = players.filter((p) => p.status === "expected" && p.games === 0);
  const most = mostMatchesPlayed(players);
  const byCount = new Map<number, Player[]>();
  for (const p of [...here].sort((a, b) => a.games - b.games || a.name.localeCompare(b.name))) {
    byCount.set(p.games, [...(byCount.get(p.games) ?? []), p]);
  }
  const behind = (p: Player) => !nightOver && isBehind(p, most);
  const rows: GamesPlayedRow[] = [];
  for (const [games, members] of byCount) {
    if (members.length === 1 || members.some(behind)) {
      for (const p of members) rows.push({ games: String(games), text: p.name, status: where(p), warn: behind(p) });
    } else {
      rows.push({
        games: String(games),
        text: members.map((p) => (p.status === "left" || p.status === "paused" ? `${p.name} (${where(p)})` : p.name)).join(" · "),
        status: null,
        warn: false,
      });
    }
  }
  if (absent.length > 0) rows.push({ games: "–", text: absent.map((p) => p.name).join(" · "), status: absent.length === 1 ? copy.status.where.absent : null, warn: false });
  return {
    rows,
    average: here.length > 0 ? Math.round((here.reduce((sum, p) => sum + p.games, 0) / here.length) * 10) / 10 : 0,
    behind: here.filter(behind).length,
  };
}

/** A hint for when there are too few players for the courts open: below
 * 4 per court plus 2, people end up playing 3–5 games in a row. Null when
 * there is nothing to suggest. */
export function fewPlayersHint(readyCount: number, openCourts: number): string | null {
  if (openCourts < 2 || readyCount < 4 || readyCount >= 4 * openCourts + 2) return null;
  const courts = Math.max(1, Math.floor((readyCount - 2) / 4));
  return copy.reason.fewPlayers(readyCount, courts);
}

/** How many players are waiting once every idle open court has taken its four,
 * i.e. as it will look with all courts busy (counting the four who have just
 * finished would trip the lock for a moment on 12 players / 2 courts). Open
 * courts are those from `openCourts`, as in `planQueue`. With `hasLocked`, one
 * extra: while matches are locked, resting one player must not drop the lock
 * when exactly 8 wait. */
export function lockableWaiting(players: Player[], matches: Match[], courts: Court[], now: Date, hasLocked: boolean): number {
  const open = openCourts(courts, matches, now);
  const idle = open.filter((c) => !matches.some((m) => m.status === "in_progress" && m.courtId === c.id)).length;
  // hosts on standby aren't waiting to be mixed in
  const waiting = readyPool(players, matches).filter((p) => !p.isHost).length;
  return Math.max(0, waiting - 4 * idle) + (hasLocked ? 1 : 0);
}

/** How many of the planned matches are locked: none when Plan ahead is off (the
 * plan is then only a preview that recomputes live); with it on, the whole plan
 * once at least 8 players wait, otherwise none. With fewer waiting there is
 * nobody left over to mix, and locking would pin the same groups again — which
 * the old queue-depth threshold avoided. `waiting` comes from `lockableWaiting`. */
export function lockedCount(depth: number, planAhead: boolean, waiting: number): number {
  return !planAhead ? 0 : waiting >= 8 ? depth : 0;
}

const itemIds = (item: Pick<QueueItem, "team1" | "team2">): string[] => [...item.team1, ...item.team2];

/** A locked match as a suggestion, or null if any of its players isn't ready now. */
function suggestionFromItem(item: QueueItem, players: Player[], matches: Match[], claimed: string[], queueIndex?: number): Suggestion | null {
  const ready = new Map(readyPool(players, matches).map((p) => [p.id, p]));
  const ids = itemIds(item);
  if (ids.some((id) => !ready.has(id) || claimed.includes(id))) return null;
  const t = (id: string) => ready.get(id)!;
  return {
    team1: [t(item.team1[0]), t(item.team1[1])],
    team2: [t(item.team2[0]), t(item.team2[1])],
    four: ids.map(t),
    reasons: item.reasons,
    ...(item.waitLead ? { waitLead: item.waitLead } : {}),
    balanceNote: item.balanceNote,
    ...(queueIndex !== undefined ? { queueIndex } : {}),
    ...(item.hard ? { hard: true } : {}),
    ...(item.lower ? { lower: true as const } : {}),
    ...(item.noD ? { noD: true } : {}),
  };
}

/** Takes a match that has started out of the queue. */
export function dropStarted(queue: QueueItem[], four: readonly string[]): QueueItem[] {
  const key = [...four].sort().join("|");
  return queue.filter((item) => itemIds(item).sort().join("|") !== key);
}

/** Plans the matches after the ones already on court: one per open court.
 *
 * Item `j` (0 = "Up next", 1 = "Then") is picked as the world will look when it
 * starts. The first items, one per court free now, start now, at the same moment
 * (nobody's games in a row resets between them, see `applyMatchStart`). Each one
 * after waits for the next court to finish: the longest-playing courts first
 * (they started first, so they usually finish first — their four go back into
 * the pool, which is what lets groups mix), then the planned matches in order.
 * The must-play cap also counts the players about to join the pool (`extraReady`).
 *
 * The plan looks one match further ahead for each court free now, and returns
 * only the first one per open court. That way the plan made before Court 1
 * starts and the plan made just after it see the same matches ahead (the hard
 * game's re-pick below depends on them), so starting Court 1 never changes the
 * match offered on Court 2.
 *
 * `existing` items are kept while they're still valid for that moment — every
 * player ready — which is what makes them locked: a match shown ahead starts as
 * shown. The first one that isn't (someone rested or was edited) is re-picked
 * together with everything after it, since later items depend on earlier ones.
 * `seedAt` re-picks one position with another seed (Shuffle). Late check-ins
 * only ever extend the end.
 *
 * `hardGames` lets a slot become a hard game (see `buildSuggestion`); planned
 * matches count as on court for the slots after them, so only one is planned
 * at a time, and those slots avoid an A with a C. The freshly picked slots
 * BEFORE a freshly picked hard game are then picked once more avoiding an A
 * with a C too (upper tiers on one court, lower on the other); that second
 * plan is used only if the hard game is still there, otherwise the first.
 * Kept (locked) slots are never re-picked for this. With it off, or once a
 * tier change means it is no longer all A/B, a kept hard game is re-picked. */
export function planQueue(args: {
  players: Player[];
  matches: Match[];
  courts: Court[];
  requestedPairs: [string, string][];
  existing: QueueItem[];
  now: Date;
  enabled: boolean;
  seedAt?: { index: number; seed: number };
  /** Seeds for re-picked positions (preview shuffles), keyed by position. */
  seeds?: Record<number, number>;
  /** The "Hard games" switch. */
  hardGames?: boolean;
  /** How often a hard game is due (default every 2nd round). */
  hardEvery?: HardEvery;
}): QueueItem[] {
  const { players, matches, courts, existing, now, enabled, seedAt } = args;
  const hardGames = args.hardGames ?? false;
  if (!enabled) return [];
  // a court about to close can't be given a match to plan around
  const open = openCourts(courts, matches, now);
  if (open.length === 0) return [];
  const running = matches.filter((m) => m.status === "in_progress"); // in the order they started
  // courts free now: that many items start now, and the plan looks that many further ahead
  const freeNow = open.filter((c) => !running.some((m) => m.courtId === c.id)).length;
  const depth = open.length + freeNow; // stops early at the first slot that can't find four
  // how many courts have finished by the time item j starts (with no court free, "Up next" still
  // comes from who is waiting now: the first court to free is theirs)
  const finishedBy = (j: number) => Math.max(0, j - Math.max(freeNow, 1) + 1);
  const options: SuggestionOptions = { singleCourt: open.length === 1, openCourts: open.length, hardEvery: args.hardEvery };
  const level = new Map(players.map((p) => [p.id, matchLevel(p)] as const));
  // a kept hard game goes when the switch is off, or when a tier change means it is no longer all A/B
  const staleHard = (item: QueueItem) =>
    (!!item.hard && (!hardGames || !isHardMatch({ t1: item.team1, t2: item.team2 }, (id) => level.get(id)))) ||
    // same for a D-free game: it goes when the switch is off or a tier change put a D in it
    (!!item.noD && (!hardGames || !isDFreeMatch({ t1: item.team1, t2: item.team2 }, (id) => level.get(id)))) ||
    // and a lower game: it goes when the switch is off or a tier change put a non-lower player in it
    (!!item.lower && (!hardGames || !isLowerMatch({ t1: item.team1, t2: item.team2 }, (id) => level.get(id))));

  // what has really happened, for the reason lines (the plan's slots pretend earlier ones have started)
  const reasonStats = new Map(players.map((p) => [p.id, { skipped: p.skipped, consecutiveGames: p.consecutiveGames }] as const));
  // One planning pass; fresh picks before slot `avoidACBefore` avoid an A with a C.
  const pass = (avoidACBefore: number) => {
    let P = players;
    let M = matches;
    let pairs = args.requestedPairs;
    const out: QueueItem[] = [];
    // ordinary picks made in this pass (not kept, not a hard game or a request), and whether each avoided an A with a C
    const plainPicks = new Map<QueueItem, boolean>();
    let firstFresh = depth; // slots from here on were picked, not kept
    let keeping = true;

    // the courts that will finish, in order: the ones playing now, then the planned matches
    const finishers: Match[] = [...running];
    let finished = 0;
    const finishNext = () => {
      const done = finishers[finished++];
      if (!done) return;
      const finishing = [...done.t1, ...done.t2];
      M = M.map((m) => (m.id === done.id ? { ...m, status: "completed" as const } : m));
      P = endSkips(P, done.id).map((p) => (finishing.includes(p.id) ? { ...p, games: p.games + 1 } : p));
    };

    // Slots that start at the same moment (no court finishes between them) and were picked here as ordinary matches
    // are picked together: when the run ends, its players are split into fours again as one partition
    // (`regroupFours`), in the world the run began in
    let run: number[] = [];
    let runAvoidsAC = false;
    let runWorld = { P, M };
    const endRun = () => {
      const slots = run;
      run = [];
      if (slots.length < 2) return;
      const byId = new Map(runWorld.P.map((p) => [p.id, p] as const));
      const ctx = fourContext(runWorld.P, runWorld.M, reasonStats);
      const fours = slots.map((i) => itemIds(out[i]).map((id) => byId.get(id)!));
      const regrouped = regroupFours(fours, ctx, runAvoidsAC);
      if (!regrouped) return;
      slots.forEach((i, n) => {
        const sug = suggestionFor(regrouped[n], ctx, null, null);
        const made: QueueItem = {
          team1: [sug.team1[0].id, sug.team1[1].id],
          team2: [sug.team2[0].id, sug.team2[1].id],
          seed: 0,
          reasons: sug.reasons,
          ...(sug.waitLead ? { waitLead: sug.waitLead } : {}),
          balanceNote: sug.balanceNote,
        };
        out[i] = made;
        plainPicks.set(made, runAvoidsAC);
        // slots before this one are already in the world and among the courts that will finish
        const id = "queue" + i;
        M = M.map((m) => (m.id === id ? { ...m, t1: made.team1, t2: made.team2 } : m));
        const f = finishers.findIndex((m) => m.id === id);
        if (f >= 0) finishers[f] = M.find((m) => m.id === id)!;
      });
    };

    for (let j = 0; j < depth; j++) {
      const choose = (): QueueItem | null => {
        const kept = existing[j];
        if (keeping && kept && !(seedAt && seedAt.index === j) && !staleHard(kept)) {
          const ready = new Set(readyPool(P, M).map((p) => p.id));
          const ids = itemIds(kept);
          if (new Set(ids).size === 4 && ids.every((id) => ready.has(id))) return kept;
        }
        if (keeping) firstFresh = j;
        keeping = false;
        const extraReady = 4 * Math.max(j, running.length ? 1 : 0);
        const seed = seedAt && seedAt.index === j ? seedAt.seed : (args.seeds?.[j] ?? 0);
        const pick = suggest(P, M, pairs, [], seed, { ...options, extraReady, hardGames, avoidAC: j < avoidACBefore, reasonStats });
        if (!pick) return null;
        const sug = pick.suggestion;
        const made: QueueItem = {
          team1: [sug.team1[0].id, sug.team1[1].id],
          team2: [sug.team2[0].id, sug.team2[1].id],
          seed,
          reasons: sug.reasons,
          ...(sug.waitLead ? { waitLead: sug.waitLead } : {}),
          balanceNote: sug.balanceNote,
          // only set when true, never `hard: undefined` (Firebase rejects undefined values)
          ...(sug.hard ? { hard: true } : {}),
          ...(sug.lower ? { lower: true as const } : {}),
          ...(sug.noD ? { noD: true } : {}),
        };
        // a Shuffle's pick stays as it is
        if (pick.plain && seed === 0) plainPicks.set(made, pick.avoidAC);
        return made;
      };
      const wasKeeping: boolean = keeping;
      const wasFirstFresh: number = firstFresh;
      let item = choose();
      if (!item) break;
      // wait to mix (see `courtSuggestions`): a fresh pick of the four who just played together,
      // with a court still playing, waits for that court and is picked again with its four free
      // a real running match is waited for only if it is due within the wait limit; a planned one has no
      // start to judge, and waiting for it is how the plan mixes the slots that follow
      const toWaitFor = finishers[finished];
      if (
        item !== existing[j] &&
        finished < finishers.length &&
        readyPool(P, M).length === 4 &&
        justPlayedTogether(itemIds(item), M) &&
        (toWaitFor.courtId === "" || worthWaitingFor(toWaitFor, P.filter((p) => itemIds(item!).includes(p.id)), matches, now))
      ) {
        // slots picked so far start before this court finishes: they are a run of their own
        endRun();
        finishNext();
        keeping = wasKeeping;
        firstFresh = wasFirstFresh;
        item = choose() ?? item;
      }
      out.push(item);
      // the run of ordinary matches this slot belongs to: it goes on only while they avoid an A with a C alike
      const plain = plainPicks.get(item);
      if (plain === undefined || (run.length > 0 && plain !== runAvoidsAC)) endRun();
      if (plain !== undefined) {
        if (run.length === 0) {
          runWorld = { P, M };
          runAvoidsAC = plain;
        }
        run.push(j);
      }
      // the next slot starts at the same moment only if a court is still free once this one has taken its match:
      // the courts free now, plus those that have finished since, less the slots already started
      if (freeNow + finished - j < 2) {
        endRun();
        item = out[j];
      }

      // the courts that finish before item j+1 do so first, so whoever comes off them is free (and counts
      // this match as a sit-out) when it starts. With no court finishing in between, item j+1 starts at the
      // same moment as this one: nobody free has sat a match out in time, so their games in a row carry on
      // (see `applyMatchStart`)
      const finishedBefore = finished;
      while (finished < finishedBy(j + 1) && finished < finishers.length) finishNext();
      const sameMoment = finished === finishedBefore;
      const ids = itemIds(item);
      const planned: Match = { id: "queue" + j, round: 0, num: M.length + 1, courtId: "", status: "in_progress", t1: item.team1, t2: item.team2, s1: 0, s2: 0, elapsedAtTick0: 0 };
      P = applyMatchStart(P, M, ids, sameMoment, planned.id);
      M = [...M, planned];
      finishers.push(planned);
      pairs = pairs.filter(([a, b]) => !((item!.team1.includes(a) && item!.team1.includes(b)) || (item!.team2.includes(a) && item!.team2.includes(b))));
    }
    endRun();
    return { out, firstFresh };
  };

  const first = pass(0);
  const shown = (out: QueueItem[]) => out.slice(0, open.length); // one per open court
  if (!hardGames) return shown(first.out);
  // a freshly picked hard game with freshly picked slots before it: pick those again avoiding an A with a C
  // (only among the matches shown: a hard game seen further ahead doesn't change what is planned now)
  const h = shown(first.out).findIndex((item, j) => j >= first.firstFresh && item.hard);
  if (h <= first.firstFresh) return shown(first.out);
  const second = pass(h).out;
  return shown(second[h]?.hard ? second : first.out);
}

/** The longest a free court waits for the other to finish so the groups can mix, and how soon that
 * court must be due to finish for a wait to be offered at all. 10 and 10 (the organizer's choice
 * after seeing the numbers): 5 / 5 left 8 players on 2 courts with ~11 different foursomes a night
 * (worst night 2) because two courts that started together finish up to 9 minutes apart; 10 / 10 gives
 * ~17, and costs 12 players on 3 courts only half a match (24.9 vs 25.4 a night; with no limits 20.8). */
export const MIX_WAIT_MINUTES = 10;
const MIX_DUE_MINUTES = 10;
const DEFAULT_MATCH_MINUTES = 15;
const MIN_MATCH_MINUTES = 5;
const MAX_MATCH_MINUTES = 40;
/** Gaps this many count before the median is trusted. */
const MIN_MATCH_SAMPLES = 3;

/** How long a match lasts tonight, in minutes: the median time between two starts on the same
 * court (results are often entered late, so the gap stands in for the match), leaving out gaps
 * under 5 minutes or over 40. 15 until 3 gaps count. Read from match ids (the time they started),
 * so it needs nothing saved and survives matches being merged or deleted. */
export function typicalMatchMinutes(matches: Match[]): number {
  const gaps: number[] = [];
  const byCourt = new Map<string, number[]>();
  for (const m of matches) {
    const started = matchStartedAt(m);
    if (started !== null) byCourt.set(m.courtId, [...(byCourt.get(m.courtId) ?? []), started]);
  }
  for (const starts of byCourt.values()) {
    starts.sort((a, b) => a - b);
    for (let i = 1; i < starts.length; i++) {
      const minutes = (starts[i] - starts[i - 1]) / 60000;
      if (minutes >= MIN_MATCH_MINUTES && minutes <= MAX_MATCH_MINUTES) gaps.push(minutes);
    }
  }
  if (gaps.length < MIN_MATCH_SAMPLES) return DEFAULT_MATCH_MINUTES;
  gaps.sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  return gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;
}

/** Whether a free court should wait for `running` to finish so `four` (who just played together) can
 * mix: it should finish within `MIX_WAIT_MINUTES` (a match past its usual length counts as about to
 * finish), and the four have not already waited that long. A match whose start isn't known can't be
 * judged. */
function worthWaitingFor(running: Match, four: Player[], matches: Match[], now: Date): boolean {
  const started = matchStartedAt(running);
  if (started === null) return false;
  const untilDone = typicalMatchMinutes(matches) - (now.getTime() - started) / 60000;
  if (untilDone > MIX_DUE_MINUTES) return false;
  const freeSince = Math.max(...four.map((p) => p.idleSince ?? now.getTime()));
  return (now.getTime() - freeSince) / 60000 < MIX_WAIT_MINUTES;
}

/** All four just came off court together: each one's latest match is the same
 * finished match. */
function justPlayedTogether(four: readonly string[], matches: Match[]): boolean {
  const last = (id: string) => {
    for (let i = matches.length - 1; i >= 0; i--) if (matches[i].t1.includes(id) || matches[i].t2.includes(id)) return matches[i];
    return null;
  };
  const m = last(four[0]);
  return !!m && m.status === "completed" && four.every((id) => last(id) === m);
}

/** Suggestions for every court that can take a match right now, keyed by
 * court id — computed once so the court card, "Start Match", the manual-assign
 * modal and auto-fill all show and start the same four. Free courts take the
 * locked queue in order (`queueIndex` says which), then fresh picks that
 * exclude whoever earlier courts already claimed. A court that is paused,
 * busy or closing soon has no entry; `null` means it's open but too few
 * players are waiting. With `hardGames`, a fresh pick may be a hard game unless
 * one is already planned in `queue` or picked for an earlier court this pass.
 *
 * Wait to mix: when a court's four are the four who just came off court
 * together, nobody else is free and another court is still playing, the suggestion says to wait
 * for it (`waitFor`, the court playing longest). Otherwise a roster with no
 * one else free (8 on 2 courts) splits into two groups that never meet. The
 * umpire can still start it anyway.
 *
 * `held`: what free courts were offering when another court started a match at
 * the same moment (see `holdOthers`). A court keeps its held four while all four
 * are still free, so starting Court 1 never changes Court 2's match; it takes
 * that court's place in the plan. */
export function courtSuggestions(
  courts: Court[],
  players: Player[],
  matches: Match[],
  requestedPairs: [string, string][],
  seeds: Record<string, number>,
  now: Date,
  queue: QueueItem[] = [],
  hardGames = false,
  hardEvery: HardEvery = 2,
  held: Record<string, QueueItem> = {},
): Record<string, Suggestion | null> {
  const claimed: string[] = [];
  const out: Record<string, Suggestion | null> = {};
  const openNow = openCourts(courts, matches, now).length;
  const options: SuggestionOptions = {
    singleCourt: openNow === 1,
    hardGames,
    hardEvery,
    openCourts: openNow,
  };
  // by the current tiers, not the stored flag: a tier changed mid-session may have made it (not) hard
  const level = new Map(players.map((p) => [p.id, matchLevel(p)] as const));
  let hardPlanned = queue.some((q) => isHardMatch({ t1: q.team1, t2: q.team2 }, (id) => level.get(id)));
  let lowerPlanned = queue.some((q) => isLowerMatch({ t1: q.team1, t2: q.team2 }, (id) => level.get(id)));
  let next = 0; // how far into the queue the free courts have got
  const made = new Map<string, SuggestedMatch>(); // picked here, not taken from the queue or held
  for (const court of courts) {
    if (court.paused || isCourtClosingSoon(court, matches, now)) continue;
    if (matches.some((m) => m.status === "in_progress" && m.courtId === court.id)) continue;
    let suggestion: Suggestion | null = held[court.id] ? suggestionFromItem(held[court.id], players, matches, claimed, next < queue.length ? next : undefined) : null;
    if (suggestion) {
      if (next < queue.length) next++;
    } else if (next < queue.length) {
      suggestion = suggestionFromItem(queue[next], players, matches, claimed, next);
      next++;
    }
    if (!suggestion) {
      const pick = suggest(players, matches, requestedPairs, claimed, seeds[court.id] || 0, { ...options, hardPlanned, lowerPlanned });
      suggestion = pick?.suggestion ?? null;
      if (pick && pick.plain && !seeds[court.id]) made.set(court.id, pick);
    }
    out[court.id] = suggestion;
    if (suggestion) claimed.push(...suggestion.four.map((p) => p.id));
    if (suggestion?.hard) hardPlanned = true;
    if (suggestion?.lower) lowerPlanned = true;
  }
  // courts free at the same moment share one partition of the players they were given (a Shuffle's pick stays as it is)
  for (const avoidAC of [false, true]) {
    const ids = [...made.keys()].filter((id) => made.get(id)!.avoidAC === avoidAC);
    const fours = ids.map((id) => out[id]!.four);
    const regrouped = regroupFours(fours, fourContext(players, matches), avoidAC);
    if (regrouped) {
      const ctx = fourContext(players, matches);
      ids.forEach((id, i) => (out[id] = suggestionFor(regrouped[i], ctx, null, null)));
    }
  }
  // wait to mix: see above
  const running = matches.find((m) => m.status === "in_progress"); // playing longest: it started first
  const taken: string[] = [];
  for (const court of courts) {
    const suggestion = out[court.id];
    if (!suggestion) continue;
    if (running && justPlayedTogether(suggestion.four.map((p) => p.id), matches)) {
      // only when nobody else is free: with anyone waiting, the four already mix with them
      const four = suggestion.four.map((p) => p.id);
      if (readyPool(players, matches).every((p) => taken.includes(p.id) || four.includes(p.id)) && worthWaitingFor(running, suggestion.four, matches, now))
        out[court.id] = { ...suggestion, waitFor: running.courtId };
    }
    taken.push(...suggestion.four.map((p) => p.id));
  }
  return out;
}

/** The matches other free courts are offering when a match starts on `courtId`
 * at the same moment, kept so they don't change (`courtSuggestions`' `held`).
 * A court waiting to mix isn't offering one. */
export function holdOthers(suggestions: Record<string, Suggestion | null>, courtId: string): Record<string, QueueItem> {
  const out: Record<string, QueueItem> = {};
  for (const [id, s] of Object.entries(suggestions)) {
    if (id === courtId || !s || s.waitFor) continue;
    out[id] = {
      team1: [s.team1[0].id, s.team1[1].id],
      team2: [s.team2[0].id, s.team2[1].id],
      seed: 0,
      reasons: s.reasons,
      ...(s.waitLead ? { waitLead: s.waitLead } : {}),
      balanceNote: s.balanceNote,
      ...(s.hard ? { hard: true } : {}),
      ...(s.lower ? { lower: true as const } : {}),
      ...(s.noD ? { noD: true } : {}),
    };
  }
  return out;
}

/** How the matches that recorded it were made: how many the app picked as shown, after a Shuffle, or the umpire
 * changed, and the share that was changed. Null when none recorded it (sessions saved before). */
export function pickSummary(matches: Match[]): { total: number; app: number; shuffled: number; edited: number; changedShare: number } | null {
  const known = matches.filter((m) => m.madeBy);
  if (known.length === 0) return null;
  const count = (by: NonNullable<Match["madeBy"]>) => known.filter((m) => m.madeBy === by).length;
  const app = count("app");
  const shuffled = count("shuffled");
  const edited = count("edited");
  return { total: known.length, app, shuffled, edited, changedShare: (shuffled + edited) / known.length };
}

/** The number the next match gets: one more than the highest so far, never the count (a deleted match
 * would then leave two with the same number). */
export function nextMatchNumber(matches: Match[]): number {
  return matches.reduce((most, m) => Math.max(most, m.num), 0) + 1;
}

const onOneTeam = (pair: readonly [string, string], t1: readonly string[], t2: readonly string[]) => [t1, t2].some((t) => t.includes(pair[0]) && t.includes(pair[1]));
const samePair = (x: readonly [string, string], y: readonly [string, string]) => (x[0] === y[0] && x[1] === y[1]) || (x[0] === y[1] && x[1] === y[0]);

/** The partner requests a match that starts uses up (both on the same team, either order, copies too)
 * and the ones that stay. */
export function takeRequests(pairs: [string, string][], t1: readonly string[], t2: readonly string[]): { kept: [string, string][]; used: [string, string][] } {
  return { kept: pairs.filter((p) => !onOneTeam(p, t1, t2)), used: pairs.filter((p) => onOneTeam(p, t1, t2)) };
}

/** Puts back the requests a cancelled match had used, once each, skipping any already listed (in either order). */
export function restoreRequests(pairs: [string, string][], used: [string, string][] | undefined): [string, string][] {
  const out = [...pairs];
  for (const pair of used ?? []) if (!out.some((p) => samePair(p, pair))) out.push(pair);
  return out;
}

/** Whether a match starting on `courtId` starts at the same moment as another
 * open court's: another free court is offering a match (and isn't waiting to mix). */
export function startsAtSameMoment(suggestions: Record<string, Suggestion | null>, courtId: string): boolean {
  return Object.entries(suggestions).some(([id, s]) => id !== courtId && !!s && !s.waitFor);
}

/** The players another free court is offering a match when one starts on `courtId`: the
 * ones `applyMatchStart` keeps games in a row for (its `keep`). The store and the simulator
 * share this. */
export function offeredElsewhere(suggestions: Record<string, Suggestion | null>, courtId: string): string[] {
  return Object.entries(suggestions).flatMap(([id, s]) => (id !== courtId && s && !s.waitFor ? s.four.map((p) => p.id) : []));
}

/** The rotation counters after `four` start a match: they reset their wait
 * and add a game in a row; every other ready player who isn't on a court
 * waits one more. `matches` is the list BEFORE the new match is added.
 * `keep`: `true` when another open court starts at the same moment (the store,
 * the plan and the simulator all use it, see `startsAtSameMoment`): nobody free
 * has sat a match out in time, so they still count it as a sit-out (they stay
 * first in line) but their games in a row carry on; resetting them would make
 * the next round treat them as rested and change the four the other court shows.
 * Measured without any hold: Court 2's four changed 42-43 times per 100 nights
 * keeping only the four it offered, 1-3 times keeping everyone's. The store also
 * holds what Court 2 shows (`holdOthers`) for the last few. A list of ids keeps
 * just those players.
 * `matchId`: the new match's id. Someone skipping (see `isSkipping`) skips this
 * match: their rest resets their games in a row, it isn't counted as a wait,
 * and the skip now lasts until this match finishes. */
export function applyMatchStart(players: Player[], matches: Match[], four: readonly string[], keep: readonly string[] | boolean = false, matchId?: string): Player[] {
  return players.map((p) => {
    if (four.includes(p.id)) {
      const consecutiveGames = (p.consecutiveGames || 0) + 1;
      const next: Player = { ...p, skipped: 0, consecutiveGames, skipNextRound: false, maxConsecutive: Math.max(p.maxConsecutive || 0, consecutiveGames) };
      delete next.skipUntil;
      return next;
    }
    if (p.status !== "ready" || isPlaying(p.id, matches)) return p;
    if (isSkipping(p, matches)) return { ...p, consecutiveGames: 0, ...(matchId && !p.skipUntil ? { skipUntil: matchId } : {}) };
    const keeps = keep === true || (Array.isArray(keep) && keep.includes(p.id));
    const next: Player = { ...p, skipped: p.skipped + 1, consecutiveGames: keeps ? p.consecutiveGames : 0, skipNextRound: false };
    delete next.skipUntil; // a skip whose match is gone
    return next;
  });
}

/** Games together / faced before partner and opponent stats are shown. */
const MIN_PAIR_GAMES = 2;


/** A game's value is this much for the result, the rest for the share of
 * points won. Any win is worth more than 0.75 and any loss less than 0.25. */
const RESULT_WEIGHT = 0.5;
/** Each tier point a pair has over the other moves what's expected of it by this. */
const TIER_STEP = 0.05;
const EXPECT_MIN = 0.2;
const EXPECT_MAX = 0.8;
/** Everyone starts with this many "as expected" games, so a lucky first game
 * can't put anyone on top (as the win rate's 1 win, 1 loss start does). */
const PRIOR_GAMES = 2;

/** What one game was worth to a team, 0–1: half the result (win 1, tie ½,
 * loss 0), half the share of the points. A winner-only match's nominal 1–0
 * makes the points half the same as the result. */
export function gameValue(own: number, opp: number): number {
  const result = own > opp ? 1 : own < opp ? 0 : 0.5;
  const share = own + opp > 0 ? own / (own + opp) : 0.5;
  return RESULT_WEIGHT * result + (1 - RESULT_WEIGHT) * share;
}

/** What a pair is expected to be worth in a game, from the tier points
 * (A=3, B=2, C=1, D=0) of both pairs: ½ when they're level, 0.05 more per point
 * stronger, never past 0.2–0.8. Partners share it: tiers can't tell who carried. */
export function expectedValue(ownTierPoints: number, oppTierPoints: number): number {
  return Math.min(EXPECT_MAX, Math.max(EXPECT_MIN, 0.5 + TIER_STEP * (ownTierPoints - oppTierPoints)));
}

/** How far from what the listed tiers predicted (see `gameValue` and
 * `expectedValue`) a match must be to be marked below or above. Half of a game's
 * value is the result itself, so a smaller step would mark every close loss. */
const TIER_CHECK_MARGIN = 0.35;

/** Every player whose tier is still a guess and who has finished a match, in
 * roster order, with those matches in play order. The verdict is a fact about the
 * match against the listed tiers, never a guess at their real tier; it's null
 * when the result isn't recorded or doesn't count. */
export function buildTierChecks(players: Player[], matches: Match[]): TierCheck[] {
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "?";
  const listed = new Map(players.map((p) => [p.id, tierPointsOf(p.level)] as const));
  const points = (team: readonly string[]) => team.reduce((sum, id) => sum + (listed.get(id) ?? tierPointsOf(undefined)), 0);
  const describe = (p: Player, played: Match[]): TierCheck["matches"] =>
    played.map((m) => {
      const onT1 = m.t1.includes(p.id);
      const [mine, theirs] = onT1 ? [m.t1, m.t2] : [m.t2, m.t1];
      const [own, opp] = onT1 ? [m.s1, m.s2] : [m.s2, m.s1];
      const resultMode = m.resultMode ?? "score";
      const off = gameValue(own, opp) - expectedValue(points(mine), points(theirs));
      const judged = m.counted !== false && resultMode !== "none";
      return {
        partner: nameOf(mine.find((id) => id !== p.id)!),
        opponents: [nameOf(theirs[0]), nameOf(theirs[1])] as [string, string],
        own,
        opp,
        resultMode,
        scorePending: !!m.scorePending,
        verdict: !judged ? null : off <= -TIER_CHECK_MARGIN ? ("below" as const) : off >= TIER_CHECK_MARGIN ? ("above" as const) : ("about" as const),
      };
    });
  const order: SkillLevel[] = ["D", "C", "B", "A"];
  return players.flatMap((p) => {
    const entry = (kind: TierCheck["kind"], rows: TierCheck["matches"], suggested?: SkillLevel): TierCheck[] => [
      { id: p.id, name: p.name, level: p.level, kind, matches: rows, ...(suggested ? { suggested } : {}), ...(p.tierUnconfirmed ? { tierUnconfirmed: true as const } : {}) },
    ];
    // one card per player: a watched player first, then a guessed tier, then a suggestion
    if (p.watch) {
      const since = matchesSinceTier(p.id, p, matches);
      return since.length ? entry("watch", describe(p, since)) : [];
    }
    if (p.tierUnconfirmed) {
      const played = matches.filter((m) => m.status === "completed" && (m.t1.includes(p.id) || m.t2.includes(p.id)));
      return played.length ? entry("new", describe(p, played)) : [];
    }
    const since = matchesSinceTier(p.id, p, matches);
    const rows = describe(p, since);
    // only scored matches say how far from the prediction a result was; a nominal 1 to 0 would make every win look clear
    const known = rows.filter((r) => r.resultMode === "score" && r.verdict);
    const above = known.filter((r) => r.verdict === "above").length;
    const below = known.filter((r) => r.verdict === "below").length;
    if (known.length < SUGGEST_MIN_MATCHES) return [];
    if (p.suggestHiddenAt !== undefined && countedMatchesOf(p.id, matches).length < p.suggestHiddenAt + SUGGEST_SNOOZE_MATCHES) return [];
    const at = order.indexOf(p.level);
    if (above >= SUGGEST_MIN_CLEAR && below === 0 && at < order.length - 1) return entry("suggest", rows, order[at + 1]);
    if (below >= SUGGEST_MIN_CLEAR && above === 0 && at > 0) return entry("suggest", rows, order[at - 1]);
    return [];
  });
}

/** A tier suggestion needs three scored matches since the tier was set, two of them clearly one
 * way and none the other (a single lucky or unlucky game never suggests anything); "Not yet"
 * hides it for two more matches. */
const SUGGEST_MIN_MATCHES = 3;
const SUGGEST_MIN_CLEAR = 2;
const SUGGEST_SNOOZE_MATCHES = 2;

/** Every stat on Rankings (games/wins/losses/point diff/trend/favorite
 * partner/toughest opponent/score) is derived fresh from completed matches
 * every time, rather than incrementally mutated as matches are scored. That's
 * deliberate: correcting or deleting a match (see the Matches tab's "Fix
 * score"/"Delete") only has to change the match record itself — there's no
 * separate running total that could drift out of sync with it. Nothing here is
 * read by matchmaking (team splits use skill tier — see pickBalancedFoursome),
 * so results can't become a hidden algorithmic factor. */
export function recomputePlayerStats(players: Player[], matches: Match[]): Player[] {
  interface PartnerStat {
    games: number;
    wins: number;
  }
  interface OppStat {
    games: number;
    losses: number;
  }
  const games = new Map<string, number>();
  const rankGames = new Map<string, number>();
  const wins = new Map<string, number>();
  const losses = new Map<string, number>();
  const diff = new Map<string, number>();
  const pointsFor = new Map<string, number>();
  const pointsAgainst = new Map<string, number>();
  const recent = new Map<string, number[]>();
  const edge = new Map<string, number>();
  const perf = new Map<string, number>();
  const partner = new Map<string, Map<string, PartnerStat>>();
  const opp = new Map<string, Map<string, OppStat>>();
  const bump = (m: Map<string, number>, id: string, by: number) => m.set(id, (m.get(id) || 0) + by);
  const newGroup = mostlyNew(players);
  const tierOf = new Map(players.map((p) => [p.id, tierPointsOf(p.level)]));
  const teamPoints = (ids: readonly [string, string]) => (tierOf.get(ids[0]) ?? 2) + (tierOf.get(ids[1]) ?? 2);

  const process = (ids: readonly [string, string], own: number, oppScore: number, won: boolean, tie: boolean, oppIds: readonly [string, string]) => {
    const lost = !tie && !won;
    const aboveExpected = gameValue(own, oppScore) - expectedValue(teamPoints(ids), teamPoints(oppIds));
    for (const id of ids) {
      bump(perf, id, aboveExpected);
      bump(games, id, 1);
      bump(rankGames, id, 1);
      bump(diff, id, own - oppScore);
      bump(pointsFor, id, own);
      bump(pointsAgainst, id, oppScore);
      bump(edge, id, teamPoints(oppIds) - teamPoints(ids));
      if (won) bump(wins, id, 1);
      else if (lost) bump(losses, id, 1);
      if (!tie) {
        const arr = recent.get(id) || [];
        arr.push(won ? 1 : -1);
        recent.set(id, arr);
      }
      const partnerId = ids[0] === id ? ids[1] : ids[0];
      if (!partner.has(id)) partner.set(id, new Map());
      const pm = partner.get(id)!;
      const pe = pm.get(partnerId) || { games: 0, wins: 0 };
      pe.games += 1;
      if (won) pe.wins += 1;
      pm.set(partnerId, pe);
      if (!opp.has(id)) opp.set(id, new Map());
      const om = opp.get(id)!;
      for (const oid of oppIds) {
        const oe = om.get(oid) || { games: 0, losses: 0 };
        oe.games += 1;
        if (lost) oe.losses += 1;
        om.set(oid, oe);
      }
    }
  };

  for (const m of matches) {
    if (m.status !== "completed") continue;
    // A match that ended early still counts as a game played (they did play,
    // so rotation shouldn't push them to the front), but nothing about its
    // result — wins, points, partners, opponents — counts.
    if (m.counted === false) {
      for (const id of [...m.t1, ...m.t2]) bump(games, id, 1);
      continue;
    }
    const tie = m.s1 === m.s2;
    const t1Won = !tie && m.s1 > m.s2;
    process(m.t1, m.s1, m.s2, t1Won, tie, m.t2);
    process(m.t2, m.s2, m.s1, !tie && !t1Won, tie, m.t1);
  }

  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "?";

  return players.map((p) => {
    const g = games.get(p.id) || 0;
    const w = wins.get(p.id) || 0;
    const l = losses.get(p.id) || 0;
    const d = diff.get(p.id) || 0;
    const recentForm = (recent.get(p.id) || []).slice(-5);
    const trend = recentForm.reduce((a, b) => a + b, 0);

    let favPartner = "—";
    let favPartnerWin = 0;
    let favPartnerGames = 0;
    const pm = partner.get(p.id);
    if (pm) {
      let best: [string, PartnerStat] | null = null;
      for (const entry of pm) {
        // One game together (or never winning together) isn't a "favourite".
        if (entry[1].games < MIN_PAIR_GAMES || entry[1].wins === 0) continue;
        const rate = entry[1].wins / entry[1].games;
        const bestRate = best ? best[1].wins / best[1].games : -1;
        if (!best || rate > bestRate || (rate === bestRate && entry[1].games > best[1].games)) best = entry;
      }
      if (best) {
        favPartner = nameOf(best[0]);
        favPartnerWin = Math.round((best[1].wins / best[1].games) * 100);
        favPartnerGames = best[1].games;
      }
    }

    let toughOpp = "—";
    let toughOppLoss = 0;
    let toughOppGames = 0;
    const om = opp.get(p.id);
    if (om) {
      let worst: [string, OppStat] | null = null;
      for (const entry of om) {
        // Same bar for "tough opponent": faced twice, and lost at least once.
        if (entry[1].games < MIN_PAIR_GAMES || entry[1].losses === 0) continue;
        const rate = entry[1].losses / entry[1].games;
        const worstRate = worst ? worst[1].losses / worst[1].games : -1;
        if (!worst || rate > worstRate || (rate === worstRate && entry[1].games > worst[1].games)) worst = entry;
      }
      if (worst) {
        toughOpp = nameOf(worst[0]);
        toughOppLoss = Math.round((worst[1].losses / worst[1].games) * 100);
        toughOppGames = worst[1].games;
      }
    }

    const derived: Player = {
      ...p,
      games: g,
      rankGames: rankGames.get(p.id) || 0,
      wins: w,
      losses: l,
      diff: d,
      pointsFor: pointsFor.get(p.id) || 0,
      pointsAgainst: pointsAgainst.get(p.id) || 0,
      partnersCount: partner.get(p.id)?.size ?? 0,
      perf: perf.get(p.id) || 0,
      trend,
      recentForm,
      favPartner,
      favPartnerWin,
      favPartnerGames,
      toughOpp,
      toughOppLoss,
      toughOppGames,
      oppEdge: (rankGames.get(p.id) || 0) > 0 ? (edge.get(p.id) || 0) / (rankGames.get(p.id) || 1) : 0,
    };
    if (newGroup) derived.splitFull = true;
    else delete derived.splitFull;
    return derived;
  });
}

/** Win rate that starts everyone at "1 win, 1 loss": 1W–0L (67%) doesn't
 * jump above 4W–1L (71%), and games played doesn't decide the order alone.
 * Counts only games whose result counts. */
export function winRate(p: Pick<Player, "wins" | "rankGames">): number {
  return (p.wins + 1) / (p.rankGames + 2);
}

/** The Rankings score, 0–1 (shown as 0–100): ½ plus how far above what was
 * expected their games were worth, on average (see gameValue and
 * expectedValue), with PRIOR_GAMES "as expected" games added so a couple of
 * lucky games can't produce an extreme figure. ½ = exactly as expected. */
export function performanceScore(p: Pick<Player, "perf" | "rankGames">): number {
  return 0.5 + (p.perf || 0) / (p.rankGames + PRIOR_GAMES);
}

/** The score as shown: a whole number, 0–100. */
export function scoreLabel(p: Pick<Player, "perf" | "rankGames">): number {
  return Math.min(100, Math.max(0, Math.round(performanceScore(p) * 100)));
}

/** Share of all points won, pulled towards 50% by 40 points each way so a
 * couple of games can't produce an extreme figure. Shown beside the record. */
export function pointsShare(p: Pick<Player, "pointsFor" | "pointsAgainst">): number {
  return (p.pointsFor + 40) / (p.pointsFor + p.pointsAgainst + 80);
}

/** To get a rank a player needs at least this many games… */
export const RANK_MIN_GAMES = 3;
/** …and this share of the most games anyone ranked has played. */
const RANK_MIN_SHARE = 0.5;
/** Games a player needs to get a rank: at least 3, and at least half as many
 * as the player with the most (the same bar `buildStandings` applies). */
export function rankMinGames(maxGames: number): number {
  return Math.max(RANK_MIN_GAMES, Math.ceil(RANK_MIN_SHARE * maxGames));
}

/** Medals wait until this many of the players in the rotation have played 2. */
const SETTLED_SHARE = 0.75;
const SETTLED_GAMES = 2;

/** Where a player sits on the Rankings tab. */
export type StandingSection = "ranked" | "tooFew" | "notRanked";

export interface RankedPlayer {
  player: Player;
  /** Position among the ranked players (1-based); null in every other section. */
  rank: number | null;
  /** 🥇🥈🥉 for the first three ranked players, once the standings have settled. */
  medal: 1 | 2 | 3 | null;
  section: StandingSection;
}

export interface Standings {
  /** Ranked players first, then "not enough games yet", then "not ranked". */
  rows: RankedPlayer[];
  /** Too soon for medals: the leader has fewer than 3 games, or fewer than
   * 75% of the players in the rotation have played 2. */
  early: boolean;
  /** Most games anyone ranked has played. */
  maxGames: number;
}

const key4 = (x: number) => Math.round(x * 10000);

/** Leaderboard, in words anyone can check. Of the players who count in the
 * rankings, only those with at least 3 games and at least half as many as the
 * player with the most get a rank number: best score first (each game's result
 * and share of points, against what their pair's tiers said to expect — see
 * performanceScore), then the better smoothed win rate, then more games, then
 * name. Everyone else with games goes in "not enough games yet" (record
 * shown, no rank), and players switched out of the rankings (hosts, guests)
 * sit under "not ranked"; neither affects anyone's rank, the most-games bar or
 * the early check. Scores and win rates compare to 4 decimals, so equal
 * records tie exactly and fall to the next tie-breaker.
 *
 * Medals go to the first three ranked players, and only once the night has
 * settled: not while the leader has fewer than 3 games, and not until 75% of
 * the players in the rotation have played 2. A session that doesn't record
 * results ("none") has nothing to rank by, so nobody is ranked and the list
 * shows who played most. */
export function buildStandings(players: Player[], resultMode: ResultMode = "score"): Standings {
  const counted = players.filter((p) => p.inRankings !== false);
  const excluded = players.filter((p) => p.inRankings === false);
  const maxGames = Math.max(0, ...counted.map((p) => p.rankGames));
  const byGames = (a: Player, b: Player) => b.rankGames - a.rankGames || a.name.localeCompare(b.name);
  const notRanked: RankedPlayer[] = [...excluded].sort(byGames).map((player) => ({ player, rank: null, medal: null, section: "notRanked" }));
  if (resultMode === "none") {
    const rows: RankedPlayer[] = [...counted].sort((a, b) => b.games - a.games || a.name.localeCompare(b.name)).map((player) => ({ player, rank: null, medal: null, section: "tooFew" }));
    return { rows: [...rows, ...notRanked], early: false, maxGames };
  }
  const sorted = counted
    .filter((p) => p.rankGames > 0)
    .sort(
      (a, b) =>
        key4(performanceScore(b)) - key4(performanceScore(a)) ||
        key4(winRate(b)) - key4(winRate(a)) ||
        b.rankGames - a.rankGames ||
        a.name.localeCompare(b.name),
    );
  const qualifies = (p: Player) => p.rankGames >= RANK_MIN_GAMES && p.rankGames >= RANK_MIN_SHARE * maxGames;
  const inRotation = counted.filter((p) => p.status === "ready");
  const early =
    sorted.length > 0 && (maxGames < RANK_MIN_GAMES || inRotation.filter((p) => p.rankGames >= SETTLED_GAMES).length < SETTLED_SHARE * inRotation.length);
  const ranked: RankedPlayer[] = sorted
    .filter(qualifies)
    .map((player, i) => ({ player, rank: i + 1, medal: !early && i < 3 ? ((i + 1) as 1 | 2 | 3) : null, section: "ranked" }));
  const tooFew: RankedPlayer[] = [
    ...sorted.filter((p) => !qualifies(p)),
    ...counted.filter((p) => p.rankGames === 0).sort((a, b) => a.name.localeCompare(b.name)),
  ].map((player) => ({ player, rank: null, medal: null, section: "tooFew" }));
  return { rows: [...ranked, ...tooFew, ...notRanked], early, maxGames };
}

/** What puts `above` ahead of `below` when both show the same score, in the
 * order `buildStandings` applies: the exact score before rounding, win rate, games
 * played, then name. Null when the scores shown differ. */
export function tieBreakReason(above: Player, below: Player): "exact score" | "win rate" | "matches played" | "name" | null {
  if (scoreLabel(above) !== scoreLabel(below)) return null;
  if (key4(performanceScore(above)) !== key4(performanceScore(below))) return "exact score";
  if (key4(winRate(above)) !== key4(winRate(below))) return "win rate";
  if (above.rankGames !== below.rankGames) return "matches played";
  return "name";
}

/** A name that fits a fixed-width spot on the share card. The exporter cuts
 * overflowing text off without an ellipsis, so the name is shortened here: a
 * long full name becomes first name + last initial ("Siti N."), and anything
 * still too long is cut with an ellipsis. */
export function shortName(name: string, max: number): string {
  const trimmed = name.trim();
  if (trimmed.length <= max) return trimmed;
  const words = trimmed.split(/\s+/);
  const compact = words.length > 1 ? `${words[0]} ${words[words.length - 1][0].toUpperCase()}.` : trimmed;
  return compact.length <= max ? compact : compact.slice(0, max - 1).trimEnd() + "…";
}

/** A fun fact for the share card, built only from results that happened. */
export interface Highlight {
  icon: string;
  label: string;
  text: string;
}

/** Up to three highlights for the picture players pass around: 🔥 a current
 * winning streak (3+ in a row), 🤝 the best partnership (won at least 75% of 2+
 * games together), 💪 the most games played (4+, and nobody else level with
 * them). Each appears only when it is real; players switched out of the
 * rankings and sessions that don't record results get none. */
export function buildHighlights(players: Player[], resultMode: ResultMode = "score"): Highlight[] {
  if (resultMode === "none") return [];
  const counted = players.filter((p) => p.inRankings !== false);
  const out: Highlight[] = [];
  // one line at a fixed width: the exporter cuts overflowing text off without an ellipsis
  const fit = (text: string) => (text.length > 30 ? text.slice(0, 29).trimEnd() + "…" : text);

  const streakOf = (p: Player) => {
    let n = 0;
    for (let i = p.recentForm.length - 1; i >= 0 && p.recentForm[i] > 0; i--) n++;
    return n;
  };
  const hot = counted
    .filter((p) => p.rankGames >= 3)
    .map((p) => ({ p, n: streakOf(p) }))
    .filter((x) => x.n >= 3)
    .sort((a, b) => b.n - a.n || b.p.wins - a.p.wins || a.p.name.localeCompare(b.p.name))[0];
  if (hot) out.push({ icon: "🔥", label: "On fire", text: fit(`${shortName(hot.p.name, 14)} · ${hot.n} wins in a row`) });

  const duo = counted
    .filter((p) => p.favPartner !== "—" && p.favPartnerGames >= 2 && p.favPartnerWin >= 75)
    .sort((a, b) => b.favPartnerWin - a.favPartnerWin || b.favPartnerGames - a.favPartnerGames || a.name.localeCompare(b.name))[0];
  if (duo) {
    const names = [duo.name, duo.favPartner].sort((x, y) => x.localeCompare(y)).map((n) => shortName(n.trim().split(/\s+/)[0], 9));
    const won = Math.round((duo.favPartnerWin * duo.favPartnerGames) / 100);
    out.push({ icon: "🤝", label: "Dream duo", text: fit(`${names[0]} & ${names[1]} · won ${won} of ${duo.favPartnerGames}`) });
  }

  const byGames = [...counted].sort((a, b) => b.games - a.games);
  if (byGames[0] && byGames[0].games >= 4 && byGames[0].games > (byGames[1]?.games ?? 0)) {
    out.push({ icon: "💪", label: copy.highlight.ironPlayer, text: fit(copy.highlight.ironText(shortName(byGames[0].name, 14), byGames[0].games)) });
  }
  return out;
}

/** The ordered list without the extras, for callers that only need who came where. */
export function rankPlayers(players: Player[], resultMode: ResultMode = "score"): RankedPlayer[] {
  return buildStandings(players, resultMode).rows;
}

export function makeBlankPlayer(id: string, name: string, level: SkillLevel, status: PlayerStatus): Player {
  return {
    id,
    name,
    level,
    games: 0,
    rankGames: 0,
    wins: 0,
    losses: 0,
    diff: 0,
    pointsFor: 0,
    pointsAgainst: 0,
    partnersCount: 0,
    perf: 0,
    trend: 0,
    recentForm: [],
    status,
    skipped: 0,
    consecutiveGames: 0,
    skipNextRound: false,
    pauseReason: null,
    favPartner: "—",
    favPartnerWin: 0,
    favPartnerGames: 0,
    toughOpp: "—",
    toughOppLoss: 0,
    toughOppGames: 0,
    oppEdge: 0,
    avgWait: 0,
    maxConsecutive: 0,
  };
}

/** Keeps a player's identity (id/name/level) but wipes everything scoped to
 * a single session, so a recurring group's roster survives Reset / New
 * Session without re-typing names, while attendance and stats start clean. */
export function resetPlayersForNewSession(players: Player[]): Player[] {
  return players.map((p) => {
    const next: Player = {
      ...p,
      status: "expected",
      games: 0,
      rankGames: 0,
      wins: 0,
      losses: 0,
      diff: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      partnersCount: 0,
      perf: 0,
      trend: 0,
      recentForm: [],
      skipped: 0,
      consecutiveGames: 0,
      skipNextRound: false,
      pauseReason: null,
      favPartner: "—",
      favPartnerWin: 0,
      favPartnerGames: 0,
      toughOpp: "—",
      toughOppLoss: 0,
      toughOppGames: 0,
      oppEdge: 0,
      avgWait: 0,
      maxConsecutive: 0,
    };
    // a pending "after this match" belongs to a match that no longer exists
    delete next.afterMatch;
    // arrival order belongs to the session that just ended
    delete next.idleSince;
    // so does any credit for arriving late
    delete next.creditGames;
    // and a skip waiting on one of its matches
    delete next.skipUntil;
    return next;
  });
}

/** Closes the running match on a court without a result, so the next one can
 * start now: "score later" in score and winner modes (completed, uncounted and
 * flagged `scorePending`, with whatever points were on the board), a plain finished
 * match in "none" mode. Its four are freed as when a result is saved. Null when the
 * court has no running match, or (with `expectedId`) a different one. */
export function endRunningMatch(
  players: Player[],
  matches: Match[],
  courtId: string,
  now: number,
  expectedId?: string,
): { players: Player[]; matches: Match[]; closedId: string } | null {
  const running = matches.find((m) => m.status === "in_progress" && m.courtId === courtId);
  // With `expectedId` only that match is closed: if another device has since started a
  // different one here, it is left alone (and the court then reads as busy).
  if (!running || (expectedId !== undefined && running.id !== expectedId)) return null;
  const closed: Match = { ...running, status: "completed" };
  delete closed.serve; // only kept while the match is being played
  if ((running.resultMode ?? "score") === "none") {
    closed.s1 = 0;
    closed.s2 = 0;
  } else {
    closed.counted = false;
    closed.scorePending = true;
  }
  return { players: applyAfterMatch(players, running, now), matches: matches.map((m) => (m.id === running.id ? closed : m)), closedId: running.id };
}

/** A match saved with its score. "final" counts it; "early" keeps the score for the
 * log but not for anyone's record. Either way it is no longer waiting for a score. */
export function finishMatch(m: Match, s1: number, s2: number, mode: "final" | "early"): Match {
  const next: Match = { ...m, s1, s2, status: "completed" };
  delete next.serve; // only kept while the match is being played
  delete next.scorePending;
  if (mode === "early") {
    next.endedEarly = true;
    next.counted = false;
  } else {
    delete next.endedEarly;
    delete next.counted;
  }
  return next;
}

/** Adds the winner of a score-later match in winner mode (a nominal 1–0 or 0–1, as
 * `quickWin` does) and counts it. Any other match is left as it is. */
export function scoreWinnerLater(matches: Match[], matchId: string, winner: "t1" | "t2"): Match[] {
  return matches.map((m) => {
    if (m.id !== matchId || !m.scorePending) return m;
    const next: Match = { ...m, s1: winner === "t1" ? 1 : 0, s2: winner === "t2" ? 1 : 0 };
    delete next.counted;
    delete next.scorePending;
    return next;
  });
}

/** Matches closed score-later that are still waiting for a score, in the order they were started. */
export function pendingScores(matches: Match[]): Match[] {
  return matches.filter((m) => m.status === "completed" && m.scorePending);
}

/** The players of a running match who can be picked for the next one: still ready,
 * and without a "rest after this match" or "leave" choice, which is honored. */
export function finishingPlayers(players: Player[], match: Pick<Match, "t1" | "t2">): Player[] {
  return [...match.t1, ...match.t2].flatMap((id) => {
    const p = players.find((x) => x.id === id);
    return p && p.status === "ready" && !p.afterMatch ? [p] : [];
  });
}

/** The names the edit sheet offers, from live numbers (never an older copy of a
 * player): everyone in queue order, then, for Next match, the four finishing on the
 * court in queue order, flagged `finishing`. Each player appears once. */
export function pickerOptions(args: { pool: Player[]; placed: Player[]; finishing: Player[]; live: Player[] }): EditablePlayerOption[] {
  const liveOf = (p: Player) => args.live.find((x) => x.id === p.id) ?? p;
  const finishingIds = new Set(args.finishing.map((p) => p.id));
  const seen = new Set<string>();
  const everyone = [...args.pool, ...args.placed, ...args.finishing].map(liveOf).filter((p) => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
  return [
    ...playerPriority(everyone.filter((p) => !finishingIds.has(p.id))).map((p) => ({ id: p.id, name: p.name, tier: tierLabel(p) })),
    ...playerPriority(everyone.filter((p) => finishingIds.has(p.id))).map((p) => ({ id: p.id, name: p.name, tier: tierLabel(p), finishing: true })),
  ];
}

/** Why a player can't be put into planned match number `index` (0 is the next match): they are on a court that will
 * not have finished by the time it starts, or they are in a planned match before it. This follows `planQueue`: the
 * courts finish in the order they started, then the planned matches in their order, and match `index` starts once
 * `index - max(courts free now, 1) + 1` of them are over. Players whose court finishes first are free for the match
 * after the next, so they are not listed here, and picking them is allowed. */
export function busyForPlanned(args: { index: number; plan: QueueItem[]; matches: Match[]; courts: Court[]; now: Date }): Map<string, { kind: "court"; courtId: string } | { kind: "planned" }> {
  const { index, plan, matches, courts, now } = args;
  const running = matches.filter((m) => m.status === "in_progress");
  const open = openCourts(courts, matches, now);
  const freeNow = open.filter((c) => !running.some((m) => m.courtId === c.id)).length;
  const finished = Math.max(0, index - Math.max(freeNow, 1) + 1);
  const busy = new Map<string, { kind: "court"; courtId: string } | { kind: "planned" }>();
  running.forEach((m, i) => {
    if (i < finished) return;
    for (const id of [...m.t1, ...m.t2]) busy.set(id, { kind: "court", courtId: m.courtId });
  });
  plan.slice(0, index).forEach((item, k) => {
    if (running.length + k < finished) return;
    for (const id of itemIds(item)) if (!busy.has(id)) busy.set(id, { kind: "planned" });
  });
  return busy;
}

/** The planned matches the edit sheet can fill itself from, in plan order. A match
 * with a player on another court's running match is `disabled` (the match on the
 * sheet's own court, `runningHere`, doesn't count: its four finish first). The match
 * the sheet already shows (`current`, in either team order) is left out. */
export function plannedChoices(plan: QueueItem[], players: Player[], matches: Match[], runningHere: Match | null, current: HandPick | null): PlannedChoice[] {
  const busy = new Set<string>();
  for (const m of matches) {
    if (m.status !== "in_progress" || m.id === runningHere?.id) continue;
    for (const id of [...m.t1, ...m.t2]) busy.add(id);
  }
  const key = (ids: readonly string[]) => [...ids].sort().join("|");
  const shown = current ? key([...current.t1, ...current.t2]) : null;
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "?";
  const out: PlannedChoice[] = [];
  plan.forEach((item, index) => {
    const four = [...item.team1, ...item.team2];
    if (shown !== null && key(four) === shown) return;
    out.push({
      index,
      kind: item.hard ? "hard" : item.lower ? "lower" : item.noD ? "noD" : null,
      names: `${item.team1.map(nameOf).join(" & ")} vs ${item.team2.map(nameOf).join(" & ")}`,
      team1: [item.team1[0], item.team1[1]],
      team2: [item.team2[0], item.team2[1]],
      disabled: four.some((id) => busy.has(id)),
    });
  });
  return out;
}

/** Where a tapped name goes among the four slots `[t1A, t1B, t2A, t2B]` (`""` is empty):
 * a name already placed is taken out, otherwise it fills the first empty slot, and a
 * full set ignores it. */
export function pickIntoSlots(slots: readonly [string, string, string, string], id: string): [string, string, string, string] {
  const next: [string, string, string, string] = [slots[0], slots[1], slots[2], slots[3]];
  const placed = next.indexOf(id);
  if (placed !== -1) next[placed] = "";
  else {
    const empty = next.indexOf("");
    if (empty !== -1) next[empty] = id;
  }
  return next;
}

/** Stamps the match's four as free to play again at `now`, then applies each
 * player's "after this match" choice now that their match is saved or
 * cancelled: rest (back from the rotation until they return) or leave. */
export function applyAfterMatch(players: Player[], match: Pick<Match, "t1" | "t2"> & { id?: string }, now: number): Player[] {
  const ids = [...match.t1, ...match.t2];
  // whoever was skipping this match is back in the line (see `isSkipping`)
  const after = match.id ? endSkips(players, match.id) : players;
  return after.map((stamped) => {
    if (!ids.includes(stamped.id)) return stamped;
    const p: Player = { ...stamped, idleSince: now };
    if (!p.afterMatch) return p;
    const next: Player = p.afterMatch === "rest" ? { ...p, status: "paused", pauseReason: "rest" } : { ...p, status: "left" };
    delete next.afterMatch;
    return next;
  });
}

export function buildSessionSummary(params: {
  id: string;
  name: string;
  schedule: string;
  completedCount: number;
  courtsCount: number;
  players: Player[];
  resultMode: ResultMode;
}): SessionHistoryEntry {
  const topRankings = rankPlayers(params.players, params.resultMode)
    .filter((r) => r.rank !== null)
    .slice(0, 5)
    .map((r) => ({ rank: r.rank as number, name: r.player.name, wins: r.player.wins, losses: r.player.losses }));
  return {
    id: params.id,
    name: params.name,
    schedule: params.schedule,
    endedAt: new Date().toISOString(),
    completedCount: params.completedCount,
    playersCount: params.players.length,
    courtsCount: params.courtsCount,
    topRankings,
  };
}
