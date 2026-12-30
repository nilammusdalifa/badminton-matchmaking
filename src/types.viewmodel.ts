import type { PauseReason, ResultMode, SkillLevel, TierCheck } from "./types";

/** A match closed "score later" that is still waiting for its score, with the ways to add it. */
export interface ScoreToAddEntry {
  id: string;
  courtName: string;
  t1Names: string;
  t2Names: string;
  /** The match's own mode; "none" matches never wait for a score. */
  resultMode: "score" | "winner";
  /** Score mode: opens the scorekeeper on it. */
  onAddScore: () => void;
  /** Winner mode: record who won. */
  onWinT1: () => void;
  onWinT2: () => void;
}

/** A new player's tier awaiting the umpire, with the actions on it. */
export type TierCheckEntry = TierCheck & {
  /** The tier as shown, "A?". */
  tierText: string;
  onKeep: () => void;
  onSetLevel: (level: SkillLevel) => void;
  /** Moves them to the tier the card proposes (a suggestion, or a watched player up or down). */
  onMoveTo: (level: SkillLevel) => void;
  /** "Not yet" on a suggestion. */
  onNotYet: () => void;
  /** Stops keeping an eye on them. */
  onDoneWatching: () => void;
};

export interface WaitingEntry {
  id: string;
  name: string;
  /** The tier as shown, "A?" while it's still a guess. */
  level: string;
  initials: string;
  skipped: number;
  games: number;
  hasStreak: boolean;
  consec: number;
  /** Whole minutes since they became free to play; null when unknown. */
  waitMin: number | null;
  /** "Host · plays after round 1" while a host is still being held back. */
  note?: string;
  /** In a planned match, locked or a preview: "Up next" for the first, "Then"
   * for any later one. */
  queueTag?: string;
  /** Why they are where they are in the plan (`copy.session.why`); null for a
   * plain wait (nobody below them is planned). */
  reason: string | null;
  /** Tonight's form, for a small tag beside the name (the organizer's view only). */
  watching: boolean;
  /** Missing on a device that cannot change tiers (a remote umpire). */
  onToggleWatch?: () => void;
  onSkip: () => void;
  onPause: () => void;
}

export interface NotInRotationEntry {
  id: string;
  name: string;
  tag: string;
  actionLabel: string;
  onAction: () => void;
}

export interface RecentResultEntry {
  t1Names: string;
  t2Names: string;
  score: string;
  winner: "t1" | "t2" | null;
  resultMode: ResultMode;
  /** Ended early: the score is shown, but it isn't anyone's win or loss. */
  notCounted: boolean;
  /** Closed "score later": no score yet. */
  scorePending: boolean;
}

export interface GamesPlayedRow {
  /** Games played, or "–" for players not checked in. */
  games: string;
  text: string;
  /** Where a single player is right now ("waiting", "left", …); null on a grouped line. */
  status: string | null;
  /** Two or more games behind the busiest player. */
  warn: boolean;
}

export interface PlayerOption {
  id: string;
  name: string;
}

export interface GamesPlayedVM {
  rows: GamesPlayedRow[];
  average: number;
  /** Players 2+ games behind (not counting anyone who left). */
  behind: number;
}

export interface CourtViewModel {
  id: string;
  name: string;
  /** "HH:MM" this court closes, when one was set. */
  closesAt?: string;
  /** Set on an open court too close to its closing time to start a match:
   * no suggestion is offered, and `onKeepOpen` overrides that. */
  closingSoon?: { closesAt: string; onKeepOpen: () => void };
  /** Set on a paused court whose closing time has passed: resuming would only
   * pause it again, so the card offers Keep open (one more match) instead. */
  pastClosing?: { closesAt: string; onKeepOpen: () => void };
  /** Open past its closing window on the organizer's say-so, with one more match to start. */
  keptOpen?: boolean;
  /** This court has been playing longest, and some of its players are already
   * planned: in the next match (a free court is waiting for this one so the
   * groups can mix) or in the match after it ("Then"). */
  playsAgain?: "next" | "afterNext";
  state: "playing" | "scoreNeeded" | "available" | "paused";
  /** Set while a match is running (and the session hasn't ended): start the next one now and keep this one as "score later". */
  onNextMatch?: () => void;
  match?: {
    matchNumber: number;
    elapsed: string;
    t1p1: string;
    t1p2: string;
    t2p1: string;
    t2p2: string;
    s1: number;
    s2: number;
    /** False on a phone that follows the night and has no live points for this match yet: show "In play", not 0–0. */
    pointsKnown: boolean;
    resultMode: ResultMode;
    onEnterScore: () => void;
    onWinT1: () => void;
    onWinT2: () => void;
    onQuickFinish: () => void;
  };
  suggestion?: {
    team1Label: string;
    team2Label: string;
    reason: string;
    /** Starts exactly as shown; otherwise a preview that may change. */
    locked: boolean;
    /** These four just played together: the court waits for this court (its
     * name) to finish so the groups can mix. Starting is still allowed. */
    waitFor?: string;
    onStart: () => void;
    onRegenerate: () => void;
  } | null;
  /** Only meaningful when the court is available and `suggestion` is null —
   * how many eligible players are left for THIS court once earlier courts'
   * own suggestions have already claimed theirs, and how many more are
   * needed to reach four. Lets the empty state say "Need 1 more player"
   * instead of a generic "not enough players". */
  insufficientPlayers?: { eligibleCount: number; missing: number };
  /** Whether "Assign players manually" is worth showing: there are at least 4 players on the night, checked in or
   * not. With fewer there is nobody to assign, and the button only points at an empty list. Missing means yes. */
  canAssign?: boolean;
  /** Present whenever the court is available — lets the organizer assign
   * players by hand instead of accepting/shuffling the auto-suggestion,
   * and still works even when there aren't enough ready players for one. */
  onEdit?: () => void;
  /** Present whenever the court isn't mid-match — pauses it (available) or
   * resumes it (paused). Absent while playing/scoreNeeded, since there's
   * nowhere for that match to go. */
  onTogglePause?: () => void;
}

export interface RankingEntry {
  id: string;
  /** Position in the list; null for a player who hasn't played yet — they aren't ranked. */
  rank: number | null;
  /** 1–3 for a medal, when the player qualifies for one (see buildStandings). */
  medal: 1 | 2 | 3 | null;
  /** Which part of the list: ranked, "not enough games yet" or "not ranked". */
  section: "ranked" | "tooFew" | "notRanked";
  /** Why this row is where it is, when that isn't obvious: how many games it
   * still needs for a rank, or that it is a guest. Shown under the name. */
  note: string | null;
  /** What separates it from a neighbour on the same score, in plain words. Shown only inside the opened row. */
  tieNote: string | null;
  /** Matches needed for a rank right now (see `rankMinGames`). */
  minMatches: number;
  /** Every completed match played, counted or not (what the Session tab's "Fewest matches" shows). */
  matchesPlayed: number;
  /** Two or more matches fewer than the busiest player: the same rule as the Session tab's "behind" count. */
  behind: boolean;
  /** Counts in the rankings (false for a host or guest switched out). */
  inRankings: boolean;
  /** Set for the organizer only: switch this player in or out of the rankings. */
  onToggleCounted: (() => void) | null;
  name: string;
  level: SkillLevel;
  /** The tier as shown, "A?" while it's still a guess. */
  tierText: string;
  initials: string;
  /** Games whose result counts — what the record and the rank are built on. */
  played: number;
  /** The most games anyone ranked has played, for "Played 2 of 5". */
  mostGames: number;
  wins: number;
  losses: number;
  /** The Rankings score, 0–100 (50 = as expected): what the order is built on
   * (see performanceScore). */
  score: number;
  /** Real win rate as a whole percentage (5–0 is 100%), for reading. */
  winPct: number;
  /** Per game, the other team's tier points minus their own (A=3, B=2, C=1, D=0). */
  oppEdge: number;
  /** Smoothed share of points won, as a whole percentage; null when scores aren't recorded. */
  pointsPct: number | null;
  pointsFor: number;
  pointsAgainst: number;
  partnersCount: number;
  diffLabel: string;
  positiveDiff: boolean;
  trendLabel: string;
  trend: number;
  recentForm: number[];
  favPartner: string;
  favPartnerWin: number;
  favPartnerGames: number;
  toughOpp: string;
  toughOppLoss: number;
  toughOppGames: number;
  onSetLevel: (level: SkillLevel) => void;
}

export interface ManagePlayerEntry {
  id: string;
  name: string;
  level: SkillLevel;
  /** The tier as shown, "A?" while it's still a guess. */
  tierText: string;
  statusLabel: string;
  statusTone: "default" | "warning" | "accent";
  /** The state changes that fit where the player is right now. */
  actions: { label: string; onClick: () => void }[];
  isHost: boolean;
  inRankings: boolean;
  /** "3 games" — every game played, counted or not. */
  gamesLabel: string;
  /** False when the change was refused (blank or duplicate name), so the editor stays open. */
  onSave: (name: string, level: SkillLevel, isHost: boolean, inRankings: boolean) => boolean;
  /** Null while the player has games or matches on record. */
  onRemove: (() => void) | null;
}

export interface RequestedPairEntry {
  label: string;
  /** Where the request stands: "In the next match.", or why it waits (resting, others due first, a locked match, a host on standby). */
  status: string;
  /** True when it is waiting, so it can read as a note rather than a promise. */
  waiting: boolean;
  onRemove: () => void;
}

export interface ShareRankingEntry {
  rank: number;
  medal: 1 | 2 | 3 | null;
  name: string;
  initials: string;
  level: SkillLevel;
  wins: number;
  losses: number;
  /** The Rankings score, 0–100 (50 = as expected). */
  score: number;
}

/** The four places a name can go in the edit sheet: Team A's two, then Team B's two. */
/** A planned match the edit sheet can fill itself from. `index` is its place in the plan. */
export interface PlannedChoice {
  index: number;
  kind: "hard" | "lower" | "noD" | null;
  /** The four as "A & B vs C & D". */
  names: string;
  team1: [string, string];
  team2: [string, string];
  /** A player in it is on another court's running match. */
  disabled: boolean;
}

export type EditSlot = "t1A" | "t1B" | "t2A" | "t2B";

export interface EditablePlayerOption {
  id: string;
  name: string;
  /** Their tier as the court card shows it: "B", or "A?" while it is still a guess. */
  tier: string;
  /** On the match this sheet is about to end (Next match): shown after everyone else. */
  finishing?: boolean;
  /** Can't be picked for this match yet, and why ("Playing on Court 2"): shown under "Still playing", disabled. */
  busy?: string;
}

export interface ScorekeeperViewModel {
  open: boolean;
  courtLabel: string;
  t1p1: string;
  t1p2: string;
  t2p1: string;
  t2p2: string;
  t1: number;
  t2: number;
  isGameOver: boolean;
  isLikelyIncomplete: boolean;
  /** A winner but a score no game can end on (25-10 in a game to 21): ask "Check the score". */
  isImpossible: boolean;
  /** Which team could win with the next point. */
  gamePoint: { a: boolean; b: boolean };
  /** This match's own points setting (21 or 30). */
  pointsTo: 21 | 30;
  isEditingCompleted: boolean;
}

export interface MatchLogEntry {
  id: string;
  courtName: string;
  matchNumber: number;
  status: "in_progress" | "completed";
  t1Names: string;
  t2Names: string;
  score: string;
  winner: "t1" | "t2" | null;
  /** True only for a completed match with an equal score — distinguishes a
   * genuine tie from an in-progress match, which also has `winner: null`. */
  isTie: boolean;
  resultMode: ResultMode;
  /** Stopped early and not counted towards anyone's record. */
  notCounted: boolean;
  /** Closed "score later": no score yet. */
  scorePending: boolean;
  /** Still open after the night is over (the umpire ended it, or the schedule passed): it never finished, so it isn't "Live". */
  notFinished?: boolean;
  /** When it started: "20 min ago", or the clock time once the session is over; null when unknown. */
  startedLabel: string | null;
  onEditScore: () => void;
  onDelete: () => void;
  /** A saved "winner only" result: turns it round (the other team won) without deleting the match. */
  onChangeWinner?: () => void;
}

/** A planned match, one per open court: shown as "Up next" or "Then". */
export interface QueueEntry {
  /** Position in the plan. */
  index: number;
  label: string;
  /** The next match: no court is free, so it takes the first court to free.
   * Otherwise an open court's suggestion is next and this one comes after it. */
  next: boolean;
  /** Where the players come from, e.g. "includes Court 1 players (playing longest, 18 min)". */
  detail: string | null;
  team1Label: string;
  team2Label: string;
  reason: string;
  /** Starts exactly as shown; otherwise a preview that may change. */
  locked: boolean;
  onShuffle: () => void;
  /** Only for locked matches. */
  onEdit?: () => void;
}

export interface SessionHealth {
  longestWaitName: string | null;
  longestWaitMatches: number;
  gameSpread: number;
  /** Fewest and most matches played by anyone in the rotation, for "Matches played: 2–7". */
  minPlayed: number;
  maxPlayed: number;
  hasWarning: boolean;
}

export interface EditMatchViewModel {
  open: boolean;
  courtLabel: string;
  editablePlayers: EditablePlayerOption[];
  t1A: string;
  t1B: string;
  t2A: string;
  t2B: string;
  onAutoFill: () => void;
}

export interface SetupViewModel {
  open: boolean;
  step: 0 | 1 | 2 | 3;
  stepLabel: number;
  progressWidth: string;
  name: string;
  schedule: string;
  /** What the name box shows while empty: last session's name, which is what an empty box gets, or the example. */
  namePlaceholder: string;
  reviewName: string;
  reviewSchedule: string;
  canBack: boolean;
  isLast: boolean;
}

export interface ConfirmViewModel {
  open: boolean;
  title: string;
  body: string;
  actionLabel: string;
  /** The way out: "Cancel" beside "Delete", "Go back" elsewhere. */
  cancelLabel: string;
}

export type { PauseReason };

/** A checked-in player whose tier is still a guess, on the Confirm tiers card. */
export interface ConfirmTierEntry {
  id: string;
  name: string;
  /** The tier listed now. */
  level: SkillLevel;
  /** One tap on a tier: confirms it, whether it is the one listed or another. */
  onSet: (level: SkillLevel) => void;
}
