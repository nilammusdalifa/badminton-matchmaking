import type { ServeState } from "./lib/serve";

/** Organizer-set tier, A strongest. D was added below C later: A–C mean what they always did. */
export type SkillLevel = "A" | "B" | "C" | "D";
export type PlayerStatus = "expected" | "ready" | "paused" | "left";
export type PauseReason = "rest" | "host" | "break" | "injury" | "other";
export type MatchStatus = "in_progress" | "completed";
export type Tab = "session" | "matches" | "rankings" | "manage";
/** How this session records a result: a real numeric score, just a
 * winning team, or nothing at all beyond "this match happened". Chosen once
 * at setup, stamped onto every match created under it. */
export type ResultMode = "score" | "winner" | "none";

export interface Player {
  id: string;
  name: string;
  level: SkillLevel;
  /** True while the tier is a guess (a new player's self-rating, or the default):
   * matchmaking counts them halfway to D and keeps them out of relief games until
   * the umpire keeps or changes the tier. Missing means confirmed; only ever
   * `true` or absent, since Firebase rejects `undefined`. */
  tierUnconfirmed?: true;
  /** The organizer keeps an eye on this player's tier: their matches show on a card
   * with Move up / Move down. Only ever `true` or absent. */
  watch?: true;
  /** How many matches had been started when their tier was last set or confirmed; form and
   * tier suggestions only look at matches after that. Absent means 0. */
  tierSince?: number;
  /** When the tier was last set or confirmed (epoch ms), once matches exist: only matches that started after
   * it count towards the form and a tier suggestion. Replaces `tierSince` (a position in the match list,
   * which deleting or merging matches could move); sessions saved with `tierSince` are still read. */
  tierSetAt?: number;
  /** Their counted match count when "Not yet" was tapped on a tier suggestion. Absent means never. */
  suggestHiddenAt?: number;
  /** True while half the checked-in group or more is new (see `mostlyNew`): then a guessed tier counts in full for team
   * balance. Derived with the stats every time, the same for everyone in the group, and never saved. */
  splitFull?: true;
  /** Every completed match they played, whether or not its result counts:
   * rotation (who is due next) works from this. */
  games: number;
  /** Games whose result counts (not "ended early"): what rankings use. */
  rankGames: number;
  wins: number;
  losses: number;
  diff: number;
  /** Points scored / conceded across completed matches (real scores only). */
  pointsFor: number;
  pointsAgainst: number;
  /** How many different partners they have had. */
  partnersCount: number;
  /** Sum over counted games of what each game was worth (result and share of
   * points) minus what their pair's tiers said to expect. What the Rankings
   * score is built on (see performanceScore). */
  perf: number;
  trend: number;
  /** Last 5 completed (non-tie) match results, oldest first: 1 = win, -1 =
   * loss. Same derive-fresh-every-time treatment as `trend` — a short form
   * streak for display, not a value anything else reads. */
  recentForm: number[];
  status: PlayerStatus;
  skipped: number;
  consecutiveGames: number;
  /** "Skip next": sits out one whole match (see `isSkipping`). */
  skipNextRound: boolean;
  /** The match the skip is sitting out: the first one that started while they
   * were skipping, by id (never a position in the list, which merging can
   * reorder). The skip ends when that match finishes or is closed, or once it
   * no longer exists. Absent until such a match starts. */
  skipUntil?: string;
  pauseReason: PauseReason | null;
  favPartner: string;
  favPartnerWin: number;
  favPartnerGames: number;
  toughOpp: string;
  toughOppLoss: number;
  toughOppGames: number;
  /** How hard their counted games were, per game: the other team's tier points
   * minus their own team's (A=3, B=2, C=1, D=0). Above 0 = they usually faced the
   * stronger team. A tie-break between equal records. */
  oppEdge: number;
  avgWait: number;
  maxConsecutive: number;
  /** A host is on standby: they stay out of the rotation and play when a court is a player short, or so
   * the others get a rest (when fewer than four of the others are rested). In a match they play to the
   * people they are with and against, so team balance doesn't count their tier (`teamGap`). Saved with the
   * player, so it carries over to the next session. Missing means not a host. */
  isHost?: boolean;
  /** False for a player who plays but shouldn't compete for a place (a host,
   * a guest). Saved with the player. Missing means counted. */
  inRankings?: boolean;
  /** Set while they are on court: what to do the moment their match is saved
   * or cancelled. */
  afterMatch?: "rest" | "left";
  /** Epoch ms when the player last became free to play (checked in, resumed, or
   * came off court). Breaks ties in who is suggested next: earliest first.
   * Absent on players saved before this existed. */
  idleSince?: number;
  /** Matches credited for rotation only, never shown: set when a player joins
   * the rotation behind everyone (late check-in, back from a rest) so they
   * start level with the fewest-games player and take turns instead of
   * catching up (see `joinRotation`). Left out when 0; missing means 0. */
  creditGames?: number;
  /** Set when they tap Rest or Leave from the waiting list: their place in line just
   * before. Back to queue (or Undo leave) before any match has started since restores
   * it, so a mistaken tap costs nothing; after one has, they rejoin like anyone back
   * (see `backFromRest`, `backFromLeft`). */
  restUndo?: { since: number; skipped: number; idleSince?: number };
}

/** A player's rotation-fairness fields, captured just before a match-start
 * touches them — see `Match.counterSnapshot`. */
export interface CounterSnapshot {
  skipped: number;
  consecutiveGames: number;
  skipNextRound: boolean;
  /** See `Player.skipUntil`; absent when there was none. */
  skipUntil?: string;
  maxConsecutive: number;
  /** For the four who started: when they became free before it (see
   * `Player.idleSince`), so cancelling the match gives them their place in line
   * back. Absent when they had none, and on snapshots saved before this existed
   * (cancelling then stamps them free at that moment). */
  idleSince?: number;
}

/** How a match's four were chosen (see `Match.madeBy`). */
export type MadeBy = "app" | "shuffled" | "edited";

export interface Match {
  id: string;
  round: number;
  num: number;
  courtId: string;
  status: MatchStatus;
  t1: [string, string];
  t2: [string, string];
  s1: number;
  s2: number;
  /** Seconds of elapsed time already on the clock at tick 0; combined with
   * the global `tick` counter to derive a live-updating match clock without
   * a per-match timer. */
  elapsedAtTick0: number;
  /** Stamped from the session's setting at the moment this match was
   * started — a mode change mid-session only affects matches created after
   * it, never rewrites history. Missing on matches persisted before this
   * field existed, which is exactly what "score" (the original, only,
   * behavior) means for them. */
  resultMode?: ResultMode;
  /** The points rule this match is played to (21 or 30, see `pointsToOf`), saved when it
   * starts so later edits use its own rule. Missing (saved before it existed) means 21. */
  pointsTo?: number;
  /** Who chose the four: the app (as suggested, or the planned match as shown), the app after the umpire
   * shuffled it, or the umpire by hand. Absent on matches saved before this was recorded. */
  madeBy?: MadeBy;
  /** The partner requests this match used up (both on one team), so cancelling it can put them back. Absent when none. */
  requests?: [string, string][];
  /** Stopped before it finished (injury, time up). The score so far is kept. */
  endedEarly?: boolean;
  /** False when the result is kept for the log but doesn't count towards
   * wins, losses, points or rankings. The match still counts as a game
   * played for rotation. Missing means counted. */
  counted?: boolean;
  /** Every player's skipped/consecutiveGames/skipNextRound/maxConsecutive
   * right before this match started touched them (the four joining players,
   * plus every other ready player whose skipped count bumped). Cancelling
   * this match while still in_progress restores these — otherwise a
   * mistakenly started match leaves permanent fairness drift behind even
   * after being cancelled. Not meaningful once a match completes for real,
   * so never applied to a completed match's deletion. */
  counterSnapshot?: Record<string, CounterSnapshot>;
  /** Closed with no result yet ("score later"): kept out of wins, losses, points and
   * Rankings (`counted` is false too) until the umpire adds the score. Only ever
   * `true` or absent, since Firebase rejects `undefined`. */
  scorePending?: true;
  /** Who serves and where everyone stands, set once the umpire picks the
   * first server in the scorekeeper. Kept only while the match is in
   * progress; a typed score deletes it (the order can't be worked out from a
   * jump in the score). Never `undefined` — Firebase rejects that. */
  serve?: ServeState;
}

export interface Court {
  id: string;
  name: string;
  /** Temporarily out of rotation (wet floor, net down, etc.) — keeps its
   * identity/history instead of being removed outright. Undefined and
   * `false` both mean "active"; optional so courts persisted before this
   * field existed still load correctly. */
  paused?: boolean;
  /** When this court's booking ends, as "HH:MM" (24-hour, what a time input
   * yields). Within 15 minutes of it the court stops being offered new
   * matches, and once its last match is over it pauses itself. Missing means
   * no closing time was set. */
  closesAt?: string;
  /** The `closesAt` value the organizer chose to run this court past, for
   * one more match (see `keepOpenBase`). Changing `closesAt` drops it. */
  keepOpenFor?: string;
  /** How many matches had been started on this court when it was kept open.
   * Keeping open allows exactly one more: once a match beyond this count has
   * started, the court closes normally when that match is over. */
  keepOpenBase?: number;
}

/** A match planned ahead and locked: it starts exactly as shown, on whichever
 * court frees first. Built by `planQueue`, kept until it starts (or until a
 * player in it is no longer available). */
export interface QueueItem {
  team1: [string, string];
  team2: [string, string];
  /** Shuffle bumps this to re-pick the match. */
  seed: number;
  reasons: string[];
  /** The player the first reason ("… has waited N matches") is about, so that line can be counted again when it is
   * shown instead of keeping the count from when the match was planned. Absent when the first reason is about
   * something else (a partner request, a match the host set). */
  waitLead?: string;
  balanceNote: string | null;
  /** Planned as a hard game (all A/B, for a player who has carried a C or D
   * partner twice). Absent when not. */
  hard?: boolean;
  /** Planned as a D-free game (for a C who has carried a D partner twice).
   * Absent when not. */
  noD?: boolean;
  /** Planned as the lower game that goes with a hard game (all C/D). Absent when not. */
  lower?: true;
}

export interface Suggestion {
  team1: [Player, Player];
  team2: [Player, Player];
  four: Player[];
  reasons: string[];
  /** See `QueueItem.waitLead`. */
  waitLead?: string;
  /** Tier-split explanation, kept apart from `reasons` so the read-only
   * Player view (which hides tiers) can leave it out. For a partner request
   * it names how the opponents were matched to the requested pair. */
  balanceNote: string | null;
  /** Set when this came from the locked queue (position in it) rather than a fresh pick. */
  queueIndex?: number;
  /** A hard game (see `QueueItem.hard`). Absent when not. */
  hard?: boolean;
  /** A D-free game (see `QueueItem.noD`). Absent when not. */
  noD?: boolean;
  /** The lower game that goes with a hard game (see `QueueItem.lower`). Absent when not. */
  lower?: true;
  /** The four just played together and the only way to mix them is the court
   * still playing: the id of that court, to wait for. Absent when not. */
  waitFor?: string;
}

export interface SessionHistoryEntry {
  id: string;
  name: string;
  schedule: string;
  endedAt: string;
  completedCount: number;
  playersCount: number;
  courtsCount: number;
  topRankings: { rank: number; name: string; wins: number; losses: number }[];
}

/** A new player whose tier the umpire still has to keep or change, with the
 * matches they have finished (see `buildTierChecks`). */
export interface TierCheck {
  id: string;
  name: string;
  level: SkillLevel;
  /** "new": a guessed tier to keep or change; "suggest": results say another tier; "watch": the organizer marked them. */
  kind: "new" | "suggest" | "watch";
  /** The tier results point to, for "suggest". */
  suggested?: SkillLevel;
  /** Their tier is still a guess (shown with its "?"), whatever the card is for. */
  tierUnconfirmed?: true;
  matches: {
    partner: string;
    opponents: [string, string];
    /** Their pair's points, then the other pair's. */
    own: number;
    opp: number;
    resultMode: ResultMode;
    /** Closed with no score yet: the result is not known, so there is no verdict. */
    scorePending: boolean;
    /** How the result compares with what the listed tiers predicted; null when it doesn't count. */
    verdict: "below" | "about" | "above" | null;
  }[];
}

/** A match as two teams of player ids — what the edit sheet holds. */
export interface HandPick {
  t1: [string, string];
  t2: [string, string];
}

/** What a hand-picked match costs compared with the app's pick (see
 * `handPickWarnings`): longer waiters left out, someone at 3 in a row, or
 * teams less even on tiers than they could be. */
export type HandPickWarning =
  | { kind: "waited"; people: { name: string; waited: number }[]; more: number }
  | { kind: "inARow"; names: string[] }
  | { kind: "uneven"; chosen: [number, number]; even: [number, number] };
