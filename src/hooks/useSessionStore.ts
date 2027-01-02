import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MATCHES_INIT, PAUSE_LABELS, PLAYERS_INIT } from "../data/seed";
import { auth, database, firebaseConfigured } from "../lib/firebase";
import { claimUmpireAccess, fetchSessionLabel, subscribeToConnection } from "../lib/firebaseSync";
import { useConnectionStatus } from "./useConnectionStatus";
import { useLivePoints } from "./useLivePoints";
import { newSessionId } from "../lib/sessionId";
import { withHeldPoints } from "../lib/livePoints";
import { load, loadIdentity, loadUmpireSession, parsePersisted, save, saveIdentity, saveUmpireSession, STORAGE_KEY, withoutLocalFields, type PersistedState } from "../lib/persistence";
import { useLiveSync } from "./useLiveSync";
import { problemText, useLibrary } from "./useLibrary";
import { useBackup } from "./useBackup";
import { useCosts } from "./useCosts";
import { useOutbox } from "./useOutbox";
import { useAccount } from "./useAccount";
import { loadCohostMeta, saveCohostMeta } from "../lib/cohostMeta";
import { claimCohostSeat, claimCurrentSession, readSessionGroup } from "../lib/groupAccess";
import { openApp, openWatch } from "../lib/navigateApp";
import { isGoogleUser } from "../lib/accountFirebase";
import { loadAccountMeta } from "../lib/accountMeta";
import { DELETED_KEEP_MS, recentlyDeleted, restoreDeleted } from "../lib/accountSync";
import { addPastSession, addRegular, archiveRegular, deletePastSession, deleteRegular, pastSessionsByDate, findRegular, findRegularByName, mergeRegulars, newId, normalizeName, regularsByRecency, tidyName, updateRegular, type PastSession, type Regular } from "../lib/library";
import { blankDetails, calculateCosts, moveNightCosts, nightPeople, type CostBook, type CostDetails, type CostMode, type CostNight, type CostPerson, type NightCosts } from "../lib/costs";
import { nightMatchCount, nightPlayerCount, nightPlayers, nightScores, nightStandings, nightWinners, snapshotNight } from "../lib/pastSession";
import { endNightState, enqueueOutbox, finalCopy } from "../lib/sessionSwitch";
import { generateSessionPin, needsPinUpgrade } from "../lib/pin";
import {
  applyLiveScore,
  liveReasons,
  applyAfterMatch,
  applyMatchStart,
  backFromLeft,
  canUndoLeave,
  leavePlayer as leavePlayerFn,
  nextMatchNumber,
  pickSummary,
  restoreRequests,
  takeRequests,
  requestStatus,
  isSkipping,
  holdOthers,
  startsAtSameMoment,
  buildCounterSnapshot,
  cancelMatchPlayers,
  canRemovePlayer,
  courtSuggestions,
  dropStarted,
  planQueue,
  courtsDueToPause,
  fewPlayersHint,
  formatElapsed,
  canQuickFinish,
  restPlayer,
  backFromRest,
  quickFinishTooSoon,
  canStartOnCourt,
  matchElapsedSeconds,
  initialsFor,
  isCourtClosingSoon,
  isCourtKeptOpen,
  isCourtPastClosing,
  balanceNoteFor,
  isFirstRun,
  mostlyNew,
  keepCourtOpen,
  isOverTarget,
  scoreCheck,
  gamePointFor,
  pointsToOf,
  type PointsTo,
  lockableWaiting,
  lockedCount,
  openCourts,
  isPlaying as isPlayingFn,
  liveScoreFor,
  makeBlankPlayer,
  nameTaken,
  photoReminderMinutes,
  scheduleEndTime,
  scheduleEnded,
  lastActivityMs,
  matchStartedAt,
  rankMinGames,
  mostMatchesPlayed,
  isBehind,
  tieBreakReason,
  courtCloseReminders,
  parseClockTime,
  playerPriority,
  pickIntoSlots,
  endRunningMatch,
  nextMatchAllowed,
  pickerOptions,
  busyForPlanned,
  plannedChoices,
  finishingPlayers,
  finishMatch,
  pendingScores,
  scoreWinnerLater,
  buildGamesPlayed,
  buildHighlights,
  buildStandings,
  scoreLabel,
  joinRotation,
  handPickWarnings,
  changeTier,
  countedMatchesOf,
  tierLabel,
  buildTierChecks,
  pointsShare,
  readyPool as readyPoolFn,
  recomputePlayerStats,
  resetPlayersForNewSession,
  resumeCourt,
  teamNames,
  withListDefaults,
} from "../lib/session";
import { formatAgo, formatDate, formatDateShort, parseRp } from "../lib/locale";
import { shareOrCopy, shareOrCopyText } from "../lib/shareLink";
import { buildCostMessage } from "../lib/costMessage";
import { afterRally, serverOf, startServe, swapReceiversInSteps, type ServeState, type Team } from "../lib/serve";
import { copy } from "../lib/copy";
import { effectiveHardEvery, hardEveryOf, type HardEvery } from "../lib/hardGames";
import { queueReasons } from "../lib/queueReasons";
import { SHARE_CARD_W } from "../lib/shareCard";
import { prepareSharePhoto } from "../lib/sharePhoto";
import type { Court, HandPick, MadeBy, Match, PauseReason, Player, QueueItem, ResultMode, SkillLevel, Suggestion, Tab } from "../types";
import type {
  CourtViewModel,
  EditablePlayerOption,
  EditSlot,
  GamesPlayedVM,
  ScoreToAddEntry,
  QueueEntry,
  ManagePlayerEntry,
  MatchLogEntry,
  NotInRotationEntry,
  PlayerOption,
  RankingEntry,
  RecentResultEntry,
  RequestedPairEntry,
  SessionHealth,
  ShareRankingEntry,
  WaitingEntry,
  TierCheckEntry,
  ConfirmTierEntry,
} from "../types.viewmodel";

/** The live night as it was when New Session emptied the screen for the new one. While the wizard is open this is still
 * the night that is saved on the phone and sent to its link (see `nightState`), so closing the wizard, or a reload, brings
 * it back with its old link. */
interface SetupBackup {
  players: Player[];
  matches: Match[];
  courts: Court[];
  completedCount: number;
  sessionName: string;
  sessionSchedule: string;
  sessionEnded: boolean;
  sessionResultMode: ResultMode;
  requestedPairs: [string, string][];
  queue: QueueItem[];
  photoReminderShown: boolean;
}

interface AppState {
  activeTab: Tab;
  players: Player[];
  matches: Match[];
  courts: Court[];
  suggestSeed: Record<string, number>;
  tick: number;
  completedCount: number;
  totalEstimate: number;
  sessionName: string;
  sessionSchedule: string;
  sessionEnded: boolean;
  sessionResultMode: ResultMode;
  photoReminderShown: boolean;
  /** The locked part of the plan (see `planQueue`, `lockedCount`): the next
   * matches, started exactly as shown. Empty while the plan is only a preview. */
  queue: QueueItem[];
  /** "Lock planned matches" in Manage. */
  planAhead: boolean;
  /** "Hard games" in Manage: an A/B player who has carried a C or D partner twice may get an all-A/B match, and a C who has carried a D twice a match with no D. */
  hardGames: boolean;
  /** How often a hard game (and a lower game) is due: 1, 2 or 3 (read with `hardEveryOf`, which turns anything else into 2). */
  hardEvery: number;
  /** Games to 21 or 30 (read with `pointsToOf`). Kept when a new session starts, so it starts with the last choice. */
  pointsTo: number;
  /** Which queue position the manual-assign dialog is editing, instead of a court. */
  editQueueIndex: number | null;
  scorekeeperMatchId: string | null;
  scorekeeperT1: number;
  scorekeeperT2: number;
  /** Who serves in the open scorekeeper; null until the umpire picks the first server. */
  scorekeeperServe: ServeState | null;
  /** Every score the sheet has shown, with who served at it, for Undo. */
  scorekeeperHistory: ScorekeeperStep[];
  editCourtId: string | null;
  editT1A: string;
  editT1B: string;
  editT2A: string;
  editT2B: string;
  /** The teams the edit sheet opened with or last auto-filled: the app's pick the
   * warnings compare a hand change against. Null when it opened empty. Local only. */
  editBaseline: HandPick | null;
  /** The sheet is for Next match: starting it ends this match, still running on `editCourtId` (kept as "score later"). Null otherwise. */
  editEndsMatchId: string | null;
  setupOpen: boolean;
  setupStep: 0 | 1 | 2 | 3;
  setupName: string;
  setupSchedule: string;
  setupResultMode: ResultMode;
  setupPointsTo: number;
  setupBackup: SetupBackup | null;
  newPlayerName: string;
  newPlayerLevel: SkillLevel;
  toastMsg: string | null;
  /** What "Undo" on the pop-up message puts back: a one-tap result (see quickWin) and the four players as they were. */
  undoWin: UndoWin | null;
  confirmAction: "end" | "reset" | "deleteMatch" | null;
  pendingDeleteMatchId: string | null;
  requestedPairs: [string, string][];
  requestA: string;
  requestB: string;
  shareRankingsOpen: boolean;
  /** The list of players whose tier is a guess (Review on the Confirm tiers row) is open. */
  tiersReviewOpen: boolean;
  /** The live link of a session just started, shown with a copy button because the old link no longer follows new nights. */
  newLinkUrl: string | null;
  /** This device's own identity for live sharing — stable across refreshes
   * (see LocalSessionIdentity), never overwritten by remote data. */
  sessionId: string;
  sessionPin: string;
}

const MAX_COURTS = 6;

/** How far html2canvas paints text below where the browser puts it, as a share of the font size. */
const EXPORT_TEXT_LIFT = 0.4;

function initialState(): AppState {
  const identity = loadIdentity() ?? { sessionId: newSessionId(), sessionPin: generateSessionPin() };
  saveIdentity(identity);
  return {
    activeTab: "session",
    sessionId: identity.sessionId,
    sessionPin: identity.sessionPin,
    players: PLAYERS_INIT,
    matches: MATCHES_INIT,
    courts: [],
    suggestSeed: {},
    tick: 0,
    completedCount: 0,
    totalEstimate: 0,
    sessionName: copy.defaultSessionName,
    sessionSchedule: "",
    sessionEnded: false,
    sessionResultMode: "score",
    photoReminderShown: false,
    queue: [],
    planAhead: true,
    hardGames: true,
    hardEvery: 2,
    pointsTo: 21,
    editQueueIndex: null,
    scorekeeperMatchId: null,
    scorekeeperT1: 0,
    scorekeeperT2: 0,
    scorekeeperServe: null,
    scorekeeperHistory: [],
    editCourtId: null,
    editT1A: "",
    editT1B: "",
    editT2A: "",
    editT2B: "",
    editBaseline: null,
    editEndsMatchId: null,
    setupOpen: false,
    setupStep: 0,
    setupName: "",
    setupSchedule: "",
    setupResultMode: "score",
    setupPointsTo: 21,
    setupBackup: null,
    newPlayerName: "",
    newPlayerLevel: "B",
    toastMsg: null,
    undoWin: null,
    confirmAction: null,
    pendingDeleteMatchId: null,
    requestedPairs: [],
    requestA: "",
    requestB: "",
    shareRankingsOpen: false,
    tiersReviewOpen: false,
    newLinkUrl: null,
  };
}

/** How long a cohost whose seat was taken away has to read the message before the phone moves to watching. */
const SEAT_LOST_REDIRECT_MS = 3000;

/** What a night is when nothing is on it yet: a phone that joins the group's night starts from this and takes what is on the link. */
const BLANK_NIGHT = {
  players: [] as Player[],
  matches: [] as Match[],
  courts: [] as Court[],
  completedCount: 0,
  sessionName: copy.defaultSessionName,
  sessionSchedule: "",
  sessionEnded: false,
  sessionResultMode: "score" as ResultMode,
  requestedPairs: [] as [string, string][],
  queue: [] as QueueItem[],
  photoReminderShown: false,
};

/** The link people open to watch a session live. */
function shareLinkFor(sessionId: string): string {
  return `${window.location.origin}${window.location.pathname}?view=${sessionId}`;
}

/** The night a phone saves and sends: the one on screen, or while the New session wizard is open the one it put away. */
function nightState(s: AppState): AppState {
  return s.setupBackup ? { ...s, ...s.setupBackup } : s;
}

/** The shared copy of a night, as it is saved and sent. */
/** How long Undo stays on the saved-result message. */
const UNDO_WINDOW_MS = 6000;
interface UndoWin {
  matchId: string;
  before: Player[];
}

function persistedOf(s: AppState): PersistedState {
  return {
    players: s.players,
    matches: s.matches,
    courts: s.courts,
    completedCount: s.completedCount,
    totalEstimate: s.totalEstimate,
    sessionName: s.sessionName,
    sessionSchedule: s.sessionSchedule,
    sessionEnded: s.sessionEnded,
    sessionResultMode: s.sessionResultMode,
    requestedPairs: s.requestedPairs,
    photoReminderShown: s.photoReminderShown,
    queue: s.queue,
    planAhead: s.planAhead,
    hardGames: s.hardGames,
    hardEvery: s.hardEvery,
    pointsTo: s.pointsTo,
  };
}

/** A copy that arrived from the server (or another tab) put on screen. While the wizard is open it belongs to the night
 * that was put away, not to the new night being set up, so it goes there and the draft is left as it is. */
/** `holdPoints`: the copy comes from the database, whose points for a match being played are only whatever was there
 * when it was last saved. This phone's own points for it stay (see `withHeldPoints`). Off for a copy another tab of
 * this phone saved: that one is this phone's own, and newer. */
function withSharedCopy(s: AppState, next: PersistedState, holdPoints = true): AppState {
  const fresh = withListDefaults(withoutLocalFields(next));
  const shared = holdPoints ? { ...fresh, matches: withHeldPoints(fresh.matches, s.setupBackup ? s.setupBackup.matches : s.matches) } : fresh;
  if (!s.setupBackup) return { ...s, ...shared };
  const { players, matches, courts, completedCount, sessionName, sessionSchedule, sessionEnded, sessionResultMode, requestedPairs, queue, photoReminderShown, ...settings } = shared;
  return { ...s, ...settings, setupBackup: { players, matches, courts, completedCount, sessionName, sessionSchedule, sessionEnded, sessionResultMode, requestedPairs, queue, photoReminderShown } };
}

/** `picked`: the umpire picked the server at this score (see swapReceiversInSteps). */
type ScorekeeperStep = { t1: number; t2: number; serve?: ServeState; picked?: true };
/** A history entry without a `serve` key when the server isn't known. */
const skStep = (t1: number, t2: number, serve: ServeState | null): ScorekeeperStep => (serve ? { t1, t2, serve } : { t1, t2 });

/** A fresh skip (or none): not waiting on any match yet. */
const clearSkip = (p: Player): Player => {
  const next = { ...p };
  delete next.skipUntil;
  return next;
};

/** The name a new night gets: the one typed in, else last session's (the night put away while the wizard is open),
 * else "New session". Spaces alone count as nothing typed. */
function newNightName(s: { setupName: string; sessionName: string; setupBackup: { sessionName: string } | null }): string {
  const typed = s.setupName.trim();
  if (typed) return typed;
  const last = s.setupBackup?.sessionName.trim();
  return last && last !== copy.defaultSessionName ? last : s.sessionName;
}

/** What the rankings picture of a past night is made of, or null when it can't be made (a summary-only night, one with
 * no results, or one where nobody has a counted match). Only players with a counted match are listed, as on tonight's
 * picture; their scores are the ones saved with the night, or worked out from its matches for an older night. */
function pastShareOf(n: PastSession) {
  if (n.kind !== "full" || n.resultMode === "none") return null;
  const standings = nightStandings(n);
  const scores = nightScores(n);
  // only people with a counted match: a match finished with "Don't count result" gives no score, and someone with only
  // such a match is left off, as on tonight's picture
  const listed = standings.rows.filter((r) => r.player.rankGames > 0 && r.section !== "notRanked" && scores.has(r.player.id));
  if (listed.length === 0) return null;
  const top: ShareRankingEntry[] = listed.map((r, i) => ({
    rank: i + 1,
    medal: r.medal,
    name: r.player.name,
    initials: initialsFor(r.player.name),
    level: r.player.level,
    wins: r.player.wins,
    losses: r.player.losses,
    score: scores.get(r.player.id) as number,
  }));
  return {
    top,
    highlights: buildHighlights(nightPlayers(n), n.resultMode),
    early: standings.early,
    sessionName: n.name,
    sessionSchedule: n.schedule,
    playersCount: n.players.length,
    matchesCompleted: nightMatchCount(n),
    dateMs: n.endedAt,
  };
}

export function useSessionStore() {
  const [state, setState] = useState<AppState>(() => {
    const persisted = load();
    if (!persisted) return initialState();
    const base = initialState();
    // the night is saved together with the link it belongs to, so the two always agree, even if the app was closed
    // right when a new session moved to a new link
    const sessionId = typeof persisted.sessionId === "string" && persisted.sessionId ? persisted.sessionId : base.sessionId;
    if (sessionId !== base.sessionId) saveIdentity({ sessionId, sessionPin: base.sessionPin });
    // the old summary list is not part of the session any more (see `PersistedState.history`)
    return { ...base, ...withoutLocalFields(persisted), sessionId };
  });
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const shareCardRef = useRef<HTMLDivElement | null>(null);
  // The picture card sits in a window that is fetched when first opened, so it can appear a moment after the window
  // is asked for. `shareCardReady` says when it is there, so the image is made then and not before (see below).
  const [shareCardReady, setShareCardReady] = useState(false);
  const setShareCard = useCallback((node: HTMLDivElement | null) => {
    shareCardRef.current = node;
    setShareCardReady(node !== null);
  }, []);

  // ---- live sharing (Firebase) ------------------------------------------
  // `?view=<sessionId>` in the URL means this load is someone joining a
  // *shared* session (Player or Umpire), not opening their own — read once,
  // stable for the life of this mount.
  const [viewSessionId] = useState<string | null>(() => new URLSearchParams(window.location.search).get("view"));
  const isRemoteMode = viewSessionId !== null;
  // An umpire who already claimed access for this session on this device
  // (see saveUmpireSession) skips the gate on reload instead of spending
  // another PIN try; the database rules still decide whether edits land.
  const [remoteRole, setRemoteRole] = useState<"player" | "umpire" | null>(() => (viewSessionId !== null && loadUmpireSession(viewSessionId) ? "umpire" : null));
  const [remoteRoleStep, setRemoteRoleStep] = useState<"choose" | "pin">("choose");
  const [remotePinError, setRemotePinError] = useState("");
  const [remoteChecking, setRemoteChecking] = useState(false);
  const [remoteSessionLabel, setRemoteSessionLabel] = useState<{ name: string; schedule: string } | null>(null);

  // A message belongs to one thing: a newer message, or the time running out, takes its Undo away with it.
  const showToast = useCallback((msg: string, durationMs = 2400, undo?: UndoWin) => {
    clearTimeout(toastTimer.current);
    setState((s) => ({ ...s, toastMsg: msg, undoWin: undo ?? null }));
    toastTimer.current = setTimeout(() => setState((s) => ({ ...s, toastMsg: null, undoWin: null })), durationMs);
  }, []);

  // The phone's own library (regulars and past sessions): never part of the live session or sent to Firebase.
  // A device that only watches or scores someone else's session has none.
  const lib = useLibrary(!isRemoteMode);
  const updateLibrary = lib.update;
  const libraryRef = lib.libraryRef;
  // the latest state, for actions that must read it outside a state update
  const stateRef = useRef(state);
  stateRef.current = state;
  // set when another tab of the app has moved the phone to a new link (see the storage listener below)
  const frozenRef = useRef(false);

  // The owner took this phone's cohost seat away: from that moment it can't change anything (the database refuses it anyway)
  const [seatLost, setSeatLost] = useState(false);
  // Group mode: the night this phone is on is the group's current one, which the other phone can change. These keep a
  // start of this phone's own from being mistaken for the other phone's (see the follow effect below).
  const expectedCurrentRef = useRef<string | null>(null);
  const adoptingRef = useRef<string | null>(null);
  const startingRef = useRef(false);
  // The phone became a different sign-in (the account's, or a new anonymous one after signing out): the live link it had was
  // started by the old one and is no longer its to write, so tonight carries on under a new link.
  // The costs hook needs the account (who this phone is), and the account's callbacks need the costs: this joins them.
  const costsApi = useRef<{ update: (change: (book: CostBook) => CostBook) => void; drop: (nightIds: string[]) => void; clear: () => void } | null>(null);
  const rekeyLiveLink = useCallback(() => {
    const s = stateRef.current;
    if (isFirstRun(s.players.length, s.courts.length)) return;
    const sessionId = newSessionId();
    // the night carries on under a new link, and its costs go with it
    costsApi.current?.update((book) => moveNightCosts(book, "n" + s.sessionId, "n" + sessionId, Date.now()));
    saveIdentity({ sessionId, sessionPin: s.sessionPin });
    setState((cur) => ({ ...cur, sessionId, newLinkUrl: shareLinkFor(sessionId) }));
    showToast(copy.account.linkChanged, 5000);
  }, [showToast]);

  // The owner's account: signing in with Google, and keeping regulars and past sessions the same on every phone.
  const account = useAccount({
    enabled: !isRemoteMode,
    library: lib.library,
    libraryRef: lib.libraryRef,
    update: lib.update,
    drop: (ids) => {
      lib.drop(ids);
      costsApi.current?.drop(ids.sessions); // a night that is gone for good takes its costs with it
    },
    clear: () => {
      lib.clear();
      costsApi.current?.clear();
    },
    setAside: lib.setAside,
    giveBack: lib.giveBack,
    keepIds: () => new Set(stateRef.current.players.map((p) => p.id)),
    hasLiveNight: () => !isFirstRun(stateRef.current.players.length, stateRef.current.courts.length),
    onIdentityChanged: rekeyLiveLink,
    onSeatLost: () => {
      setSeatLost(true);
      showToast(copy.cohost.seatLostToast, 5000);
      // The night on this phone is only a copy of the group's. Keeping it would make the phone look like it runs a night of its
      // own, so after a moment to read the message it forgets the copy and opens the group's night to watch.
      const watching = stateRef.current.sessionId;
      setTimeout(() => {
        try {
          localStorage.removeItem(STORAGE_KEY);
          localStorage.removeItem("smashmatch.identity.v1");
        } catch {
          // storage unavailable: nothing was kept to forget
        }
        frozenRef.current = true;
        openWatch(watching);
      }, SEAT_LOST_REDIRECT_MS);
    },
  });
  const groupRole = account.role;
  // a phone in a group that has no night of its own yet only takes the night on the link, and never sends an empty one
  const adoptOnly = !isRemoteMode && groupRole !== null && isFirstRun(state.players.length, state.courts.length);

  // Saving to and listening to the shared copy lives in useLiveSync; the store
  // only says how a synced copy reaches the screen.
  // Whether this phone can reach live sharing: shown as "Offline" in the header, with a line under it.
  const connection = useConnectionStatus(subscribeToConnection);
  const { authReady, remoteConnected, remoteMissing, sendLatest, takeSyncBase, onUmpireClaimed } = useLiveSync({
    sessionId: state.sessionId,
    sessionPin: state.sessionPin,
    groupId: account.groupId,
    adoptOnly,
    // a first open has no night yet: nothing goes to the database until set-up is finished
    setUpDone: state.setupBackup !== null || !isFirstRun(state.players.length, state.courts.length), // (a night put away for the New session wizard is still a night)
    viewSessionId,
    remoteRole,
    showServerCopy: (next) =>
      setState((s) => {
        if (s.setupBackup) return withSharedCopy(s, next);
        const incoming = withListDefaults(withoutLocalFields(next));
        // points of a match being played are not taken from a copy: they come live (see useLivePoints)
        const merged = { ...s, ...incoming, matches: withHeldPoints(incoming.matches, s.matches) };
        // A scorekeeper sheet left open on a match another device just changed
        // must show the merged points — otherwise its next +1 or Undo would
        // write the old ones back over them.
        const live = liveScoreFor(merged.matches, s.scorekeeperMatchId);
        if (live && (live.s1 !== s.scorekeeperT1 || live.s2 !== s.scorekeeperT2)) {
          const serve = merged.matches.find((m) => m.id === s.scorekeeperMatchId)?.serve ?? null;
          return { ...merged, scorekeeperT1: live.s1, scorekeeperT2: live.s2, scorekeeperServe: serve, scorekeeperHistory: [skStep(live.s1, live.s2, serve)] };
        }
        return merged;
      }),
    showSavedCopy: (next) => setState((s) => withSharedCopy(s, next)),
    showToast,
    onUmpireDropped: () => {
      setRemoteRole(null);
      setRemoteRoleStep("pin");
      setRemotePinError(copy.gate.pinChanged);
    },
  });

  // Live points: the running score of a match travels on its own path, apart from the session copy. The phone that scores
  // sends it, every phone reads it, and a viewer shows "In play" until there are points to show.
  const applyRemotePoints = useCallback((matchId: string, p: { s1: number; s2: number }) => {
    setState((s) => {
      const m = s.matches.find((x) => x.id === matchId);
      if (!m || m.status !== "in_progress" || (m.s1 === p.s1 && m.s2 === p.s2)) return s;
      const next = { ...s, matches: applyLiveScore(s.matches, matchId, p.s1, p.s2, null) };
      // an open scorekeeper sheet on that match shows the new points; who serves can't be worked out across a jump, so it asks again
      if (s.scorekeeperMatchId !== matchId) return next;
      return { ...next, scorekeeperT1: p.s1, scorekeeperT2: p.s2, scorekeeperServe: null, scorekeeperHistory: [skStep(p.s1, p.s2, null)] };
    });
  }, []);
  const { liveIds } = useLivePoints({
    sessionId: isRemoteMode ? (remoteRole ? viewSessionId : null) : state.sessionId,
    enabled: firebaseConfigured && authReady && !adoptOnly,
    canWrite: isRemoteMode ? remoteRole === "umpire" : !seatLost,
    // while the New session wizard is open, the night that is still running is the one put away
    matches: state.setupBackup ? state.setupBackup.matches : state.matches,
    onRemotePoints: applyRemotePoints,
  });

  // Final copies of nights that moved to a new link, waiting to reach their old link
  const sendOutbox = useOutbox(!isRemoteMode, authReady);

  // Name the session on the join screen: one read on mount, before a role is
  // chosen. Public data, so it doesn't wait for auth. Any failure leaves the
  // label null and the screen on its generic "Join session" title.
  useEffect(() => {
    if (!isRemoteMode || !viewSessionId) return;
    let cancelled = false;
    fetchSessionLabel(viewSessionId).then((label) => {
      if (!cancelled) setRemoteSessionLabel(label);
    });
    return () => {
      cancelled = true;
    };
  }, [isRemoteMode, viewSessionId]);

  const chooseRemoteRole = useCallback((role: "player" | "umpire") => {
    if (role === "player") {
      setRemoteRole("player");
      return;
    }
    setRemoteRoleStep("pin");
  }, []);
  // once is enough: the page is on its way to the app
  const openedAppRef = useRef(false);
  const openAppOnce = useCallback(() => {
    if (openedAppRef.current) return;
    openedAppRef.current = true;
    openApp();
  }, []);
  const submitUmpirePin = useCallback(
    async (pin: string) => {
      if (!viewSessionId) return;
      setRemoteChecking(true);
      setRemotePinError("");
      const entered = pin.trim();
      const uid = auth?.currentUser?.uid;
      // A link made by a group has the group's cohost PIN (one seat, the same every night); an older link has its own PIN.
      const groupId = database && uid ? await readSessionGroup(database, viewSessionId) : null;
      if (groupId && database && uid) {
        const result = await claimCohostSeat(database, groupId, uid, entered);
        setRemoteChecking(false);
        if (result === "ok") {
          // remembered, so later nights open without the PIN; the app itself runs the night from here
          saveCohostMeta({ groupId, uid });
          openAppOnce();
        } else if (result === "taken") setRemotePinError(copy.gate.hasCohost);
        else if (result === "unavailable") setRemotePinError(copy.gate.syncUnavailable);
        else if (result === "locked") setRemotePinError(copy.gate.locked);
        else setRemotePinError(copy.gate.wrongPin);
        return;
      }
      const result = await claimUmpireAccess(viewSessionId, entered);
      setRemoteChecking(false);
      if (result === "ok") {
        saveUmpireSession(viewSessionId);
        onUmpireClaimed();
        setRemoteRole("umpire");
      }
      else if (result === "unavailable") setRemotePinError(copy.gate.syncUnavailable);
      else if (result === "locked") setRemotePinError(copy.gate.locked);
      else setRemotePinError(copy.gate.wrongPin);
    },
    [viewSessionId, onUmpireClaimed, openAppOnce],
  );
  // The owner or the cohost of the group that made this link opens it from the app, not from the watching screen.
  useEffect(() => {
    if (!isRemoteMode || !viewSessionId || !authReady || !database) return;
    const cohost = loadCohostMeta();
    const owner = loadAccountMeta();
    if (!cohost && !owner?.groupId) return;
    let cancelled = false;
    void readSessionGroup(database, viewSessionId).then((gid) => {
      if (cancelled || !gid) return;
      const uid = auth?.currentUser?.uid;
      const isCohost = !!cohost && cohost.groupId === gid && cohost.uid === uid;
      const isOwner = !!owner && owner.groupId === gid && owner.uid === uid && isGoogleUser(auth?.currentUser ?? null);
      if (isCohost || isOwner) openAppOnce();
    });
    return () => {
      cancelled = true;
    };
  }, [isRemoteMode, viewSessionId, authReady, openAppOnce]);
  const backToRoleChoice = useCallback(() => {
    setRemoteRoleStep("choose");
    setRemotePinError("");
  }, []);


  // Live match clock: a single shared ticker avoids one interval per court.
  useEffect(() => {
    const id = setInterval(() => setState((s) => ({ ...s, tick: s.tick + 1 })), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // A sheet (score, edit match, confirm, set-up, share) covers the screen. A message still on screen when one opens
  // is cleared, so it can't sit over the sheet's text; a message made while one is open shows above it (see Toast).
  const sheetOpen =
    state.confirmAction !== null ||
    state.scorekeeperMatchId !== null ||
    state.editCourtId !== null ||
    state.editQueueIndex !== null ||
    state.setupOpen ||
    state.shareRankingsOpen ||
    state.tiersReviewOpen;
  const sheetWasOpenRef = useRef(sheetOpen);
  useEffect(() => {
    if (sheetOpen && !sheetWasOpenRef.current) {
      clearTimeout(toastTimer.current);
      setState((s) => (s.toastMsg === null ? s : { ...s, toastMsg: null, undoWin: null }));
    }
    sheetWasOpenRef.current = sheetOpen;
  }, [sheetOpen]);

  // A tab, or the results screen, opens at the top: the page keeps one scroll position for every screen, so without
  // this Rankings opens where Manage was left, and the results open past the winners.
  const lastScreenRef = useRef(`${state.activeTab}|${state.sessionEnded}`);
  useEffect(() => {
    const screen = `${state.activeTab}|${state.sessionEnded}`;
    if (screen === lastScreenRef.current) return;
    lastScreenRef.current = screen;
    window.scrollTo(0, 0);
  }, [state.activeTab, state.sessionEnded]);

  // First load with nothing set up yet (no courts) — open the New Session
  // wizard automatically instead of leaving the organizer on a blank screen.
  // Runs once on mount; closing it without finishing won't reopen it until
  // the next full page load.
  useEffect(() => {
    if (isRemoteMode) return; // joining someone else's session — never assume it needs first-time setup
    if (loadCohostMeta()) return; // a cohost's phone takes the group's night; it has none of its own to set up
    setState((s) => (isFirstRun(s.players.length, s.courts.length) ? { ...s, setupOpen: true, setupStep: 0 } : s));
  }, [isRemoteMode]);

  // Persist everything that must survive a refresh/crash — never the
  // transient modal/wizard/toast fields, so a reload always closes any open
  // dialog but never loses the roster, scores, or match history.
  //
  // In remote mode this device isn't the session's owner, so nothing gets
  // saved to its own localStorage — a Player never writes at all (its own
  // pushes would be rejected by the security rules anyway, see
  // database.rules.json), and an Umpire mirrors straight back to the same
  // Firebase session it's editing instead.
  useEffect(() => {
    // another tab moved this phone to a new link: this tab is out of date and must not save or send anything
    if (frozenRef.current) return;
    const s = stateRef.current;
    // while the New session wizard is open, what is saved and sent is still the night it put away
    const persisted = persistedOf(nightState(s));
    // The phone's own save also carries the link and, until the library holds it, the old summary list; neither is sent to Firebase.
    if (!isRemoteMode) save({ ...persisted, sessionId: s.sessionId, ...(lib.legacyHistoryPending ? { history: lib.legacyHistoryPending } : {}) });
    sendLatest(persisted, s.sessionId);
    // the fields that make up a night (and the wizard's backup of one), not the whole state: the clock ticks every second
  }, [
    isRemoteMode,
    sendLatest,
    remoteRole,
    state.sessionId,
    state.setupBackup,
    state.players,
    state.matches,
    state.courts,
    state.completedCount,
    state.totalEstimate,
    state.sessionName,
    state.sessionSchedule,
    state.sessionEnded,
    state.sessionResultMode,
    state.requestedPairs,
    state.photoReminderShown,
    lib.legacyHistoryPending,
    state.queue,
    state.planAhead,
    state.hardGames,
    state.hardEvery,
    state.pointsTo,
  ]);

  // The app open in two tabs on this device: when the other tab saves, adopt
  // what it saved, so this tab's next save builds on it instead of silently
  // overwriting it. The browser fires `storage` only in the tabs that didn't
  // write. This tab's on-screen bits (open sheets, typed names) stay as they
  // are. Sending it to Firebase again is harmless: the save is merged.
  useEffect(() => {
    if (isRemoteMode) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      const persisted = parsePersisted(e.newValue);
      if (!persisted) return;
      // The other tab started a new session, so the night now saved belongs to another link. Nothing of this tab may be
      // saved or sent from here on: it would put the old night on the new link, or the new night on the old one. Reload
      // to start from what is saved.
      if (persisted.sessionId && persisted.sessionId !== stateRef.current.sessionId) {
        frozenRef.current = true;
        try {
          window.location.reload();
        } catch {
          // a page that can't reload stays frozen
        }
        return;
      }
      setState((s) => withSharedCopy(s, persisted, false));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [isRemoteMode]);

  // Rankings/matchmaking always read this instead of state.players directly —
  // games/wins/losses/diff/trend/favPartner/toughOpp/perf are derived fresh
  // from completed matches every render rather than incrementally mutated, so
  // correcting or deleting a match can never leave a stale running total behind.
  // the saved setting, read safely: a value from an older session or a bad one means every 2nd round
  const hardEvery = hardEveryOf(state.hardEvery);
  const livePlayers = useMemo(() => recomputePlayerStats(state.players, state.matches), [state.players, state.matches]);

  const getPlayer = useCallback((id: string) => state.players.find((p) => p.id === id), [state.players]);


  // "Take a group photo" nudge for the last 30 minutes of the schedule. It's
  // derived from the clock each second (no stored state to fall out of sync)
  // and shown as a banner until dismissed — a passing toast is easy to miss
  // with a racket in hand. Only for devices that run the session.
  const photoMinutesLeft = photoReminderMinutes(state.sessionSchedule, new Date());
  const dismissPhotoReminder = useCallback(() => setState((s) => ({ ...s, photoReminderShown: true })), []);

  // Closing-time handling only runs on devices that run the session.
  const runsSession = !isRemoteMode || remoteRole === "umpire";
  // Who may change the setup (roster, tiers, courts, regulars, past sessions, starting, ending and erasing sessions): the
  // phones that run the night, which are the owner's and the cohost's. Someone watching a link, or scoring an old link with its
  // own PIN, can't; a cohost whose seat was taken away can't from that moment. Only the owner (and an owner not yet signed
  // in) manages who the cohost is, the PIN and the saved data.
  const canSetup = !isRemoteMode && !seatLost;
  const canManageAccess = canSetup && groupRole !== "cohost";

  // The costs of the nights: only on the phones that run the night (the owner's and the permanent host's), kept apart from
  // the night, the library and the live link.
  const costs = useCosts({ enabled: canSetup, role: groupRole, groupId: account.groupId, uidKnown: account.uidKnown, connected: account.connected, regulars: lib.library.regulars });
  costsApi.current = { update: costs.update, drop: costs.drop, clear: costs.clear };
  const backup = useBackup(lib.library, updateLibrary, showToast, canSetup ? { book: costs.book, update: costs.update } : null);
  // nights deleted for good while the app was closed take their costs with them
  const { purgedAtStart } = lib;
  const dropCosts = costs.drop;
  useEffect(() => {
    if (purgedAtStart.length > 0) dropCosts(purgedAtStart);
  }, [purgedAtStart, dropCosts]);

  // Reminder banner for courts whose closing time is near or past. Derived
  // from the clock each second like the photo reminder.
  const courtReminders = useMemo(
    () => (state.sessionEnded || !runsSession ? [] : courtCloseReminders(state.courts, state.matches, new Date())),
    // state.tick re-evaluates the clock every second
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.courts, state.matches, state.sessionEnded, runsSession, state.tick],
  );

  // At closing time a court with nothing being played on it pauses itself, so
  // the players flow to the courts still open. A court still mid-match waits
  // for that match to finish. Pausing (not toggling) is idempotent, so an
  // organizer's and an umpire's device can both do it without fighting.
  useEffect(() => {
    if (state.sessionEnded || !runsSession) return;
    const due = courtsDueToPause(state.courts, state.matches, new Date());
    if (due.length === 0) return;
    const ids = due.map((c) => c.id);
    setState((s) => ({ ...s, courts: s.courts.map((c) => (ids.includes(c.id) ? { ...c, paused: true } : c)) }));
    showToast(copy.toast.courtsClosed(due.map((c) => c.name)));
  }, [state.tick, state.courts, state.matches, state.sessionEnded, runsSession, showToast]);

  // Shuffle on a preview (a planned match that isn't locked) bumps the seed for
  // that position. These seeds live on this device only (never saved or
  // synced), so they shape only the preview below, never the locked queue: only
  // positions past the locked ones get one.
  const planSeeds = useMemo(() => {
    const seeds: Record<number, number> = {};
    for (const [key, seed] of Object.entries(state.suggestSeed)) {
      const index = key.startsWith("plan") ? Number(key.slice(4)) : -1;
      if (index >= state.queue.length) seeds[index] = seed;
    }
    return seeds;
  }, [state.suggestSeed, state.queue.length]);

  // The plan: one match per open court, "Up next" first. Its first
  // `state.queue.length` matches are the locked ones (kept exactly as stored);
  // the rest are previews that recompute live.
  const plan = useMemo<QueueItem[]>(
    () =>
      state.sessionEnded
        ? []
        : planQueue({
            players: livePlayers,
            matches: state.matches,
            courts: state.courts,
            requestedPairs: state.requestedPairs,
            existing: state.queue,
            now: new Date(),
            enabled: true,
            seeds: planSeeds,
            hardGames: state.hardGames,
            hardEvery,
          }),
    // state.tick moves the closing-soon cut-off along with the clock
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [livePlayers, state.matches, state.courts, state.requestedPairs, state.queue, planSeeds, state.hardGames, hardEvery, state.sessionEnded, state.tick],
  );

  // One suggestion per open court, computed once per render so the court card,
  // Start Match, the manual-assign modal and auto-fill always agree on who
  // plays where. A free court takes the plan in order.
  // This device only, like preview shuffles: what the other free courts were offering when a match
  // started at the same moment. Kept until one of them starts, a match finishes or is deleted, or the
  // umpire shuffles, so starting Court 1 never changes Court 2's four (see `holdOthers`).
  const [held, setHeld] = useState<{ matches: number; completed: number; items: Record<string, QueueItem> } | null>(null);
  const finishedCount = state.matches.filter((m) => m.status === "completed").length;
  const heldItems = held && held.matches === state.matches.length && held.completed === finishedCount ? held.items : undefined;
  const suggestions = useMemo(
    () => courtSuggestions(state.courts, livePlayers, state.matches, state.requestedPairs, state.suggestSeed, new Date(), plan, state.hardGames, hardEvery, heldItems),
    // state.tick moves the closing-soon cut-off along with the clock
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.courts, livePlayers, state.matches, state.requestedPairs, state.suggestSeed, plan, state.hardGames, hardEvery, state.tick, heldItems],
  );

  // Keeps the locked queue up to date: matches that are still valid stay exactly
  // as they were shown, the first one that isn't (a player rested, left or was
  // edited) is re-picked with everything after it, and new ones are added at the
  // end as players free up. The plan is locked only with "Lock planned matches"
  // on and 8 or more players waiting (see `lockedCount`); otherwise the queue is
  // empty and the plan is a preview. Deterministic from synced state alone, so
  // an organizer's and an umpire's device that both run this compute the same
  // queue and don't fight over it. That is why the preview Shuffle seeds
  // (`planSeeds`) are left out: they exist only on the device that shuffled, so
  // a shuffled preview may be re-picked at the moment the plan locks.
  useEffect(() => {
    if (state.sessionEnded || !runsSession) return;
    const now = new Date();
    const full = planQueue({
      players: livePlayers,
      matches: state.matches,
      courts: state.courts,
      requestedPairs: state.requestedPairs,
      existing: state.queue,
      now,
      enabled: true,
      hardGames: state.hardGames,
      hardEvery,
    });
    const waiting = lockableWaiting(livePlayers, state.matches, state.courts, now, state.queue.length > 0);
    const next = full.slice(0, lockedCount(full.length, state.planAhead, waiting));
    if (JSON.stringify(next) !== JSON.stringify(state.queue)) setState((s) => ({ ...s, queue: next }));
  }, [livePlayers, state.matches, state.courts, state.requestedPairs, state.queue, state.planAhead, state.hardGames, hardEvery, state.sessionEnded, runsSession, state.tick]);

  const isPlaying = useCallback((id: string, matches?: Match[]) => isPlayingFn(id, matches ?? state.matches), [state.matches]);

  const readyPool = useCallback(() => readyPoolFn(livePlayers, state.matches), [livePlayers, state.matches]);

  // ---- tabs -----------------------------------------------------------
  const setActiveTab = useCallback((tab: Tab) => setState((s) => ({ ...s, activeTab: tab })), []);
  // Something outside Manage asking it to open on a certain screen (QA TC-71); handled once by ManageTab.
  const [manageIntent, setManageIntent] = useState<"addPlayers" | "menu" | null>(null);
  const goAddPlayers = useCallback(() => {
    setManageIntent("addPlayers");
    setState((s) => ({ ...s, activeTab: "manage" }));
  }, []);
  const manageIntentHandled = useCallback(() => setManageIntent(null), []);
  // A tap on a bottom tab: on the tab already open, Manage goes back to its list (QA TC-73); anywhere else it just switches.
  const onTabTap = useCallback(
    (tab: Tab) => {
      if (tab === "manage" && stateRef.current.activeTab === "manage") setManageIntent("menu");
      else setActiveTab(tab);
    },
    [setActiveTab],
  );

  // ---- scorekeeper ------------------------------------------------------
  const openScorekeeper = useCallback(
    (matchId: string) => {
      const m = state.matches.find((x) => x.id === matchId);
      if (!m) return;
      // Who serves survives closing and reopening the sheet; a match with no
      // server picked yet (or saved before this existed) asks again.
      const serve = m.status === "in_progress" ? (m.serve ?? null) : null;
      setState((s) => ({
        ...s,
        scorekeeperMatchId: matchId,
        scorekeeperT1: m.s1,
        scorekeeperT2: m.s2,
        scorekeeperServe: serve,
        scorekeeperHistory: [skStep(m.s1, m.s2, serve)],
      }));
    },
    [state.matches],
  );
  const closeScorekeeper = useCallback(() => setState((s) => ({ ...s, scorekeeperMatchId: null })), []);
  const skFocusSelect = useCallback((e: React.FocusEvent<HTMLInputElement>) => e.target.select(), []);
  const skPoint = useCallback((team: 1 | 2) => {
    setState((s) => {
      const t1 = team === 1 ? s.scorekeeperT1 + 1 : s.scorekeeperT1;
      const t2 = team === 2 ? s.scorekeeperT2 + 1 : s.scorekeeperT2;
      const serve = s.scorekeeperServe ? afterRally(s.scorekeeperServe, team === 1 ? "t1" : "t2") : null;
      return {
        ...s,
        scorekeeperT1: t1,
        scorekeeperT2: t2,
        scorekeeperServe: serve,
        scorekeeperHistory: [...s.scorekeeperHistory, skStep(t1, t2, serve)],
        matches: applyLiveScore(s.matches, s.scorekeeperMatchId ?? "", t1, t2, serve),
      };
    });
  }, []);
  const skSetT1 = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const v = Math.max(0, Math.min(99, parseInt(e.target.value, 10) || 0));
    setState((s) => ({
      ...s,
      scorekeeperT1: v,
      // A typed score can jump several points, so who serves can't be worked out: ask again.
      scorekeeperServe: null,
      scorekeeperHistory: [...s.scorekeeperHistory, skStep(v, s.scorekeeperT2, null)],
      matches: applyLiveScore(s.matches, s.scorekeeperMatchId ?? "", v, s.scorekeeperT2, null),
    }));
  }, []);
  const skSetT2 = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const v = Math.max(0, Math.min(99, parseInt(e.target.value, 10) || 0));
    setState((s) => ({
      ...s,
      scorekeeperT2: v,
      scorekeeperServe: null,
      scorekeeperHistory: [...s.scorekeeperHistory, skStep(s.scorekeeperT1, v, null)],
      matches: applyLiveScore(s.matches, s.scorekeeperMatchId ?? "", s.scorekeeperT1, v, null),
    }));
  }, []);
  const skUndo = useCallback(() => {
    setState((s) => {
      if (s.scorekeeperHistory.length <= 1) return s;
      const h = s.scorekeeperHistory.slice(0, -1);
      const last = h[h.length - 1];
      const serve = last.serve ?? null;
      return {
        ...s,
        scorekeeperHistory: h,
        scorekeeperT1: last.t1,
        scorekeeperT2: last.t2,
        scorekeeperServe: serve,
        matches: applyLiveScore(s.matches, s.scorekeeperMatchId ?? "", last.t1, last.t2, serve),
      };
    });
  }, []);
  // Picking the server (or fixing who receives) changes who serves at the
  // current score, not the score: it rewrites history entries instead of
  // adding one, so Undo still steps back one point at a time.
  const skSetServeHistory = useCallback((change: (s: AppState) => ScorekeeperStep[]) => {
    setState((s) => {
      const h = change(s);
      const serve = h[h.length - 1]?.serve ?? null;
      if (!serve) return s;
      return {
        ...s,
        scorekeeperServe: serve,
        scorekeeperHistory: h,
        matches: applyLiveScore(s.matches, s.scorekeeperMatchId ?? "", s.scorekeeperT1, s.scorekeeperT2, serve),
      };
    });
  }, []);
  // The picked player goes on the side the current score serves from.
  const skPickServer = useCallback(
    (team: Team, index: 0 | 1) =>
      skSetServeHistory((s) => [
        ...s.scorekeeperHistory.slice(0, -1),
        { ...skStep(s.scorekeeperT1, s.scorekeeperT2, startServe(team, index, { t1: s.scorekeeperT1, t2: s.scorekeeperT2 })), picked: true },
      ]),
    [skSetServeHistory],
  );
  // The correction reaches back to the pick, so Undo can't bring the wrong guess back.
  const skSwapReceivers = useCallback(() => skSetServeHistory((s) => swapReceiversInSteps(s.scorekeeperHistory)), [skSetServeHistory]);
  // "final": the result counts. "early": the match stopped before it finished
  // (injury, time up) — the score so far is kept for the log, but nothing about
  // it counts towards wins, losses or points; it still counts as a game played
  // so rotation isn't thrown off. A tie can only be saved this way.
  const skSaveFinal = useCallback(
    (mode: "final" | "early" = "final") => {
      const matchId = state.scorekeeperMatchId;
      if (!matchId) return;
      // A tie can never be a genuine badminton result — guarded here too, not
      // just in the sheet's button, since this is what actually writes the
      // match. If it can't be finished, "ended early" or Cancel Match is the way out.
      if (mode === "final" && state.scorekeeperT1 === state.scorekeeperT2) {
        showToast(copy.toast.scoresCantTie);
        return;
      }
      // Reopening an already-completed match (to fix a mis-entered score) must
      // not count it a second time — only a genuine in_progress → completed
      // transition increments the total.
      const wasCompleted = state.matches.find((m) => m.id === matchId)?.status === "completed";
      const now = Date.now();
      setState((s) => {
        const target = s.matches.find((m) => m.id === matchId);
        const matches = s.matches.map((m) => (m.id === matchId ? finishMatch(m, s.scorekeeperT1, s.scorekeeperT2, mode) : m));
        return {
          ...s,
          matches,
          // rest / leave chosen while they were on court takes effect now
          players: !wasCompleted && target ? applyAfterMatch(s.players, target, now) : s.players,
          completedCount: wasCompleted ? s.completedCount : s.completedCount + 1,
          scorekeeperMatchId: null,
        };
      });
      showToast(mode === "early" ? copy.toast.savedNotCounted : wasCompleted ? copy.toast.resultUpdated : copy.toast.resultSaved);
    },
    [state.scorekeeperMatchId, state.matches, state.scorekeeperT1, state.scorekeeperT2, showToast],
  );

  // One-tap completion for the "winner only" and "no score" result modes —
  // no scorekeeper sheet at all, just record the outcome and free the
  // court. Nominal 1–0/0–1 scores for a winner call are enough for
  // win/loss and rankings math without claiming a real point total; a
  // "none" call stays 0–0, which recomputePlayerStats treats as a game
  // played with no winner (matchLogVM.isTie only reads that as an actual
  // tie for `resultMode === "score"`, so it won't be mislabeled).
  const quickWin = useCallback(
    (matchId: string, winner: "t1" | "t2") => {
      const now = Date.now();
      // The result buttons replace Start match in the same spot: a double-tap
      // on Start, or a second tap here, must not record a result.
      const current = state.matches.find((m) => m.id === matchId);
      if (!canQuickFinish(current, now)) {
        if (quickFinishTooSoon(current, now)) showToast(copy.toast.resultTooSoon);
        return;
      }
      setState((s) => {
        const target = s.matches.find((m) => m.id === matchId);
        if (!canQuickFinish(target, now)) return s;
        return {
          ...s,
          matches: s.matches.map((m) => (m.id === matchId ? { ...m, s1: winner === "t1" ? 1 : 0, s2: winner === "t2" ? 1 : 0, status: "completed" as const } : m)),
          players: target ? applyAfterMatch(s.players, target, now) : s.players,
          completedCount: s.completedCount + 1,
        };
      });
      // the four as they were, for Undo
      const ids = current ? [...current.t1, ...current.t2] : [];
      showToast(copy.toast.resultSaved, UNDO_WINDOW_MS, { matchId, before: state.players.filter((p) => ids.includes(p.id)) });
    },
    [state.matches, state.players, showToast],
  );
  // Undo of a one-tap result: the match goes back on its court, with the four players as they were before the tap.
  // Only while nothing else has started with those players or on that court (a newer message would have taken Undo away
  // already; this is the last guard).
  const undoQuickWin = useCallback(() => {
    const undo = state.undoWin;
    if (!undo) return;
    const m = state.matches.find((x) => x.id === undo.matchId);
    if (!m || m.status !== "completed") return;
    const ids = [...m.t1, ...m.t2];
    const taken = state.matches.some((x) => x.id !== m.id && x.status === "in_progress" && (x.courtId === m.courtId || ids.some((id) => [...x.t1, ...x.t2].includes(id))));
    if (taken) {
      showToast(copy.toast.undoTaken);
      return;
    }
    clearTimeout(toastTimer.current);
    setState((s) => ({
      ...s,
      matches: s.matches.map((x) => (x.id === undo.matchId ? { ...x, s1: 0, s2: 0, status: "in_progress" as const } : x)),
      players: s.players.map((p) => undo.before.find((b) => b.id === p.id) ?? p),
      completedCount: Math.max(0, s.completedCount - 1),
      toastMsg: null,
      undoWin: null,
    }));
  }, [state.undoWin, state.matches, showToast]);
  // A saved one-tap winner can be changed later: the same match, the other team. Rankings are worked out from the
  // matches, so they follow.
  const changeWinner = useCallback(
    (matchId: string) => {
      setState((s) => ({
        ...s,
        matches: s.matches.map((m) => (m.id === matchId && m.status === "completed" && m.counted !== false ? { ...m, s1: m.s2, s2: m.s1 } : m)),
      }));
      showToast(copy.toast.winnerChanged);
    },
    [showToast],
  );
  const quickFinish = useCallback(
    (matchId: string) => {
      const now = Date.now();
      const current = state.matches.find((m) => m.id === matchId);
      if (!canQuickFinish(current, now)) {
        if (quickFinishTooSoon(current, now)) showToast(copy.toast.resultTooSoon);
        return;
      }
      setState((s) => {
        const target = s.matches.find((m) => m.id === matchId);
        if (!canQuickFinish(target, now)) return s;
        return {
          ...s,
          matches: s.matches.map((m) => (m.id === matchId ? { ...m, s1: 0, s2: 0, status: "completed" as const } : m)),
          players: target ? applyAfterMatch(s.players, target, now) : s.players,
          completedCount: s.completedCount + 1,
        };
      });
      showToast(copy.toast.matchFinished);
    },
    [state.matches, showToast],
  );

  // ---- match lifecycle --------------------------------------------------
  // Invariants enforced here regardless of caller: a court already running a
  // match can't start another, and a player already on a court can't be
  // placed on a second one. The suggestion engine and the manual-assign
  // modal already filter these out upstream, but every path that can start a
  // match funnels through this one function, so checking again here is what
  // actually guarantees it — not just a UI convention two callers happen to follow.
  const startMatchWithPlayers = useCallback(
    (courtId: string, ids1: [string, string], ids2: [string, string], endsMatchId?: string, madeBy?: MadeBy) => {
      // another free court is offering a match: this one starts at the same moment, so nobody free has sat a
      // match out in time and their games in a row carry on (the rule the plan uses), and that court keeps
      // the four it shows (see `holdOthers`)
      const sameMoment = startsAtSameMoment(suggestions, courtId);
      const allFour = [...ids1, ...ids2];
      if (new Set(allFour).size < 4) {
        showToast(copy.toast.pickFour);
        return;
      }
      // Next match: judged as it will stand once the running match here is closed.
      const closing = endsMatchId ? endRunningMatch(state.players, state.matches, courtId, Date.now(), endsMatchId) : null;
      const matchesNow = closing ? closing.matches : state.matches;
      if (matchesNow.some((m) => m.status === "in_progress" && m.courtId === courtId)) {
        showToast(copy.toast.courtBusy);
        return;
      }
      const alreadyPlaying = allFour.find((id) => isPlayingFn(id, matchesNow));
      if (alreadyPlaying) {
        const name = getPlayer(alreadyPlaying)?.name || copy.toast.thatPlayer;
        showToast(copy.toast.alreadyOnCourt(name));
        return;
      }
      setState((s) => {
        const four = [...ids1, ...ids2];
        const closed = endsMatchId ? endRunningMatch(s.players, s.matches, courtId, Date.now(), endsMatchId) : null;
        const before = { players: closed?.players ?? s.players, matches: closed?.matches ?? s.matches };
        // A second tap handled before this re-render sees the match the first one started.
        if (!canStartOnCourt(before.matches, courtId, four)) return s;
        const newMatch: Match = {
          id: "m" + Date.now(),
          round: 0, // vestigial — the header no longer surfaces a "round" concept
          num: nextMatchNumber(before.matches),
          ...(madeBy ? { madeBy } : {}),
          courtId,
          status: "in_progress",
          t1: ids1,
          t2: ids2,
          s1: 0,
          s2: 0,
          elapsedAtTick0: -s.tick,
          resultMode: s.sessionResultMode,
          pointsTo: pointsToOf(s.pointsTo),
          // Captured before the mutation below touches anyone, so cancelling
          // this match later can put everyone back exactly where they were.
          counterSnapshot: buildCounterSnapshot(before.players, before.matches, four),
        };
        const players = applyMatchStart(before.players, before.matches, four, sameMoment, newMatch.id);
        const { kept: requestedPairs, used: usedRequests } = takeRequests(s.requestedPairs, ids1, ids2);
        if (usedRequests.length > 0) newMatch.requests = usedRequests;
        // Preview shuffles (this device only) were for the plan as it was; once
        // a match starts the positions move up, so every preview goes back to
        // its best pick instead of carrying an old shuffle all night.
        // (and this court's own Shuffle: the next pick here starts from the app's best again)
        const suggestSeed = Object.fromEntries(Object.entries(s.suggestSeed).filter(([key]) => !key.startsWith("plan") && key !== courtId));
        return {
          ...s,
          matches: [...before.matches, newMatch],
          players,
          requestedPairs,
          queue: dropStarted(s.queue, four),
          suggestSeed,
          // the match closed to make room is a finished game, and its scorekeeper sheet goes with it
          completedCount: s.completedCount + (closed ? 1 : 0),
          scorekeeperMatchId: closed && s.scorekeeperMatchId === closed.closedId ? null : s.scorekeeperMatchId,
        };
      });
      setHeld(sameMoment ? { matches: state.matches.length + 1, completed: state.matches.filter((m) => m.status === "completed").length, items: holdOthers(suggestions, courtId) } : null);
      showToast(copy.toast.matchStarted(courtId));
    },
    [state.players, state.matches, getPlayer, showToast, suggestions],
  );

  const startMatch = useCallback(
    (courtId: string) => {
      // The very four the court card shows — not a fresh calculation that
      // ignores what earlier courts have already claimed.
      const sug = suggestions[courtId];
      if (!sug) return;
      // as shown, after a Shuffle, or a planned match the umpire edited (a planned match carries its own seed and note)
      // a held four came from the pick shown before another court started, not from the plan's queue
      const fromHeld = !!heldItems?.[courtId];
      const item = sug.queueIndex !== undefined && !fromHeld ? state.queue[sug.queueIndex] : undefined;
      const shuffled =
        sug.queueIndex !== undefined && !fromHeld
          ? (item?.seed ?? 0) !== 0 || (state.suggestSeed["plan" + sug.queueIndex] ?? 0) > 0
          : (state.suggestSeed[courtId] ?? 0) > 0;
      const madeBy: MadeBy = item?.reasons.includes(copy.reason.setByUmpire) ? "edited" : shuffled ? "shuffled" : "app";
      startMatchWithPlayers(courtId, [sug.team1[0].id, sug.team1[1].id], [sug.team2[0].id, sug.team2[1].id], undefined, madeBy);
    },
    [suggestions, startMatchWithPlayers, state.queue, state.suggestSeed, heldItems],
  );

  const rerollSuggestion = useCallback(
    (courtId: string) => {
      setHeld(null);
      setState((s) => ({ ...s, suggestSeed: { ...s.suggestSeed, [courtId]: (s.suggestSeed[courtId] || 0) + 1 } }));
      showToast(copy.toast.newSuggested);
    },
    [showToast],
  );

  // Re-picks one planned match with another seed (Shuffle). Matches before it
  // stay as they are; the ones after it depend on it, so they are re-picked too.
  // A locked match is re-picked into the queue; a preview just moves on to the
  // next seed for its position (see `planSeeds`).
  const shuffleQueue = useCallback(
    (index: number) => {
      setHeld(null);
      if (index >= state.queue.length) {
        setState((s) => ({ ...s, suggestSeed: { ...s.suggestSeed, ["plan" + index]: (s.suggestSeed["plan" + index] || 0) + 1 } }));
        showToast(copy.toast.newSuggested);
        return;
      }
      const seed = (state.queue[index]?.seed ?? 0) + 1;
      setState((s) => ({
        ...s,
        queue: planQueue({
          players: livePlayers,
          matches: s.matches,
          courts: s.courts,
          requestedPairs: s.requestedPairs,
          existing: s.queue.slice(0, index),
          now: new Date(),
          enabled: true,
          seedAt: { index, seed },
          hardGames: s.hardGames,
          hardEvery: hardEveryOf(s.hardEvery),
        }),
      }));
      showToast(copy.toast.newSuggested);
    },
    [state.queue, livePlayers, showToast],
  );

  const togglePlanAhead = useCallback(() => {
    if (!canSetup) return;
    setState((s) => ({ ...s, planAhead: !s.planAhead, queue: [] }));
  }, [canSetup]);

  // Turning hard games off leaves matches on court alone; a planned hard game
  // not yet started is re-picked as a normal match by `planQueue` itself.
  const toggleHardGames = useCallback(() => {
    if (!canSetup) return;
    setState((s) => ({ ...s, hardGames: !s.hardGames }));
  }, [canSetup]);

  // How often a hard game (and the lower game beside it) is due. The plan is
  // dropped so it is rebuilt at once under the new rhythm.
  const setHardEvery = useCallback(
    (n: HardEvery) => {
      if (!canSetup) return;
      setState((s) => ({ ...s, hardEvery: n, queue: [] }));
    },
    [canSetup],
  );

  // ---- edit match ---------------------------------------------------
  // Always opens — manually assigning players is a first-class way to start
  // a match, not just a tweak on top of an auto-suggestion. When a
  // suggestion happens to exist it prefills the pickers; when there aren't
  // enough ready players for one, the pickers just start empty and the
  // organizer fills them by hand (onEditStart still validates 4 distinct
  // players before letting the match start).
  const openEdit = useCallback(
    (courtId: string) => {
      const sug = suggestions[courtId];
      setState((s) => ({
        ...s,
        editCourtId: courtId,
        editT1A: sug ? sug.team1[0].id : "",
        editT1B: sug ? sug.team1[1].id : "",
        editT2A: sug ? sug.team2[0].id : "",
        editT2B: sug ? sug.team2[1].id : "",
        editBaseline: sug ? { t1: [sug.team1[0].id, sug.team1[1].id], t2: [sug.team2[0].id, sug.team2[1].id] } : null,
        editEndsMatchId: null,
      }));
    },
    [suggestions],
  );
  // The same dialog edits a planned match (Up next, Then) instead of starting one.
  const openEditQueue = useCallback(
    (index: number) => {
      const item = state.queue[index];
      if (!item) return;
      setState((s) => ({
        ...s,
        editCourtId: null,
        editQueueIndex: index,
        editT1A: item.team1[0],
        editT1B: item.team1[1],
        editT2A: item.team2[0],
        editT2B: item.team2[1],
        editBaseline: { t1: [...item.team1], t2: [...item.team2] },
        editEndsMatchId: null,
      }));
    },
    [state.queue],
  );
  // Next match: the same sheet on a court that is still playing. Names are called and paired
  // by hand, so the slots start empty; starting it keeps the running match as "score later".
  const openNextMatch = useCallback((courtId: string, runningMatchId: string) => {
    setState((s) => ({ ...s, editCourtId: courtId, editQueueIndex: null, editEndsMatchId: runningMatchId, editT1A: "", editT1B: "", editT2A: "", editT2B: "", editBaseline: null }));
  }, []);
  // Refills all 4 pickers with a fresh balanced suggestion — the same logic
  // behind "Shuffle", but reachable from inside the manual-assign modal so
  // organizers who opened it empty (or changed their mind) don't have to
  // pick all 4 players by hand. Bumps the seed so repeated clicks cycle
  // through different combinations rather than repeating the same one.
  const autoFillEdit = useCallback(() => {
    const qIndex = state.editQueueIndex;
    if (qIndex !== null) {
      const seed = (state.suggestSeed["q" + qIndex] || 0) + 1;
      const pick = planQueue({
        players: livePlayers,
        matches: state.matches,
        courts: state.courts,
        requestedPairs: state.requestedPairs,
        existing: state.queue.slice(0, qIndex),
        now: new Date(),
        enabled: true,
        seedAt: { index: qIndex, seed },
        hardGames: state.hardGames,
        hardEvery,
      })[qIndex];
      if (!pick) {
        showToast(copy.toast.notEnoughToFill);
        return;
      }
      setState((s) => ({
        ...s,
        editT1A: pick.team1[0],
        editT1B: pick.team1[1],
        editT2A: pick.team2[0],
        editT2B: pick.team2[1],
        editBaseline: { t1: [...pick.team1], t2: [...pick.team2] },
        suggestSeed: { ...s.suggestSeed, ["q" + qIndex]: seed },
      }));
      return;
    }
    const courtId = state.editCourtId;
    if (!courtId) return;
    const sug = suggestions[courtId];
    if (!sug) {
      showToast(copy.toast.notEnoughToFill);
      return;
    }
    // A free court showing a planned match ignores its own court seed, so cycle
    // that plan position instead: re-pick it with the next seed, keeping the
    // locked matches before it. Only fills the pickers (and, for a preview, its
    // seed on this device); nothing here is written to the locked queue.
    const qi = sug.queueIndex;
    if (qi !== undefined) {
      const key = "plan" + qi;
      const seed = (state.suggestSeed[key] ?? plan[qi]?.seed ?? 0) + 1;
      const pick = planQueue({
        players: livePlayers,
        matches: state.matches,
        courts: state.courts,
        requestedPairs: state.requestedPairs,
        existing: state.queue.slice(0, Math.min(qi, state.queue.length)),
        now: new Date(),
        enabled: true,
        seedAt: { index: qi, seed },
        seeds: planSeeds,
        hardGames: state.hardGames,
        hardEvery,
      })[qi];
      if (!pick) {
        showToast(copy.toast.notEnoughToFill);
        return;
      }
      setState((s) => ({
        ...s,
        editT1A: pick.team1[0],
        editT1B: pick.team1[1],
        editT2A: pick.team2[0],
        editT2B: pick.team2[1],
        editBaseline: { t1: [...pick.team1], t2: [...pick.team2] },
        suggestSeed: { ...s.suggestSeed, [key]: seed },
      }));
      return;
    }
    setState((s) => ({
      ...s,
      editT1A: sug.team1[0].id,
      editT1B: sug.team1[1].id,
      editT2A: sug.team2[0].id,
      editT2B: sug.team2[1].id,
      editBaseline: { t1: [sug.team1[0].id, sug.team1[1].id], t2: [sug.team2[0].id, sug.team2[1].id] },
      suggestSeed: { ...s.suggestSeed, [courtId]: (s.suggestSeed[courtId] || 0) + 1 },
    }));
  }, [state.editCourtId, state.editQueueIndex, state.suggestSeed, state.queue, state.matches, state.courts, state.requestedPairs, state.hardGames, hardEvery, livePlayers, suggestions, plan, planSeeds, showToast]);
  const closeEdit = useCallback(() => setState((s) => ({ ...s, editCourtId: null, editQueueIndex: null, editBaseline: null, editEndsMatchId: null })), []);
  // Tap a name to put it in the first empty slot (or take it back out); tap a slot to empty it.
  const onPickPlayer = useCallback(
    (id: string) =>
      setState((s) => {
        const [editT1A, editT1B, editT2A, editT2B] = pickIntoSlots([s.editT1A, s.editT1B, s.editT2A, s.editT2B], id);
        return { ...s, editT1A, editT1B, editT2A, editT2B };
      }),
    [],
  );
  const onClearSlot = useCallback((slot: EditSlot) => {
    const key = ({ t1A: "editT1A", t1B: "editT1B", t2A: "editT2A", t2B: "editT2B" } as const)[slot];
    setState((s) => ({ ...s, [key]: "" }));
  }, []);
  const onEditStart = useCallback(() => {
    const { editCourtId, editQueueIndex, editT1A, editT1B, editT2A, editT2B } = state;
    const ids = [editT1A, editT1B, editT2A, editT2B];
    if (editQueueIndex !== null) {
      if (ids.some((x) => !x) || new Set(ids).size < 4) {
        showToast(copy.toast.pickFour);
        return;
      }
      const item: QueueItem = {
        team1: [editT1A, editT1B],
        team2: [editT2A, editT2B],
        seed: state.queue[editQueueIndex]?.seed ?? 0,
        reasons: [copy.reason.setByUmpire],
        balanceNote: null,
      };
      const next = planQueue({
        players: livePlayers,
        matches: state.matches,
        courts: state.courts,
        requestedPairs: state.requestedPairs,
        existing: [...state.queue.slice(0, editQueueIndex), item],
        now: new Date(),
        enabled: true,
        hardGames: state.hardGames,
        hardEvery,
      });
      // The plan keeps it only if all four will be available when it starts.
      const kept = next[editQueueIndex];
      if (!kept || [...kept.team1, ...kept.team2].sort().join() !== ids.slice().sort().join()) {
        showToast(copy.toast.notAllFree);
        return;
      }
      setState((s) => ({ ...s, queue: next, editQueueIndex: null, editBaseline: null, editEndsMatchId: null }));
      return;
    }
    if (!editCourtId || ids.some((x) => !x) || new Set(ids).size < 4) {
      showToast(copy.toast.pickFour);
      return;
    }
    // the sheet opens with the app's pick: started as it was, that is still the app's; any change is by hand
    const base = state.editBaseline;
    const sameTeams = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id) => b.includes(id));
    const chosen = { t1: [editT1A, editT1B], t2: [editT2A, editT2B] };
    const asPicked = !!base && ((sameTeams(chosen.t1, base.t1) && sameTeams(chosen.t2, base.t2)) || (sameTeams(chosen.t1, base.t2) && sameTeams(chosen.t2, base.t1)));
    const madeBy: MadeBy = asPicked ? ((state.suggestSeed[editCourtId] ?? 0) > 0 ? "shuffled" : "app") : "edited";
    startMatchWithPlayers(editCourtId, [editT1A, editT1B], [editT2A, editT2B], state.editEndsMatchId ?? undefined, madeBy);
    setState((s) => ({ ...s, editCourtId: null, editBaseline: null, editEndsMatchId: null }));
  }, [state, livePlayers, showToast, startMatchWithPlayers, hardEvery]);

  // ---- roster / player state --------------------------------------------
  const checkIn = useCallback(
    (id: string) => {
      const p = getPlayer(id);
      const now = Date.now();
      setState((s) => ({ ...s, players: joinRotation(s.players, s.matches, [id], now) }));
      showToast(copy.toast.checkedIn(p ? p.name : "Player"));
    },
    [getPlayer, showToast],
  );
  const checkInAll = useCallback(() => {
    const now = Date.now();
    setState((s) => ({ ...s, players: joinRotation(s.players, s.matches, s.players.filter((p) => p.status === "expected").map((p) => p.id), now) }));
    showToast(copy.toast.everyoneIn);
  }, [showToast]);
  const pausePlayer = useCallback(
    (id: string, reason: PauseReason = "rest") => {
      const p = getPlayer(id);
      const now = Date.now();
      setState((s) => ({ ...s, players: restPlayer(s.players, id, reason, now) }));
      showToast(copy.toast.resting(p ? p.name : "Player"));
    },
    [getPlayer, showToast],
  );
  const resumePlayer = useCallback(
    (id: string) => {
      const now = Date.now();
      setState((s) => ({ ...s, players: backFromRest(s.players, s.matches, id, now) }));
      showToast(copy.toast.backInRotation);
    },
    [showToast],
  );
  const skipNext = useCallback(
    (id: string) => {
      setState((s) => ({ ...s, players: s.players.map((p) => (p.id === id ? clearSkip({ ...p, skipNextRound: true }) : p)) }));
      showToast(copy.toast.skipsNext);
    },
    [showToast],
  );
  const cancelSkip = useCallback((id: string) => {
    setState((s) => ({ ...s, players: s.players.map((p) => (p.id === id ? clearSkip({ ...p, skipNextRound: false }) : p)) }));
  }, []);
  const leavePlayer = useCallback(
    (id: string) => {
      const p = getPlayer(id);
      const now = Date.now();
      setState((s) => ({ ...s, players: leavePlayerFn(s.players, id, now) }));
      showToast(copy.toast.left(p ? p.name : "Player"));
    },
    [getPlayer, showToast],
  );
  // A player on court can't be rested or removed mid-match, so the choice is
  // kept and applied the moment their match is saved or cancelled. Choosing
  // the same thing again (or null) takes it back.
  const setAfterMatch = useCallback(
    (id: string, choice: "rest" | "left" | null) => {
      setState((s) => ({
        ...s,
        players: s.players.map((p) => {
          if (p.id !== id) return p;
          const next: Player = { ...p };
          if (choice) next.afterMatch = choice;
          else delete next.afterMatch;
          return next;
        }),
      }));
      showToast(choice === "rest" ? copy.toast.restsAfter : choice === "left" ? copy.toast.leavesAfter : copy.toast.cancelled);
    },
    [showToast],
  );

  // Undo a check-in made by mistake: back to "not checked in", keeping their
  // place on the roster. Only for someone who hasn't played.
  const uncheckIn = useCallback(
    (id: string) => {
      const p = getPlayer(id);
      setState((s) => ({ ...s, players: s.players.map((pl) => (pl.id === id ? clearSkip({ ...pl, status: "expected" as const, pauseReason: null, skipNextRound: false }) : pl)) }));
      showToast(copy.toast.notHere(p ? p.name : "Player"));
    },
    [getPlayer, showToast],
  );

  const rejoinPlayer = useCallback(
    (id: string) => {
      const now = Date.now();
      setState((s) => ({ ...s, players: backFromLeft(s.players, s.matches, id, now) }));
      showToast(copy.toast.welcomeBack);
    },
    [showToast],
  );

  const onNewPlayerNameChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setState((s) => ({ ...s, newPlayerName: e.target.value }));
  }, []);
  const setNewPlayerLevel = useCallback((level: SkillLevel) => setState((s) => ({ ...s, newPlayerLevel: level })), []);
  /** A saved regular as a player for tonight: their own id, their tier (a guess until it is confirmed), host and rankings. */
  const playerFromRegular = (r: Regular, status: "ready" | "expected"): Player => ({
    ...makeBlankPlayer(r.id, r.name, r.tier, status === "ready" ? "expected" : status),
    ...(r.tierConfirmed ? {} : { tierUnconfirmed: true as const }),
    ...(r.isHost ? { isHost: true } : {}),
    ...(r.inRankings ? {} : { inRankings: false }),
  });
  /** Adds people to tonight. Each is a saved regular (picked) or a name: a name that matches a regular (case and extra
   * spaces ignored) is that regular, not a second person; any other name becomes a new regular, with a guessed tier.
   * Someone already on the roster is skipped. A device that only scores someone else's night has no regulars. */
  const addPeople = useCallback(
    (entries: ({ regular: Regular } | { name: string })[], status: "ready" | "expected") => {
      const s = stateRef.current;
      const now = Date.now();
      let l = libraryRef.current;
      const present = new Set(s.players.map((p) => normalizeName(p.name)));
      const people: Player[] = [];
      let skipped = 0;
      let matched = 0;
      for (const entry of entries) {
        const typed = "name" in entry ? tidyName(entry.name) : entry.regular.name;
        const key = normalizeName(typed);
        if (!key) continue;
        if (present.has(key)) {
          skipped += 1;
          continue;
        }
        present.add(key);
        const found = "regular" in entry ? entry.regular : isRemoteMode ? undefined : findRegularByName(l, typed);
        if (found) {
          if (s.players.some((p) => p.id === found.id)) {
            skipped += 1;
            continue;
          }
          matched += 1;
          if (found.archived) l = updateRegular(l, found.id, { archived: false }, now);
          people.push(playerFromRegular(found, status));
        } else {
          const id = newId(isRemoteMode ? "p" : "r", now);
          // a new person's tier is a guess until the umpire keeps or changes it
          if (!isRemoteMode) l = addRegular(l, { id, name: typed, tier: s.newPlayerLevel, tierConfirmed: false }, now);
          people.push({ ...makeBlankPlayer(id, typed, s.newPlayerLevel, status === "ready" ? "expected" : status), tierUnconfirmed: true as const });
        }
      }
      if (l !== libraryRef.current) updateLibrary(() => l);
      setState((cur) => {
        const players = [...cur.players, ...people];
        return { ...cur, players: status === "ready" && people.length ? joinRotation(players, cur.matches, people.map((p) => p.id), now) : players, newPlayerName: "" };
      });
      return { added: people.length, skipped, matched };
    },
    [isRemoteMode, libraryRef, updateLibrary],
  );
  const addPlayer = useCallback(
    (status: "ready" | "expected") => {
      const name = state.newPlayerName.trim();
      if (!name) return;
      // A silent duplicate (two "Budi"s, say) would split one person's
      // attendance/stats across two roster entries with no way to tell them
      // apart in a dropdown — better to ask for a quick disambiguator now
      // than untangle two players' worth of games afterward.
      if (nameTaken(state.players, name)) {
        showToast(copy.toast.onRoster(name));
        return;
      }
      const { matched } = addPeople([{ name }], status);
      const regular = matched > 0 ? findRegularByName(libraryRef.current, name) : undefined;
      showToast(regular ? copy.toast.usedRegular(regular.name) : status === "expected" ? copy.toast.addedExpected(name) : copy.toast.addedRoster(name));
    },
    [state.newPlayerName, state.players, addPeople, libraryRef, showToast],
  );
  const addPlayers = useCallback(
    (names: string[], status: "ready" | "expected") => {
      if (!names.some((n) => n.trim())) return;
      const { added, skipped, matched } = addPeople(
        names.map((name) => ({ name })),
        status,
      );
      showToast(matched > 0 ? copy.toast.addedManyRegulars(added, skipped, matched) : copy.toast.addedMany(added, skipped));
    },
    [addPeople, showToast],
  );

  /** The regular behind a player gets the tier the umpire just set or kept (and so confirmed). Not a regular: nothing happens. */
  const confirmRegularTier = useCallback(
    (id: string, level: SkillLevel) => updateLibrary((l) => updateRegular(l, id, { tier: level, tierConfirmed: true }, Date.now())),
    [updateLibrary],
  );
  const setPlayerTier = useCallback(
    (id: string, level: SkillLevel) => {
      if (!canSetup) return;
      setState((s) => ({ ...s, ...changeTier(s.players, s.queue, id, level, s.matches) }));
      confirmRegularTier(id, level);
      showToast(copy.toast.tierUpdated);
    },
    [canSetup, confirmRegularTier, showToast],
  );

  // Keeping a guessed tier is setting the same one: it only confirms it.
  const confirmTier = useCallback(
    (id: string) => {
      if (!canSetup) return;
      const p = state.players.find((x) => x.id === id);
      if (!p) return;
      // Worked out once from this render's state, so the message matches what happens.
      const next = changeTier(state.players, state.queue, id, p.level, state.matches);
      setState((s) => ({ ...s, ...changeTier(s.players, s.queue, id, p.level, s.matches) }));
      confirmRegularTier(id, p.level);
      showToast(next.queue.length < state.queue.length ? copy.toast.tierKeptReplanned : copy.toast.tierKept);
    },
    [canSetup, state.players, state.queue, state.matches, confirmRegularTier, showToast],
  );
  // Keeps the listed tier of several players at once ("Confirm all"): the same as Keep on each, one toast.
  const confirmTiers = useCallback(
    (ids: string[]) => {
      if (!canSetup || ids.length === 0) return;
      for (const id of ids) {
        const p = stateRef.current.players.find((x) => x.id === id);
        if (p && p.tierUnconfirmed) confirmRegularTier(id, p.level);
      }
      setState((s) => {
        let next = { players: s.players, queue: s.queue };
        for (const id of ids) {
          const p = next.players.find((x) => x.id === id);
          if (p && p.tierUnconfirmed) next = changeTier(next.players, next.queue, id, p.level, s.matches);
        }
        return { ...s, ...next };
      });
      showToast(copy.toast.tiersKept(ids.length));
    },
    [canSetup, confirmRegularTier, showToast],
  );
  // Marking a player to keep an eye on, and "Not yet" on a tier suggestion (organizer only).
  const toggleWatch = useCallback(
    (id: string) => {
      if (!canSetup) return;
      setState((s) => ({
        ...s,
        players: s.players.map((p) => {
          if (p.id !== id) return p;
          const next = { ...p };
          if (p.watch) delete next.watch;
          else next.watch = true;
          return next;
        }),
      }));
    },
    [canSetup],
  );
  const hideSuggestion = useCallback(
    (id: string) => {
      if (!canSetup) return;
      setState((s) => ({ ...s, players: s.players.map((p) => (p.id === id ? { ...p, suggestHiddenAt: countedMatchesOf(id, s.matches).length } : p)) }));
    },
    [canSetup],
  );

  // Tiers are the organizer's to change, so only their device asks.
  const tierChecksVM = useMemo<TierCheckEntry[]>(
    () =>
      canSetup
        ? buildTierChecks(state.players, state.matches).map((c) => ({
            ...c,
            tierText: tierLabel({ level: c.level, tierUnconfirmed: c.tierUnconfirmed }),
            onKeep: () => confirmTier(c.id),
            onSetLevel: (level: SkillLevel) => setPlayerTier(c.id, level),
            onMoveTo: (level: SkillLevel) => setPlayerTier(c.id, level),
            onNotYet: () => hideSuggestion(c.id),
            onDoneWatching: () => toggleWatch(c.id),
          }))
        : [],
    [canSetup, state.players, state.matches, confirmTier, setPlayerTier, hideSuggestion, toggleWatch],
  );

  // Confirm tiers: every checked-in player whose tier is only a guess and who hasn't finished a match yet. After
  // their first match the tier check card takes over (it only lists players who have finished one), so nobody is in both.
  const confirmTiersVM = useMemo<ConfirmTierEntry[]>(() => {
    if (!canSetup) return [];
    const finished = new Set<string>();
    for (const m of state.matches) if (m.status === "completed") for (const id of [...m.t1, ...m.t2]) finished.add(id);
    return state.players
      .filter((p) => p.tierUnconfirmed && (p.status === "ready" || p.status === "paused") && !finished.has(p.id))
      .map((p) => ({
        id: p.id,
        name: p.name,
        level: p.level,
        // tapping the tier already shown keeps it: the same as "Keep" on the tier card
        onSet: (level: SkillLevel) => (level === p.level ? confirmTier(p.id) : setPlayerTier(p.id, level)),
      }));
  }, [canSetup, state.players, state.matches, confirmTier, setPlayerTier]);
  const confirmListed = useCallback(() => confirmTiers(confirmTiersVM.map((c) => c.id)), [confirmTiers, confirmTiersVM]);
  const reviewTiers = useCallback(() => setState((s) => ({ ...s, tiersReviewOpen: true })), []);
  const closeTiersReview = useCallback(() => setState((s) => (s.tiersReviewOpen ? { ...s, tiersReviewOpen: false } : s)), []);
  // The list closes by itself once nobody is left in it, so it can't stay open over an empty card or reopen for a late arrival.
  const nobodyToConfirm = confirmTiersVM.length === 0;
  useEffect(() => {
    if (nobodyToConfirm) closeTiersReview();
  }, [nobodyToConfirm, closeTiersReview]);

  // ---- regulars: the picker, and the Regulars screen in Manage ------------------------
  const regularTierText = (r: Regular) => (r.tierConfirmed ? r.tier : r.tier + "?");
  const library = lib.library;
  const isHere = useCallback((r: Regular) => state.players.some((p) => p.id === r.id || normalizeName(p.name) === normalizeName(r.name)), [state.players]);
  const pickerChips = useMemo(
    () => regularsByRecency(library).map((r) => ({ id: r.id, name: r.name, tierText: regularTierText(r), here: isHere(r), nightsPlayed: r.nightsPlayed })),
    [library, isHere],
  );
  /** In setup: tap to say someone is coming, tap again to take them off (only while nothing has been played). */
  const pickForSetup = useCallback(
    (id: string) => {
      const r = findRegular(libraryRef.current, id);
      if (!r) return;
      const here = stateRef.current.players.find((p) => p.id === r.id || normalizeName(p.name) === normalizeName(r.name));
      if (here) {
        if (canRemovePlayer(here, stateRef.current.matches)) setState((s) => ({ ...s, players: s.players.filter((p) => p.id !== here.id), requestedPairs: s.requestedPairs.filter(([a, b]) => a !== here.id && b !== here.id) }));
        return;
      }
      addPeople([{ regular: r }], "expected");
    },
    [libraryRef, addPeople],
  );
  /** In Manage: a late arrival, checked in straight away. Someone already here is left as they are. */
  const pickForManage = useCallback(
    (id: string) => {
      const r = findRegular(libraryRef.current, id);
      if (!r || stateRef.current.players.some((p) => p.id === r.id || normalizeName(p.name) === normalizeName(r.name))) return;
      addPeople([{ regular: r }], "ready");
      showToast(copy.toast.addedRoster(r.name));
    },
    [libraryRef, addPeople, showToast],
  );
  const regularRows = useMemo(() => {
    const live = library.regulars.filter((r) => r.deletedAt === null);
    const active = regularsByRecency(library);
    const archived = live.filter((r) => r.archived).sort((a, b) => a.name.localeCompare(b.name));
    return [...active, ...archived].map((r) => ({
      id: r.id,
      name: r.name,
      tier: r.tier,
      tierText: regularTierText(r),
      isHost: r.isHost,
      inRankings: r.inRankings,
      archived: r.archived,
      nightsPlayed: r.nightsPlayed,
      lastPlayedLabel: r.lastPlayedAt === null ? null : formatDateShort(r.lastPlayedAt),
      here: isHere(r),
    }));
  }, [library, isHere]);
  // ---- the account, and what was deleted -------------------------------------------------
  const accessVM = {
    /** "owner" or "cohost" when this phone is in a group, null otherwise. */
    role: groupRole,
    /** Whether this phone may manage who the cohost is, the PIN and the saved data (the owner, not the cohost). */
    canManage: canManageAccess,
    signedIn: account.signedIn,
    /** Whether the seat is taken; null until it has been read. */
    cohostJoined: account.control ? account.control.cohostUid !== null : null,
    pin: account.control?.pin ?? null,
    waitingForSession: groupRole === "cohost" && !!account.control && account.control.currentSessionId === null,
    onRemoveCohost: async () => {
      if (await account.removeCohost()) showToast(copy.cohost.removed, 5000);
    },
    onChangePin: async () => {
      if (await account.changePin()) showToast(copy.cohost.pinChanged, 4000);
    },
  };
  const accountVM = {
    available: account.available,
    status: account.status,
    statusText: copy.account.status[account.status],
    signedIn: account.signedIn,
    email: account.email,
    detached: account.detached,
    busy: account.busy,
    error: account.error ? (account.error === "auth/unauthorized-domain" ? copy.account.unauthorizedDomain : copy.account.signInFailed) : null,
    onDismissError: account.dismissError,
    switching: account.switching ? { hasLiveNight: account.switching.hasLiveNight } : null,
    hasLiveNight: !isFirstRun(state.players.length, state.courts.length),
    onSignIn: account.signIn,
    onConfirmSwitch: account.confirmSwitch,
    onCancelSwitch: account.cancelSwitch,
    onSignOut: account.signOut,
    onDeleteAll: account.deleteAll,
    onSaveAgain: account.saveAgain,
  };
  const deletedVM = useMemo(() => {
    const now = Date.now();
    const gone = recentlyDeleted(library, now);
    const left = (t: number | null) => Math.max(1, Math.ceil((DELETED_KEEP_MS - (now - (t ?? now))) / 86_400_000));
    return {
      count: gone.regulars.length + gone.sessions.length,
      regulars: gone.regulars.map((r) => ({ id: r.id, name: r.name, tierText: r.tierConfirmed ? r.tier : r.tier + "?", deletedLabel: formatDate(r.deletedAt ?? now), daysLeft: left(r.deletedAt) })),
      sessions: gone.sessions.map((n) => ({ id: n.id, name: n.name.trim() || copy.past.untitled, dateLabel: formatDate(n.endedAt), deletedLabel: formatDate(n.deletedAt ?? now), daysLeft: left(n.deletedAt) })),
      /** Brings one back as the newest change to it. A regular whose name someone has taken since stays deleted. */
      onRestore: (kind: "regular" | "session", id: string): "ok" | "name-taken" | "missing" => {
        const result = restoreDeleted(libraryRef.current, { kind, id }, Date.now());
        if (!result.ok) return result.reason;
        const name = kind === "regular" ? (libraryRef.current.regulars.find((r) => r.id === id)?.name ?? "") : (libraryRef.current.sessions.find((n) => n.id === id)?.name ?? "");
        updateLibrary(() => result.library);
        showToast(copy.deleted.restored(name || copy.past.untitled));
        return "ok";
      },
    };
  }, [library, libraryRef, updateLibrary, showToast]);

  // ---- past sessions -----------------------------------------------------------------
  const pastRows = useMemo(
    () =>
      pastSessionsByDate(library).map((n) => ({
        id: n.id,
        name: n.name.trim() || copy.past.untitled,
        dateLabel: formatDate(n.endedAt),
        playersCount: nightPlayerCount(n),
        matchesCount: nightMatchCount(n),
        winner: nightWinners(n).join(" & ") || null,
        summaryOnly: n.kind === "summary",
      })),
    [library],
  );
  /** One night opened: final rankings and every match, nothing to edit. */
  // The past night whose rankings picture is open (null: tonight's own).
  const [sharePastId, setSharePastId] = useState<string | null>(null);
  const pastDetail = useCallback(
    (id: string) => {
      const n = library.sessions.find((x) => x.id === id && x.deletedAt === null);
      if (!n) return null;
      const nameOf = (pid: string) => n.players.find((p) => p.id === pid)?.name ?? "?";
      const scores = nightScores(n);
      const courtName = (cid: string) => n.courts.find((c) => c.id === cid)?.name ?? copy.courtName(cid);
      const scoreOf = (m: (typeof n.matches)[number]) =>
        m.scorePending ? copy.past.scoreNeeded : m.resultMode === "score" ? `${m.s1}–${m.s2}` : m.resultMode === "none" ? copy.past.played : copy.past.won(m.s1 > m.s2 ? m.t1.map(nameOf).join(" & ") : m.t2.map(nameOf).join(" & "));
      return {
        id: n.id,
        name: n.name.trim() || copy.past.untitled,
        schedule: n.schedule,
        dateLabel: formatDate(n.endedAt),
        summaryOnly: n.kind === "summary",
        erasedCopy: n.savedFrom === "erase",
        rankings:
          n.kind === "summary"
            ? (n.summary?.topRankings ?? []).map((t) => ({ rank: t.rank as number | null, name: t.name, record: `${t.wins}–${t.losses}`, ranked: true, score: null as number | null }))
            : nightStandings(n).rows.map((r) => ({ rank: r.rank, name: r.player.name, record: `${r.player.wins}–${r.player.losses}`, ranked: r.rank !== null, score: scores.get(r.player.id) ?? null })),
        matches: n.matches
          .filter((m) => m.status === "completed")
          .map((m) => ({ id: m.id, num: m.num, courtName: courtName(m.courtId), team1: m.t1.map(nameOf).join(" & "), team2: m.t2.map(nameOf).join(" & "), score: scoreOf(m) })),
        canCopyLink: firebaseConfigured && n.sessionId !== null && !n.linkMoved,
        linkMoved: !!n.linkMoved,
        canShareRankings: pastShareOf(n) !== null,
      };
    },
    [library],
  );
  /** Opens the rankings picture for a past night, with the scores it was saved with. Not for one saved without them. */
  const sharePastRankings = useCallback(
    (id: string) => {
      const n = libraryRef.current.sessions.find((x) => x.id === id && x.deletedAt === null);
      if (!n || pastShareOf(n) === null) return;
      setSharePastId(id);
      setState((s) => ({ ...s, shareRankingsOpen: true }));
    },
    [libraryRef],
  );
  const deletePast = useCallback(
    (id: string) => {
      updateLibrary((l) => deletePastSession(l, id, Date.now()));
      showToast(copy.past.deleted);
    },
    [updateLibrary, showToast],
  );
  /** Opens the phone's share menu with a live link, or copies it where there is none. A closed menu says nothing. */
  const shareLiveLink = useCallback(
    async (url: string) => {
      const result = await shareOrCopy(url, { title: copy.shareLink.title, text: copy.shareLink.text });
      if (result === "copied") showToast(copy.toast.linkCopied);
      else if (result === "failed") showToast(copy.toast.copyFailed);
    },
    [showToast],
  );
  const copyPastLink = useCallback(
    (id: string) => {
      const n = libraryRef.current.sessions.find((x) => x.id === id);
      if (!n || !n.sessionId || n.linkMoved) return;
      void shareLiveLink(shareLinkFor(n.sessionId));
    },
    [libraryRef, shareLiveLink],
  );
  const copyNewLink = useCallback(() => {
    const url = stateRef.current.newLinkUrl;
    if (!url) return;
    void shareLiveLink(url);
  }, [shareLiveLink]);
  const dismissNewLink = useCallback(() => setState((s) => ({ ...s, newLinkUrl: null })), []);

  /** Rename, change the tier (which confirms it), host and rankings. Someone playing tonight is changed tonight too. */
  const saveRegular = useCallback(
    (id: string, patch: { name: string; tier: SkillLevel; isHost: boolean; inRankings: boolean }): "ok" | "name-taken" | "empty" => {
      const r = findRegular(libraryRef.current, id);
      const name = tidyName(patch.name);
      if (!r) return "empty";
      if (!name) return "empty";
      const other = findRegularByName(libraryRef.current, name);
      if (other && other.id !== id) return "name-taken";
      const tierChanged = patch.tier !== r.tier;
      const now = Date.now();
      updateLibrary((l) => updateRegular(l, id, { name, isHost: patch.isHost, inRankings: patch.inRankings, ...(tierChanged ? { tier: patch.tier, tierConfirmed: true } : {}) }, now));
      if (stateRef.current.players.some((p) => p.id === id)) {
        setState((cur) => {
          const tiered = !tierChanged ? cur : { ...cur, ...changeTier(cur.players, cur.queue, id, patch.tier, cur.matches) };
          return {
            ...tiered,
            players: tiered.players.map((p) => {
              if (p.id !== id) return p;
              const next: Player = { ...p, name };
              if (patch.isHost) next.isHost = true;
              else delete next.isHost;
              if (patch.inRankings) delete next.inRankings;
              else next.inRankings = false;
              return next;
            }),
          };
        });
      }
      showToast(copy.regulars.saved);
      return "ok";
    },
    [libraryRef, updateLibrary, showToast],
  );
  const archiveRegularRow = useCallback(
    (id: string, archived: boolean) => {
      const r = findRegular(libraryRef.current, id);
      if (!r) return;
      updateLibrary((l) => archiveRegular(l, id, archived, Date.now()));
      showToast(archived ? copy.regulars.archivedToast(r.name) : copy.regulars.broughtBack(r.name));
    },
    [libraryRef, updateLibrary, showToast],
  );
  const deleteRegularRow = useCallback(
    (id: string) => {
      const r = findRegular(libraryRef.current, id);
      if (!r) return;
      updateLibrary((l) => deleteRegular(l, id, Date.now()));
      showToast(copy.regulars.deleted(r.name));
    },
    [libraryRef, updateLibrary, showToast],
  );
  /** `removeId` becomes `keepId`, in every saved night too. Someone playing tonight can't be merged away. */
  const mergeRegularRows = useCallback(
    (keepId: string, removeId: string): "ok" | "same-match" | "tonight" | "missing" | "same" => {
      if (stateRef.current.players.some((p) => p.id === removeId)) return "tonight";
      const result = mergeRegulars(libraryRef.current, keepId, removeId, Date.now());
      if (!result.ok) return result.reason;
      const keep = findRegular(libraryRef.current, keepId);
      const gone = findRegular(libraryRef.current, removeId);
      updateLibrary(() => result.library);
      if (keep && gone) showToast(copy.regulars.merged(gone.name, keep.name));
      return "ok";
    },
    [libraryRef, updateLibrary, showToast],
  );

  // Matches closed with Next match that still need a score, for whoever runs the session
  // (the organizer or a remote umpire). Each follows the match's own result mode.
  const scoresToAddVM = useMemo<ScoreToAddEntry[]>(() => {
    if (!runsSession) return [];
    return pendingScores(state.matches).flatMap((m) => {
      const resultMode = m.resultMode ?? "score";
      if (resultMode === "none") return [];
      const court = state.courts.find((c) => c.id === m.courtId);
      const winner = (side: "t1" | "t2") => () => {
        setState((s) => ({ ...s, matches: scoreWinnerLater(s.matches, m.id, side) }));
        showToast(copy.toast.resultUpdated);
      };
      return [
        {
          id: m.id,
          courtName: court ? court.name : copy.courtName(m.courtId),
          t1Names: teamNames(m.t1, state.players).join(" & "),
          t2Names: teamNames(m.t2, state.players).join(" & "),
          resultMode,
          onAddScore: () => openScorekeeper(m.id),
          onWinT1: winner("t1"),
          onWinT2: winner("t2"),
        },
      ];
    });
  }, [runsSession, state.matches, state.courts, state.players, openScorekeeper, showToast]);

  // In or out of the rankings: for hosts and guests who play but shouldn't
  // compete for a place. Their matches still count for everyone else's partners
  // and opponents; nobody else's record changes.
  const setPlayerCounted = useCallback(
    (id: string, counted: boolean) => {
      if (!canSetup) return;
      setState((s) => ({
        ...s,
        players: s.players.map((p) => {
          if (p.id !== id) return p;
          const next: Player = { ...p };
          if (counted) delete next.inRankings;
          else next.inRankings = false;
          return next;
        }),
      }));
      updateLibrary((l) => updateRegular(l, id, { inRankings: counted }, Date.now()));
      showToast(counted ? copy.toast.countsInRankings : copy.toast.notInRankings);
    },
    [canSetup, updateLibrary, showToast],
  );

  const updatePlayer = useCallback(
    (id: string, name: string, level: SkillLevel, isHost: boolean, inRankings: boolean): boolean => {
      if (!canSetup) return false;
      const trimmed = name.trim();
      if (!trimmed) return false;
      if (nameTaken(state.players, trimmed, id)) {
        showToast(copy.toast.onRoster(trimmed));
        return false;
      }
      // another regular (not here tonight) already has this name: renaming would make two of them
      const sameName = findRegularByName(libraryRef.current, trimmed);
      if (sameName && sameName.id !== id) {
        showToast(copy.toast.regularTaken(trimmed));
        return false;
      }
      // changing the tier here confirms it; saving other edits doesn't (the regular follows the same rule)
      const tierChanged = state.players.find((p) => p.id === id)?.level !== level;
      updateLibrary((l) => updateRegular(l, id, { name: trimmed, isHost, inRankings, ...(tierChanged ? { tier: level, tierConfirmed: true } : {}) }, Date.now()));
      setState((prev) => {
        // changing the tier here confirms it; saving other edits doesn't
        const tiered = prev.players.find((p) => p.id === id)?.level === level ? prev : { ...prev, ...changeTier(prev.players, prev.queue, id, level, prev.matches) };
        return {
          ...tiered,
          players: tiered.players.map((p) => {
            if (p.id !== id) return p;
            const next: Player = { ...p, name: trimmed, level };
            // an absent key, not `false` or `undefined`, for a player who isn't a host
            if (isHost) next.isHost = true;
            else delete next.isHost;
            if (inRankings) delete next.inRankings;
            else next.inRankings = false;
            return next;
          }),
        };
      });
      showToast(copy.toast.playerUpdated);
      return true;
    },
    [canSetup, state.players, libraryRef, updateLibrary, showToast],
  );
  const removePlayer = useCallback(
    (id: string) => {
      const p = livePlayers.find((x) => x.id === id);
      if (!canSetup || !p || !canRemovePlayer(p, state.matches)) return;
      setState((s) => ({
        ...s,
        players: s.players.filter((x) => x.id !== id),
        requestedPairs: s.requestedPairs.filter(([a, b]) => a !== id && b !== id),
        requestA: s.requestA === id ? "" : s.requestA,
        requestB: s.requestB === id ? "" : s.requestB,
      }));
      showToast(copy.toast.removed(p.name));
    },
    [canSetup, livePlayers, state.matches, showToast],
  );

  // ---- sharing ------------------------------------------------------
  const onShareRankings = useCallback(() => setState((s) => ({ ...s, shareRankingsOpen: true })), []);

  // A read-only "Player" link anyone can open to watch this session live —
  // whoever opens it later can also claim "Umpire" (full scoring) access by
  // entering `state.sessionPin`. Requires Firebase to actually be configured
  // (see firebaseConfigured); this device's own session id/pin still exist
  // without it, they just wouldn't resolve to anything live.
  const shareUrl = shareLinkFor(viewSessionId ?? state.sessionId);
  const copyShareLink = useCallback(() => {
    void shareLiveLink(shareUrl);
  }, [shareUrl, shareLiveLink]);
  // The 1st-place photo for the card: picked at share time, kept only while the
  // card is open (it is a picture of a person, so it isn't saved with the session).
  const [sharePhoto, setSharePhoto] = useState<{ url: string; id: number } | null>(null);
  const pickSharePhoto = useCallback(
    async (file: File) => {
      try {
        setSharePhoto({ url: await prepareSharePhoto(file), id: Date.now() });
      } catch {
        showToast(copy.toast.badPhoto);
      }
    },
    [showToast],
  );
  const clearSharePhoto = useCallback(() => setSharePhoto(null), []);
  const closeShareRankings = useCallback(() => {
    setSharePhoto(null);
    setSharePastId(null);
    setState((s) => ({ ...s, shareRankingsOpen: false }));
  }, []);
  // Saving the card as a picture. The picture is drawn as soon as the card
  // opens, so that tapping Save can act at once: a phone only lets a page open
  // its share sheet straight after a tap, and drawing the card first can take
  // longer than that. (A plain download link — what this used to do — doesn't
  // work on iPhones and some in-app browsers.)
  const shareBlobRef = useRef<Blob | null>(null);
  const [shareFallbackUrl, setShareFallbackUrl] = useState<string | null>(null);

  const renderRankingsImage = useCallback(async (): Promise<Blob | null> => {
    const node = shareCardRef.current;
    if (!node) return null;
    const html2canvas = (await import("html2canvas")).default;
    // html2canvas can rasterize the card before its custom webfonts (the
    // display heading font especially) have actually finished loading,
    // producing doubled/ghosted glyphs in the exported PNG even though the
    // live DOM looks correct. Waiting for the Font Loading API, plus a
    // couple of paint frames for the resulting layout to settle, avoids
    // capturing mid-swap.
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    // The card is laid out at its real size (SHARE_CARD_W wide, as tall as its rows need) and only
    // scaled down by a transform for the preview, so it is drawn at scale 1.
    const canvas = await html2canvas(node, {
      backgroundColor: "#0b1420",
      scale: 1,
      // html2canvas paints text lower than the browser lays it out: about 0.4 x
      // the font size, measured on real phone captures (names and initials sat
      // 2-3px low in their rows and circles, and the last lines were clipped).
      // The card on screen is centred exactly, so the correction is made only in
      // the copy html2canvas draws from: each marked element is lifted by that
      // fraction of its own font size.
      onclone: (doc) => {
        // undo the preview's scale-down: the copy is laid out at full size
        const frame = doc.querySelector<HTMLElement>("[data-share-frame]");
        if (frame) {
          frame.style.width = `${SHARE_CARD_W}px`;
          frame.style.height = `${node.offsetHeight}px`;
          frame.style.overflow = "visible";
          frame.style.borderRadius = "0";
          frame.style.boxShadow = "none";
        }
        const card = doc.querySelector<HTMLElement>("[data-share-card]");
        if (card) card.style.transform = "none";
        doc.querySelectorAll<HTMLElement>("[data-xfix]").forEach((el) => {
          const size = parseFloat(doc.defaultView?.getComputedStyle(el).fontSize ?? "") || 12;
          el.style.position = "relative";
          el.style.top = `${-EXPORT_TEXT_LIFT * size}px`;
        });
      },
    });
    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
  }, []);

  const openRankingsImage = useCallback(async () => {
    const blob = shareBlobRef.current ?? (await renderRankingsImage().catch(() => null));
    if (!blob) {
      showToast(copy.toast.imageFailed);
      return;
    }
    setShareFallbackUrl(URL.createObjectURL(blob));
  }, [renderRankingsImage, showToast]);
  const closeRankingsImage = useCallback(() => {
    setShareFallbackUrl((url) => {
      if (url) URL.revokeObjectURL(url);
      return null;
    });
  }, []);

  const downloadRankingsImage = useCallback(async () => {
    const blob = shareBlobRef.current ?? (await renderRankingsImage().catch(() => null));
    if (!blob) {
      showToast(copy.toast.imageFailed);
      return;
    }
    const slug = state.sessionName.replace(/^\s*smash\s*match\b[\s·\-–—:|]*/i, "").trim().replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
    const fileName = (slug || "gobadmin") + "-rankings.png";
    const file = new File([blob], fileName, { type: "image/png" });
    // Phones: the share sheet has "Save Image", WhatsApp, Instagram…
    const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
    if (nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: copy.toast.sharedTitle });
        return;
      } catch (err) {
        if ((err as Error).name === "AbortError") return; // closed the sheet: nothing went wrong
      }
    }
    // iPhones that can't share files can't save from a page at all: show the
    // picture so it can be pressed and held.
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const url = URL.createObjectURL(blob);
    if (isIOS) {
      setShareFallbackUrl(url);
      return;
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a); // some browsers ignore a link that isn't in the page
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    showToast(copy.toast.imageSaved);
  }, [renderRankingsImage, state.sessionName, showToast]);

  // ---- partner requests --------------------------------------------
  const onRequestAChange = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => setState((s) => ({ ...s, requestA: e.target.value })), []);
  const onRequestBChange = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => setState((s) => ({ ...s, requestB: e.target.value })), []);
  const onAddPartnerRequest = useCallback(() => {
    const requestA = state.requestA;
    const requestB = state.requestB;
    if (!requestA || !requestB || requestA === requestB) {
      showToast(copy.toast.pickTwo);
      return;
    }
    setState((s) => ({ ...s, requestedPairs: [...s.requestedPairs, [requestA, requestB]], requestA: "", requestB: "" }));
    showToast(copy.toast.pairSaved);
  }, [state.requestA, state.requestB, showToast]);
  const removeRequestedPair = useCallback(
    (idx: number) => {
      setState((s) => ({ ...s, requestedPairs: s.requestedPairs.filter((_, i) => i !== idx) }));
      showToast(copy.toast.pairRemoved);
    },
    [showToast],
  );

  // ---- courts ---------------------------------------------------------
  const onAddCourt = useCallback(() => {
    if (!canSetup) return;
    setState((s) => {
      if (s.courts.length >= MAX_COURTS) return s;
      const n = s.courts.length + 1;
      // A new court closes when the session's schedule ends, unless told otherwise.
      const closesAt = scheduleEndTime((s.setupOpen ? s.setupSchedule.trim() : "") || s.sessionSchedule);
      return { ...s, courts: [...s.courts, closesAt ? { id: String(n), name: copy.courtName(String(n)), closesAt } : { id: String(n), name: copy.courtName(String(n)) }] };
    });
    showToast(copy.toast.courtAdded);
  }, [canSetup, showToast]);
  const onRemoveCourt = useCallback(() => {
    if (!canSetup || state.courts.length <= 1) return;
    const last = state.courts[state.courts.length - 1];
    const busy = state.matches.some((m) => m.status === "in_progress" && m.courtId === last.id);
    if (busy) {
      showToast(copy.toast.finishFirst(last.name));
      return;
    }
    setState((s) => ({ ...s, courts: s.courts.slice(0, -1) }));
    showToast(copy.toast.courtRemoved(last.name));
  }, [canSetup, state.courts, state.matches, showToast]);

  // Temporarily takes a court out of rotation (wet floor, net down) without
  // losing it outright the way Remove would — its name/id/history stay put,
  // and it simply stops being offered a suggestion until resumed. Refuses
  // to pause a court that's mid-match, since there'd be nowhere for that
  // match to go; resuming is always allowed.
  const togglePauseCourt = useCallback(
    (courtId: string) => {
      const court = state.courts.find((c) => c.id === courtId);
      if (!court) return;
      if (!court.paused) {
        const busy = state.matches.some((m) => m.status === "in_progress" && m.courtId === courtId);
        if (busy) {
          showToast(copy.toast.finishOrCancel(court.name));
          return;
        }
      } else if (isCourtPastClosing(court, new Date())) {
        // Resuming a court past its closing time would only pause it again on
        // the next tick; running it later takes an explicit Keep open.
        showToast(copy.toast.courtClosedKeep(court.name, court.closesAt ?? ""));
        return;
      }
      setState((s) => ({
        ...s,
        courts: s.courts.map((c) => (c.id !== courtId ? c : c.paused ? resumeCourt(c) : { ...c, paused: true })),
      }));
      showToast(court.paused ? copy.toast.courtResumed(court.name) : copy.toast.courtPaused(court.name));
    },
    [state.courts, state.matches, showToast],
  );

  // A court's closing time: within 15 minutes of it the court stops being
  // offered new matches, and once its last match is over it pauses itself.
  // Empty (or malformed) input clears it; any change drops an earlier "keep
  // open" choice, which was about the old time.
  const setCourtClosesAt = useCallback((courtId: string, value: string) => {
    if (!canSetup) return;
    const closesAt = parseClockTime(value) === null ? undefined : value;
    setState((s) => ({
      ...s,
      courts: s.courts.map((c) => {
        if (c.id !== courtId) return c;
        const next = { ...c, closesAt };
        delete next.keepOpenFor;
        delete next.keepOpenBase;
        // an absent key, not `undefined` — Firebase rejects undefined values
        if (!closesAt) delete next.closesAt;
        return next;
      }),
    }));
  }, [canSetup]);

  // Keep open: one more match may start on this court; when it is over the
  // court closes as scheduled. Pressing it again while that match runs allows another.
  const keepOpenPastClosing = useCallback((courtId: string) => {
    setState((s) => ({ ...s, courts: s.courts.map((c) => (c.id === courtId ? keepCourtOpen(c, s.matches) : c)) }));
  }, []);

  // ---- session lifecycle ------------------------------------------------
  const openEndConfirm = useCallback(() => {
    if (canSetup) setState((s) => ({ ...s, confirmAction: "end" }));
  }, [canSetup]);
  /** Takes an ended night back to live, from the results screen, until a new session starts. Every match and player is
   * as it was when it ended; only a match that was still on court then stays cancelled. The live link follows through
   * the ordinary save, so people watching it see the live session again. */
  const reopenSession = useCallback(() => {
    if (!canSetup) return;
    setState((s) => (s.sessionEnded && !s.setupBackup ? { ...s, sessionEnded: false } : s));
    showToast(copy.toast.sessionReopened);
  }, [canSetup, showToast]);
  const openResetConfirm = useCallback(() => {
    if (canSetup) setState((s) => ({ ...s, confirmAction: "reset" }));
  }, [canSetup]);
  const openDeleteMatchConfirm = useCallback(
    (matchId: string) => setState((s) => ({ ...s, confirmAction: "deleteMatch", pendingDeleteMatchId: matchId })),
    [],
  );
  const closeConfirm = useCallback(() => setState((s) => ({ ...s, confirmAction: null, pendingDeleteMatchId: null })), []);
  const confirmActionRun = useCallback(() => {
    const now = Date.now();
    const deleting = state.confirmAction === "deleteMatch" ? state.matches.find((m) => m.id === state.pendingDeleteMatchId) : undefined;
    // Erasing the results keeps a copy of the night in Past sessions first, when at least one match was finished.
    // The link stays the same and goes on to show the new results, so the copy can't offer it (`linkMoved`).
    // The costs go with the copy, under the copy's id; with no copy they are cleared, so the next night on this link starts with none.
    if (state.confirmAction === "reset") {
      const s0 = stateRef.current;
      let copyId: string | null = null;
      if (state.matches.some((m) => m.status === "completed")) {
        copyId = newId("n", now);
        const ended = endNightState(s0.players, s0.matches);
        updateLibrary((l) => addPastSession(l, snapshotNight({ state: { ...s0, players: ended.players, matches: ended.matches }, sessionId: s0.sessionId, now, savedFrom: "erase", linkMoved: true, id: copyId ?? undefined })));
      }
      costsApi.current?.update((book) => moveNightCosts(book, "n" + s0.sessionId, copyId, now));
    }
    setState((s) => {
      if (s.confirmAction === "end") {
        // Any match still in progress at end-of-session never counted toward
        // completedCount (only a genuine save-final does that), so dropping
        // it here doesn't need a completedCount adjustment — but it DOES
        // still need its rotation-fairness effects undone, same as
        // cancelling it individually would (see "deleteMatch" below).
        // Reversed newest-first so a nested unwind (two courts starting
        // close together, each recording the other's players in its own
        // snapshot) restores correctly.
        const ended = endNightState(s.players, s.matches);
        return { ...s, players: ended.players, matches: ended.matches, sessionEnded: true, confirmAction: null };
      }
      if (s.confirmAction === "reset") {
        return {
          ...s,
          matches: [],
          players: resetPlayersForNewSession(s.players),
          // "Kept open for 1 more match" belonged to the matches that were just erased
          courts: s.courts.map((c) => {
            const next = { ...c };
            delete next.keepOpenFor;
            delete next.keepOpenBase;
            return next;
          }),
          completedCount: 0,
          sessionEnded: false,
          requestedPairs: [],
          suggestSeed: {},
          photoReminderShown: false,
          queue: [],
          confirmAction: null,
        };
      }
      if (s.confirmAction === "deleteMatch") {
        const target = s.matches.find((m) => m.id === s.pendingDeleteMatchId);
        if (!target) return { ...s, confirmAction: null, pendingDeleteMatchId: null };
        return {
          ...s,
          matches: s.matches.filter((m) => m.id !== target.id),
          // A completed match already counted toward completedCount; an
          // in-progress one never did, so only back it out in that case.
          completedCount: target.status === "completed" ? Math.max(0, s.completedCount - 1) : s.completedCount,
          // Cancelling a match that never actually finished should restore
          // the rotation priority everyone had right before it started —
          // otherwise a mis-started match leaves permanent fairness drift
          // even after being cancelled. A completed match's players really
          // did play, so deleting its *result* never touches rotation state.
          players: target.status === "in_progress" ? cancelMatchPlayers(s.players, target, now) : s.players,
          // and the partner requests it had used go back on the list
          requestedPairs: target.status === "in_progress" ? restoreRequests(s.requestedPairs, target.requests) : s.requestedPairs,
          confirmAction: null,
          pendingDeleteMatchId: null,
          // If the deleted match happened to be open in the scorekeeper,
          // close that too rather than pointing it at a match that no longer exists.
          scorekeeperMatchId: s.scorekeeperMatchId === target.id ? null : s.scorekeeperMatchId,
        };
      }
      return s;
    });
    if (state.confirmAction === "reset") showToast(copy.toast.sessionReset);
    if (deleting) showToast(deleting.status === "in_progress" ? copy.toast.matchCancelled : copy.toast.matchDeleted);
  }, [state.confirmAction, state.matches, state.pendingDeleteMatchId, showToast, updateLibrary]);

  const openSetup = useCallback(() => {
    if (!canSetup) return;
    const s = stateRef.current;
    if (s.setupOpen) return;
    // Scoring mode and points start from last time (the wizard still lets them change). A first run has no last time.
    const open = { setupOpen: true, setupStep: 0 as const, setupName: "", setupSchedule: "", setupResultMode: (isFirstRun(s.players.length, s.courts.length) ? "score" : s.sessionResultMode) as ResultMode, setupPointsTo: pointsToOf(s.pointsTo) };
    // Nothing set up yet: there is nothing to put away.
    // (Not ended either, so the wizard shows instead of the Session complete screen.)
    if (isFirstRun(s.players.length, s.courts.length)) {
      setState((cur) => ({ ...cur, ...open, sessionEnded: false, setupBackup: null }));
      return;
    }
    // New Session starts from nothing: roster, courts, name and schedule too. Only the PIN carries over; the link doesn't
    // (see `finishSetup`). Until Start is pressed nothing is saved or sent for the new night: the night put away in
    // setupBackup is still what the phone saves and what its link shows, so closing the wizard, or a reload, brings it back.
    setState((cur) => ({
      ...cur,
      ...open,
      setupBackup: {
        players: cur.players,
        matches: cur.matches,
        courts: cur.courts,
        completedCount: cur.completedCount,
        sessionName: cur.sessionName,
        sessionSchedule: cur.sessionSchedule,
        sessionEnded: cur.sessionEnded,
        sessionResultMode: cur.sessionResultMode,
        requestedPairs: cur.requestedPairs,
        queue: cur.queue,
        photoReminderShown: cur.photoReminderShown,
      },
      players: [],
      matches: [],
      // last time's courts, by name: a closing time, a pause or a "kept open" belonged to last night's booking
      courts: cur.courts.map((c) => ({ id: c.id, name: c.name })),
      completedCount: 0,
      sessionName: copy.defaultSessionName,
      sessionSchedule: "",
      sessionEnded: false,
      sessionResultMode: "score",
      requestedPairs: [],
      queue: [],
      suggestSeed: {},
      photoReminderShown: false,
      scorekeeperMatchId: null,
      editCourtId: null,
      editQueueIndex: null,
      requestA: "",
      requestB: "",
    }));
  }, [canSetup]);
  /** "Same as last session": puts last time's players in the New session wizard, checked in as expected with fresh
   * stats. Anyone already added (by name) is kept as they are, so pressing it twice, or after adding someone by hand,
   * never doubles a name. */
  const sameAsLastSession = useCallback(
    () =>
      setState((cur) => {
        const last = cur.setupBackup?.players;
        if (!last) return cur;
        const names = new Set(cur.players.map((p) => p.name.trim().toLowerCase()));
        const ids = new Set(cur.players.map((p) => p.id));
        const add = resetPlayersForNewSession(last).filter((p) => !names.has(p.name.trim().toLowerCase()) && !ids.has(p.id));
        return add.length ? { ...cur, players: [...cur.players, ...add] } : cur;
      }),
    [],
  );
  const closeSetup = useCallback(
    () =>
      setState((s) => {
        const closed = { ...s, setupOpen: false, setupStep: 0 as const, setupName: "", setupSchedule: "", setupBackup: null };
        return s.setupBackup ? { ...closed, ...s.setupBackup } : closed;
      }),
    [],
  );
  const setupNext = useCallback(
    () =>
      setState((s) => {
        const step = Math.min(3, s.setupStep + 1) as AppState["setupStep"];
        if (step !== 2) return { ...s, setupStep: step };
        // Arriving at Courts: any court without a closing time gets the schedule's end time.
        const closesAt = scheduleEndTime(s.setupSchedule.trim() || s.sessionSchedule);
        return { ...s, setupStep: step, courts: closesAt ? s.courts.map((c) => (c.closesAt ? c : { ...c, closesAt })) : s.courts };
      }),
    [],
  );
  const setupBack = useCallback(() => setState((s) => ({ ...s, setupStep: Math.max(0, s.setupStep - 1) as AppState["setupStep"] })), []);
  const onSetupNameChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => setState((s) => ({ ...s, setupName: e.target.value })), []);
  const onSetupScheduleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => setState((s) => ({ ...s, setupSchedule: e.target.value })), []);
  const setSetupResultMode = useCallback((mode: ResultMode) => setState((s) => ({ ...s, setupResultMode: mode })), []);
  const setSetupPointsTo = useCallback((to: PointsTo) => setState((s) => ({ ...s, setupPointsTo: to })), []);
  // for matches started from now on; each match keeps the rule it started with
  const setPointsTo = useCallback((to: PointsTo) => setState((s) => ({ ...s, pointsTo: to })), []);
  const commitSetup = useCallback((nextId: string | null) => {
    const s = stateRef.current;
    // A 4-digit PIN from before is replaced by a 6-digit one when the next
    // session starts. The ownership effect pushes it to Firebase, which the
    // rules allow for the owner.
    const freshPin = needsPinUpgrade(s.sessionPin) ? generateSessionPin() : null;
    const sessionPin = freshPin ?? s.sessionPin;
    let sessionId = s.sessionId;
    const b = s.setupBackup;
    if (b && !isRemoteMode) {
      // A new session is a new night with its own live link; the old night keeps its link and shows its final result there.
      const now = Date.now();
      const final = finalCopy(persistedOf({ ...s, ...b }));
      // 1. keep the night in Past sessions (the phone's own library), with every match
      if (final.matches.length > 0) {
        updateLibrary((l) =>
          addPastSession(l, snapshotNight({ state: { players: final.players, matches: final.matches, courts: final.courts, sessionName: final.sessionName, sessionSchedule: final.sessionSchedule, sessionResultMode: final.sessionResultMode, pointsTo: final.pointsTo }, sessionId: s.sessionId, now, savedFrom: "new", id: "n" + s.sessionId })),
        );
      }
      // 2. queue its final copy for the old link, built on what this phone last knew the server held. It stays in the
      //    outbox until Firebase has accepted it, so being offline right now, or closing the app, loses nothing.
      //    (Without live sharing set up there is no link to send it to.)
      if (firebaseConfigured) {
        const known = takeSyncBase();
        const sameLink = known.sessionId === s.sessionId;
        enqueueOutbox({ sessionId: s.sessionId, base: sameLink ? known.base : null, baseRev: sameLink ? known.baseRev : 0, final, queuedAt: now });
      }
      // 3. the new night gets a new link (in a group, the one this phone just made the group's current session)
      sessionId = nextId ?? newSessionId();
    }
    saveIdentity({ sessionId, sessionPin });
    setState((cur) => ({
      ...cur,
      sessionId,
      sessionPin,
      newLinkUrl: sessionId !== cur.sessionId ? shareLinkFor(sessionId) : cur.newLinkUrl,
      setupOpen: false,
      setupStep: 0,
      setupName: "",
      setupSchedule: "",
      setupBackup: null,
      sessionEnded: false,
      sessionName: newNightName(cur),
      sessionSchedule: cur.setupSchedule.trim() ? cur.setupSchedule.trim() : cur.sessionSchedule,
      sessionResultMode: cur.setupResultMode,
      pointsTo: pointsToOf(cur.setupPointsTo),
    }));
    if (sessionId !== s.sessionId) sendOutbox();
    showToast(copy.toast.newSessionStarted);
  }, [isRemoteMode, showToast, takeSyncBase, updateLibrary, sendOutbox]);

  // ---- a group's one current session ---------------------------------------------------
  /** Moves this phone onto the group's current night, which the other phone started. The night it leaves is kept first: in Past
   * sessions (under an id made from its link, so both phones saving the same night keep one) and as a final copy for its link. */
  const adoptGroupSession = useCallback(
    (id: string, message: string = copy.cohost.switched) => {
      if (adoptingRef.current === id) return;
      adoptingRef.current = id;
      const s = stateRef.current;
      const now = Date.now();
      if (!isFirstRun(s.players.length, s.courts.length)) {
        const final = finalCopy(persistedOf(nightState(s)));
        if (final.matches.length > 0) {
          updateLibrary((l) =>
            addPastSession(l, snapshotNight({ state: { players: final.players, matches: final.matches, courts: final.courts, sessionName: final.sessionName, sessionSchedule: final.sessionSchedule, sessionResultMode: final.sessionResultMode, pointsTo: final.pointsTo }, sessionId: s.sessionId, now, savedFrom: "new", id: "n" + s.sessionId })),
          );
        }
        if (firebaseConfigured) {
          const known = takeSyncBase();
          const sameLink = known.sessionId === s.sessionId;
          enqueueOutbox({ sessionId: s.sessionId, base: sameLink ? known.base : null, baseRev: sameLink ? known.baseRev : 0, final, queuedAt: now });
        }
      }
      saveIdentity({ sessionId: id, sessionPin: s.sessionPin });
      setState((cur) => ({ ...cur, ...BLANK_NIGHT, suggestSeed: {}, sessionId: id, setupOpen: false, setupStep: 0, setupBackup: null, newLinkUrl: null, scorekeeperMatchId: null, editCourtId: null, editQueueIndex: null, confirmAction: null }));
      sendOutbox();
      showToast(message, 5000);
    },
    [showToast, takeSyncBase, updateLibrary, sendOutbox],
  );

  /** Start in a group: first make the new night the group's current session, only if the current one is still the one this
   * phone is on. When both phones start at once exactly one wins; the other follows the winner and says so. Needs a connection
   * (two phones starting without one could each end up on a night of their own). */
  const finishSetup = useCallback(() => {
    const s = stateRef.current;
    const groupId = account.groupId;
    if (!s.setupBackup || isRemoteMode || !groupRole || !groupId) {
      commitSetup(null);
      return;
    }
    if (startingRef.current) return;
    if (!database || !account.connected) {
      showToast(copy.cohost.needsConnection, 6000);
      return;
    }
    startingRef.current = true;
    const next = newSessionId();
    expectedCurrentRef.current = next;
    const expected = account.control ? account.control.currentSessionId : s.sessionId;
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000));
    void Promise.race([claimCurrentSession(database, groupId, expected, next).catch(() => null), timeout])
      .then((res) => {
        if (!res) {
          expectedCurrentRef.current = null;
          showToast(copy.cohost.needsConnection, 6000);
        } else if (res.won) {
          commitSetup(next);
        } else if (res.current && res.current !== stateRef.current.sessionId) {
          expectedCurrentRef.current = null;
          adoptGroupSession(res.current, copy.cohost.startedFirst);
        } else {
          expectedCurrentRef.current = null;
          showToast(copy.cohost.needsConnection, 6000);
        }
      })
      .finally(() => {
        startingRef.current = false;
        // the control listener has seen this phone's own start by now (or will): it is no longer "someone else's"
        setTimeout(() => {
          if (expectedCurrentRef.current === next) expectedCurrentRef.current = null;
        }, 3000);
      });
  }, [account.groupId, account.connected, account.control, isRemoteMode, groupRole, commitSetup, adoptGroupSession, showToast]);

  // Both phones follow the group's current session: when the other phone starts a new night, this one moves onto it.
  const control = account.control;
  const groupIdNow = account.groupId;
  useEffect(() => {
    if (isRemoteMode || !groupRole || !groupIdNow || !control) return;
    const mineId = stateRef.current.sessionId;
    if (adoptingRef.current === mineId) adoptingRef.current = null;
    const current = control.currentSessionId;
    if (current === mineId || (expectedCurrentRef.current !== null && current === expectedCurrentRef.current)) return;
    if (current === null) {
      // the group has no current session yet: the owner's night becomes it
      if (groupRole === "owner" && database && !isFirstRun(stateRef.current.players.length, stateRef.current.courts.length)) void claimCurrentSession(database, groupIdNow, null, mineId).catch(() => undefined);
      return;
    }
    adoptGroupSession(current);
  }, [isRemoteMode, groupRole, groupIdNow, control, adoptGroupSession]);
  // openSetup clears sessionEnded itself, after keeping the ended night in
  // setupBackup, so closing the wizard goes back to Session complete instead
  // of reopening that night as live.
  const onStartNewFromReview = openSetup;

  // ------------------------------------------------------------------
  // Derived view models
  // ------------------------------------------------------------------

  // The scheduled end has passed (read in Jakarta time, placed by the latest
  // match or player activity, since the schedule text has no date).
  const scheduleOver = scheduleEnded(state.sessionSchedule, lastActivityMs(state.matches, state.players), Date.now());

  // The night is over, by the umpire ending it or the schedule passing: final lists don't say who is "Behind".
  const nightOver = state.sessionEnded || scheduleOver;

  const standings = useMemo(() => buildStandings(livePlayers, state.sessionResultMode), [livePlayers, state.sessionResultMode]);

  const rankingsVM = useMemo<RankingEntry[]>(() => {
    const rows = standings.rows;
    const needsGames = rankMinGames(standings.maxGames);
    const mostPlayed = mostMatchesPlayed(livePlayers);
    // Same score as a neighbour: say who is ahead, and on what.
    const tieNote = (i: number): string | null => {
      const cur = rows[i];
      const prev = rows[i - 1];
      const next = rows[i + 1];
      if (prev?.section === "ranked") {
        const key = tieBreakReason(prev.player, cur.player);
        if (key) return copy.rankings.tie.below(prev.player.name, key);
      }
      if (next?.section === "ranked") {
        const key = tieBreakReason(cur.player, next.player);
        if (key) return copy.rankings.tie.above(next.player.name, key);
      }
      return null;
    };
    const noteFor = (i: number): string | null => {
      const { player: p, section } = rows[i];
      if (section === "ranked") return null;
      if (state.sessionResultMode === "none") return null;
      if (section === "notRanked") return copy.rankings.guestShort;
      return copy.rankings.needsMatches(needsGames - p.rankGames);
    };
    return rows.map(({ player: p, rank, medal, section }, i) => ({
      id: p.id,
      rank,
      medal,
      section,
      note: noteFor(i),
      tieNote: rows[i].section === "ranked" ? tieNote(i) : null,
      minMatches: needsGames,
      matchesPlayed: p.games,
      // a player who hasn't checked in and hasn't played isn't behind, they're not here yet
      behind: !nightOver && (p.status !== "expected" || p.games > 0) && isBehind(p, mostPlayed),
      inRankings: p.inRankings !== false,
      onToggleCounted: canSetup ? () => setPlayerCounted(p.id, p.inRankings === false) : null,
      name: p.name,
      level: p.level,
      tierText: tierLabel(p),
      initials: initialsFor(p.name),
      played: p.rankGames,
      mostGames: standings.maxGames,
      wins: p.wins,
      losses: p.losses,
      score: scoreLabel(p),
      winPct: p.rankGames > 0 ? Math.round((p.wins / p.rankGames) * 100) : 0,
      oppEdge: p.oppEdge,
      pointsPct: state.sessionResultMode === "score" ? Math.round(pointsShare(p) * 100) : null,
      pointsFor: p.pointsFor,
      pointsAgainst: p.pointsAgainst,
      partnersCount: p.partnersCount,
      diffLabel: p.diff >= 0 ? "+" + p.diff : String(p.diff),
      positiveDiff: p.diff >= 0,
      trendLabel: p.trend > 0 ? "▲" + p.trend : p.trend < 0 ? "▼" + Math.abs(p.trend) : "—",
      trend: p.trend,
      recentForm: p.recentForm,
      favPartner: p.favPartner,
      favPartnerWin: p.favPartnerWin,
      favPartnerGames: p.favPartnerGames,
      toughOpp: p.toughOpp,
      toughOppLoss: p.toughOppLoss,
      toughOppGames: p.toughOppGames,
      onSetLevel: (level) => setPlayerTier(p.id, level),
    }));
  }, [standings, livePlayers, state.sessionResultMode, nightOver, canSetup, setPlayerCounted, setPlayerTier]);

  // The tier-balance note names tiers, which the read-only Player view hides
  // everywhere else — so it's dropped from the reason line there.
  const hideTiers = isRemoteMode && remoteRole === "player";
  const suggestionReason = useCallback(
    (sug: Suggestion) => [...liveReasons(sug.reasons, sug.waitLead, livePlayers), ...(sug.balanceNote && !hideTiers ? [sug.balanceNote] : [])].join(" · "),
    [hideTiers, livePlayers],
  );

  // Who plays in the next match and who in a match after it, one answer for
  // the queue tags, the queue's preview and a viewer's own line. Every open
  // court's suggestion can start now, so each is "Up next", as its card says;
  // the plan items no court took come after. With no court free, the first of
  // those is next: it takes the first court to free. A court waiting to mix
  // (`waitFor`) isn't offering its four a match: the plan says who plays once
  // the court it waits for is done. `groups[0]` is everyone in a next match,
  // then one entry per later match.
  const upcoming = useMemo(() => {
    const onCourts = Object.values(suggestions).flatMap((sg) => (sg && !sg.waitFor ? [sg] : []));
    const used = new Set(onCourts.flatMap((sg) => (sg.queueIndex !== undefined ? [sg.queueIndex] : [])));
    const left = plan.flatMap((item, index) => (used.has(index) ? [] : [{ index, ids: [...item.team1, ...item.team2] }]));
    const groups = onCourts.length > 0 ? [onCourts.flatMap((sg) => sg.four.map((p) => p.id)), ...left.map((l) => l.ids)] : left.map((l) => l.ids);
    const nextIndex = onCourts.length > 0 ? null : (left[0]?.index ?? null);
    return { used, groups, nextIndex };
  }, [suggestions, plan]);

  // The court that has been playing longest (it started first): its four are
  // the ones planned into "Then", so the umpire can tell them early. While a
  // free court waits for it to mix, some of them are in the next match instead.
  const longestRunning = state.matches.find((m) => m.status === "in_progress") ?? null;
  const longestFour = longestRunning ? [...longestRunning.t1, ...longestRunning.t2] : [];
  const playsAgainAt = longestRunning ? upcoming.groups.findIndex((ids) => ids.some((id) => longestFour.includes(id))) : -1;
  const playsAgain: CourtViewModel["playsAgain"] = playsAgainAt === 0 ? "next" : playsAgainAt > 0 ? "afterNext" : undefined;

  /** Whether this phone has real points to show for a running match. The phone that runs the night (the owner) always
   * does; a phone that only follows it knows them once an entry came through `live` or the points moved off 0–0, and
   * until then shows "In play": a 0–0 there could be a stale copy of a match that is already well on. */
  const pointsKnownFor = useCallback((m: Match) => !isRemoteMode || liveIds.has(m.id) || m.s1 + m.s2 > 0, [isRemoteMode, liveIds]);

  // "Assign players manually" needs somebody to assign: at least 4 on the night, checked in or not (QA TC-71)
  const enoughToAssign = state.players.filter((p) => p.status !== "left").length >= 4;
  const courtsVM = useMemo<CourtViewModel[]>(() => {
    const claimed: string[] = [];
    const now = new Date();
    return state.courts.map((court) => {
      const activeMatch = state.matches.find((m) => m.status === "in_progress" && m.courtId === court.id);
      if (activeMatch) {
        const resultMode = activeMatch.resultMode ?? "score";
        // "Score needed" (the target-reached nudge) only makes sense when
        // there's a real running score to reach a target with — winner/none
        // modes complete in one tap, they never sit in that in-between state.
        const over = resultMode === "score" && isOverTarget(activeMatch.s1, activeMatch.s2, pointsToOf(activeMatch.pointsTo));
        const t1 = teamNames(activeMatch.t1, livePlayers);
        const t2 = teamNames(activeMatch.t2, livePlayers);
        return {
          id: court.id,
          name: court.name,
          closesAt: court.closesAt,
          state: over ? "scoreNeeded" : "playing",
          ...(court.id === longestRunning?.courtId && playsAgain ? { playsAgain } : {}),
          match: {
            matchNumber: activeMatch.num,
            elapsed: formatElapsed(activeMatch, Date.now(), state.tick),
            t1p1: t1[0],
            t1p2: t1[1],
            t2p1: t2[0],
            t2p2: t2[1],
            s1: activeMatch.s1,
            s2: activeMatch.s2,
            pointsKnown: pointsKnownFor(activeMatch),
            resultMode,
            onEnterScore: () => openScorekeeper(activeMatch.id),
            onWinT1: () => quickWin(activeMatch.id, "t1"),
            onWinT2: () => quickWin(activeMatch.id, "t2"),
            onQuickFinish: () => quickFinish(activeMatch.id),
          },
          suggestion: null,
          onNextMatch: nextMatchAllowed(court, state.matches, now, state.sessionEnded) ? () => openNextMatch(court.id, activeMatch.id) : undefined,
        };
      }
      if (court.paused) {
        return {
          id: court.id,
          name: court.name,
          closesAt: court.closesAt,
          state: "paused",
          suggestion: null,
          // Past closing time a plain resume would just pause again; the way
          // back is Keep open, for one more match.
          pastClosing: isCourtPastClosing(court, now) ? { closesAt: court.closesAt ?? "", onKeepOpen: () => keepOpenPastClosing(court.id) } : undefined,
          onTogglePause: () => togglePauseCourt(court.id),
        };
      }
      if (isCourtClosingSoon(court, state.matches, now)) {
        // Too close to closing for a new match to finish; it claims nobody, so
        // the other courts get those players. Starting anyway is the organizer's call.
        return {
          id: court.id,
          name: court.name,
          closesAt: court.closesAt,
          state: "available",
          suggestion: null,
          closingSoon: { closesAt: court.closesAt ?? "", onKeepOpen: () => keepOpenPastClosing(court.id) },
          onTogglePause: () => togglePauseCourt(court.id),
        };
      }
      const suggestion = suggestions[court.id] ?? null;
      if (suggestion) claimed.push(...suggestion.four.map((p) => p.id));
      // Same pool buildSuggestion itself computes (ready, unskipped, not
      // already playing, minus whoever earlier courts already claimed) —
      // recomputed here only to report the exact shortfall when it comes
      // back empty, never to second-guess whether a suggestion exists.
      const eligibleCount = suggestion ? 0 : readyPoolFn(livePlayers, state.matches).filter((p) => !claimed.includes(p.id)).length;
      return {
        id: court.id,
        name: court.name,
        closesAt: court.closesAt,
        state: "available",
        keptOpen: isCourtKeptOpen(court, state.matches, now),
        suggestion: suggestion
          ? {
              team1Label: suggestion.team1.map((p) => p.name).join(" & "),
              team2Label: suggestion.team2.map((p) => p.name).join(" & "),
              reason: suggestionReason(suggestion),
              locked: suggestion.queueIndex !== undefined && suggestion.queueIndex < state.queue.length,
              ...(suggestion.waitFor ? { waitFor: state.courts.find((c) => c.id === suggestion.waitFor)?.name ?? suggestion.waitFor } : {}),
              onStart: () => startMatch(court.id),
              onRegenerate: suggestion.queueIndex !== undefined ? () => shuffleQueue(suggestion.queueIndex as number) : () => rerollSuggestion(court.id),
            }
          : null,
        insufficientPlayers: suggestion ? undefined : { eligibleCount, missing: Math.max(0, 4 - eligibleCount) },
        canAssign: enoughToAssign,
        // Always available on an open court — manual assignment doesn't
        // depend on a suggestion existing.
        onEdit: () => openEdit(court.id),
        onTogglePause: () => togglePauseCourt(court.id),
      };
    });
  }, [
    state.courts,
    state.matches,
    state.queue.length,
    pointsKnownFor,
    livePlayers,
    suggestions,
    state.tick,
    keepOpenPastClosing,
    openScorekeeper,
    startMatch,
    rerollSuggestion,
    shuffleQueue,
    longestRunning?.courtId,
    playsAgain,
    openEdit,
    openNextMatch,
    state.sessionEnded,
    togglePauseCourt,
    quickWin,
    quickFinish,
    suggestionReason,
    enoughToAssign,
  ]);

  // The plan under the courts, minus the matches a free court has already
  // taken. "Then" says where its players come from when some of them are on
  // the court that will have finished by then (the (index)-th longest running).
  // The first `state.queue.length` are locked; the rest are previews.
  const queueVM = useMemo<QueueEntry[]>(() => {
    const { used, nextIndex } = upcoming;
    const names = (ids: readonly string[]) => ids.map((id) => livePlayers.find((p) => p.id === id)?.name ?? "?").join(" & ");
    const running = state.matches.filter((m) => m.status === "in_progress"); // in the order they started
    return plan.flatMap((item, index) => {
      if (used.has(index)) return [];
      const from = index >= 1 ? running[index - 1] : undefined;
      const fromCourt = from && [...item.team1, ...item.team2].some((id) => [...from.t1, ...from.t2].includes(id)) ? state.courts.find((c) => c.id === from.courtId) : undefined;
      const playedMin = from ? Math.floor(matchElapsedSeconds(from, Date.now(), state.tick) / 60) : 0;
      const locked = index < state.queue.length;
      return [
        {
          index,
          label: index === nextIndex ? copy.session.upNextFirstCourt : copy.session.thenNextCourt,
          next: index === nextIndex,
          detail: fromCourt ? copy.session.includesCourt(fromCourt.name, index === 1, playedMin) : null,
          team1Label: names(item.team1),
          team2Label: names(item.team2),
          reason: [...liveReasons(item.reasons, item.waitLead, livePlayers), ...(item.balanceNote && !hideTiers ? [item.balanceNote] : [])].join(" · "),
          locked,
          onShuffle: () => shuffleQueue(index),
          ...(locked ? { onEdit: () => openEditQueue(index) } : {}),
        },
      ];
    });
  }, [upcoming, plan, state.queue.length, state.matches, state.courts, state.tick, livePlayers, hideTiers, shuffleQueue, openEditQueue]);

  const managePlayersVM = useMemo<ManagePlayerEntry[]>(() => {
    const liveGames = (id: string) => livePlayers.find((x) => x.id === id)?.games ?? 0;
    return [...state.players]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => {
        const playing = isPlaying(p.id);
        let statusLabel: string;
        let statusTone: ManagePlayerEntry["statusTone"] = "default";
        let actions: ManagePlayerEntry["actions"] = [];
        // "Playing" wins over every other status, including "left" — a
        // player who tapped Leave mid-match is still occupying a court
        // right now, and Manage shouldn't claim otherwise until they're done.
        if (playing) {
          statusLabel = p.status === "left" ? copy.status.onCourtLeavingMatch : copy.status.onCourt;
          statusTone = "accent";
          // Can't be rested or removed mid-match, so the choice waits for the
          // match to be saved or cancelled; choosing it again takes it back.
          if (p.status !== "left") {
            if (p.afterMatch === "rest") {
              statusLabel = copy.status.onCourtRestingMatch;
              actions = [{ label: copy.status.cancel, onClick: () => setAfterMatch(p.id, null) }];
            } else if (p.afterMatch === "left") {
              statusLabel = copy.status.onCourtLeavingMatch;
              actions = [{ label: copy.status.cancel, onClick: () => setAfterMatch(p.id, null) }];
            } else {
              actions = [
                { label: copy.status.restAfter, onClick: () => setAfterMatch(p.id, "rest") },
                { label: copy.status.leaveAfter, onClick: () => setAfterMatch(p.id, "left") },
              ];
            }
          }
        } else if (p.status === "left") {
          statusLabel = copy.status.left;
          // straight after Leave the same button puts them back exactly where they were
          actions = [{ label: canUndoLeave(p, state.matches) ? copy.status.undoLeave : copy.status.rejoin, onClick: () => rejoinPlayer(p.id) }];
        } else if (p.status === "expected") {
          statusLabel = copy.status.notCheckedIn;
          statusTone = "warning";
          actions = [{ label: copy.status.checkIn, onClick: () => checkIn(p.id) }];
        } else if (p.status === "paused") {
          // "Resting" reads as its own state (matches how the audit's
          // Waiting/Playing/Resting/Left model names it); other pause
          // reasons are less common exceptions, so they keep the explicit label.
          statusLabel = p.pauseReason === "rest" || !p.pauseReason ? copy.status.resting : copy.status.restingBecause(PAUSE_LABELS[p.pauseReason] || copy.pauseLabels.rest);
          actions = [{ label: copy.session.backToQueue, onClick: () => resumePlayer(p.id) }];
          if (liveGames(p.id) === 0) actions.push({ label: copy.status.notHereYet, onClick: () => uncheckIn(p.id) });
        } else if (isSkipping(p, state.matches)) {
          statusLabel = copy.status.skippingNext;
          statusTone = "warning";
          actions = [{ label: copy.status.cancelSkip, onClick: () => cancelSkip(p.id) }];
        } else {
          statusLabel = p.isHost ? copy.session.hostLater : copy.status.inQueue(p.skipped);
          statusTone = "warning";
          actions = [{ label: copy.status.leave, onClick: () => leavePlayer(p.id) }];
          // checked in by mistake and not played yet
          if (liveGames(p.id) === 0) actions.push({ label: copy.status.notHereYet, onClick: () => uncheckIn(p.id) });
        }
        const live = livePlayers.find((x) => x.id === p.id) ?? p;
        return {
          id: p.id,
          name: p.name,
          level: p.level,
          tierText: tierLabel(p),
          statusLabel,
          statusTone,
          actions,
          isHost: Boolean(p.isHost),
          inRankings: p.inRankings !== false,
          gamesLabel: copy.status.gamesLabel(live.games),
          onSave: (name: string, level: SkillLevel, isHost: boolean, inRankings: boolean) => updatePlayer(p.id, name, level, isHost, inRankings),
          onRemove: canRemovePlayer(live, state.matches) ? () => removePlayer(p.id) : null,
        };
      });
  }, [state.players, state.matches, livePlayers, isPlaying, setAfterMatch, uncheckIn, rejoinPlayer, checkIn, resumePlayer, leavePlayer, cancelSkip, updatePlayer, removePlayer]);

  const readyPlayers = useMemo(() => readyPool(), [readyPool]);
  const orderedReady = useMemo(() => playerPriority(readyPlayers), [readyPlayers]);

  const waitingVM = useMemo<WaitingEntry[]>(() => {
    const now = Date.now();
    const queueTagFor = (id: string) => {
      const index = upcoming.groups.findIndex((ids) => ids.includes(id));
      return index === -1 ? undefined : index === 0 ? copy.session.upNext : copy.session.then;
    };
    const reasons = queueReasons({
      ordered: orderedReady,
      plan,
      matches: state.matches,
      requestedPairs: state.requestedPairs,
      singleCourt: openCourts(state.courts, state.matches, new Date()).length === 1,
    });
    // a watcher never learns tiers: "A hard match is planned" reads as balancing to them
    const reasonText = (id: string) => {
      const r = reasons.get(id) ?? null;
      return r === null ? null : copy.session.why[hideTiers && r === "relief" ? "balance" : r];
    };
    return orderedReady.map((p) => ({
        id: p.id,
        name: p.name,
        level: tierLabel(p),
        initials: initialsFor(p.name),
        skipped: p.skipped,
        games: p.games,
        hasStreak: p.consecutiveGames >= 2,
        consec: p.consecutiveGames,
        waitMin: p.idleSince ? Math.max(0, Math.floor((now - p.idleSince) / 60000)) : null,
        note: p.isHost ? copy.session.hostLater : undefined,
        queueTag: queueTagFor(p.id),
        reason: reasonText(p.id),
        watching: !!p.watch,
        onToggleWatch: canSetup ? () => toggleWatch(p.id) : undefined,
        onSkip: () => skipNext(p.id),
        onPause: () => pausePlayer(p.id, "rest"),
      }));
    // state.tick keeps the minutes waited current
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderedReady, plan, upcoming, state.matches, state.requestedPairs, state.courts, hideTiers, state.tick, skipNext, pausePlayer, toggleWatch, canSetup]);

  // Hard matches need four confirmed A or B players (a host or a guessed tier isn't one): the setting says so when there are fewer.
  const upperConfirmed = state.players.filter((p) => p.status === "ready" && !p.isHost && !p.tierUnconfirmed && (p.level === "A" || p.level === "B")).length;

  const notInRotationVM = useMemo<NotInRotationEntry[]>(() => {
    const notInRotation = state.players.filter((p) => p.status === "paused" || (isSkipping(p, state.matches) && p.status === "ready" && !isPlaying(p.id)));
    return notInRotation.map((p) =>
      p.status === "paused"
        ? {
            id: p.id,
            name: p.name,
            tag: p.pauseReason === "rest" || !p.pauseReason ? copy.status.resting : copy.status.restingBecause(PAUSE_LABELS[p.pauseReason] || copy.pauseLabels.rest),
            actionLabel: copy.session.backToQueue,
            onAction: () => resumePlayer(p.id),
          }
        : { id: p.id, name: p.name, tag: copy.session.skippingNext, actionLabel: copy.session.cancelSkip, onAction: () => cancelSkip(p.id) },
    );
  }, [state.players, state.matches, isPlaying, resumePlayer, cancelSkip]);

  const recentResultsVM = useMemo<RecentResultEntry[]>(() => {
    const completed = state.matches.filter((m) => m.status === "completed").slice(-3).reverse();
    return completed.map((m) => {
      const t1 = teamNames(m.t1, state.players);
      const t2 = teamNames(m.t2, state.players);
      const winner: "t1" | "t2" | null = m.s1 === m.s2 ? null : m.s1 > m.s2 ? "t1" : "t2";
      const resultMode = m.resultMode ?? "score";
      return {
        t1Names: t1.join(" & "),
        t2Names: t2.join(" & "),
        score: resultMode === "score" ? m.s1 + "–" + m.s2 : "",
        // an early-ended match has no winner: nobody's record changed
        winner: m.counted === false ? null : winner,
        resultMode,
        notCounted: m.counted === false,
        scorePending: !!m.scorePending,
      };
    });
  }, [state.matches, state.players]);

  // A chronological log of every match this session (in-progress and
  // completed) — replaces the Matches tab's old "suggested next match"
  // cards, which just duplicated what's already on the Session tab's courts.
  // For whoever runs the session: how many of the app's picks were changed (a view-only watcher doesn't need it)
  const pickSummaryText = useMemo(() => {
    const s = runsSession ? pickSummary(state.matches) : null;
    return s ? copy.matches.pickSummary(s.total, s.app, s.shuffled, s.edited, Math.round(s.changedShare * 100)) : null;
  }, [runsSession, state.matches]);

  const matchLogVM = useMemo<MatchLogEntry[]>(() => {
    const now = Date.now();
    return [...state.matches].reverse().map((m) => {
      const court = state.courts.find((c) => c.id === m.courtId);
      const startedAt = matchStartedAt(m);
      const t1 = teamNames(m.t1, state.players);
      const t2 = teamNames(m.t2, state.players);
      const resultMode = m.resultMode ?? "score";
      const winner: "t1" | "t2" | null = m.status === "completed" && m.counted !== false && m.s1 !== m.s2 ? (m.s1 > m.s2 ? "t1" : "t2") : null;
      return {
        id: m.id,
        courtName: court ? court.name : copy.courtName(m.courtId),
        matchNumber: m.num,
        status: m.status,
        t1Names: t1.join(" & "),
        t2Names: t2.join(" & "),
        score: resultMode === "score" ? (m.status === "in_progress" && !pointsKnownFor(m) ? copy.matches.inPlay : m.s1 + "–" + m.s2) : "",
        winner,
        // A tie is only meaningful where there's a real score to tie with —
        // a "winner only"/"none" match's nominal 0-0/1-0 stand-ins would
        // otherwise get mislabeled as a genuine tied game.
        isTie: m.status === "completed" && m.counted !== false && m.s1 === m.s2 && resultMode === "score",
        resultMode,
        notCounted: m.counted === false,
        scorePending: !!m.scorePending,
        // an open match once the night is over was never finished: not "Live"
        notFinished: m.status === "in_progress" && nightOver,
        startedLabel: startedAt === null ? null : formatAgo(startedAt, now, nightOver),
        onEditScore: () => openScorekeeper(m.id),
        onDelete: () => openDeleteMatchConfirm(m.id),
        ...(m.status === "completed" && resultMode === "winner" && m.counted !== false && !m.scorePending ? { onChangeWinner: () => changeWinner(m.id) } : {}),
      };
    });
    // state.tick keeps "20 min ago" current
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.matches, state.courts, state.players, state.tick, nightOver, openScorekeeper, openDeleteMatchConfirm, changeWinner, pointsKnownFor]);

  const requestedPairsVM = useMemo<RequestedPairEntry[]>(
    () =>
      state.requestedPairs.map((pair, idx) => {
        const a = getPlayer(pair[0]);
        const b = getPlayer(pair[1]);
        // a locked planned match starts as shown, so a request that isn't in it waits for the plan
        const inLocked = state.queue.some((q) => [q.team1, q.team2].some((t) => t.includes(pair[0]) && t.includes(pair[1])));
        const locked = state.queue.length > 0 && !inLocked;
        // about the players first (away, resting, on court, skipping, host); then the locked match, which
        // explains more than "others go first" does (they are in it)
        const base = requestStatus(pair, livePlayers, state.matches);
        const wait = locked && (base === null || base === "streak" || base === "dueFirst") ? ("locked" as const) : base;
        return {
          label: (a ? a.name : "?") + " + " + (b ? b.name : "?"),
          status: wait ? copy.manage.requestWait[wait] : copy.manage.requestNext,
          waiting: wait !== null,
          onRemove: () => removeRequestedPair(idx),
        };
      }),
    [state.requestedPairs, state.queue, state.matches, livePlayers, getPlayer, removeRequestedPair],
  );

  // What the host's picks cost next to the app's pick, as the sheet shows it.
  const editWarnings = useMemo<string[]>(() => {
    if (!state.editCourtId && state.editQueueIndex === null) return [];
    const chosen: HandPick = { t1: [state.editT1A, state.editT1B], t2: [state.editT2A, state.editT2B] };
    // a planned match after the first starts once another has, which breaks every streak
    const afterOtherPlanned = state.editQueueIndex !== null && state.editQueueIndex > 0;
    return handPickWarnings(livePlayers, state.matches, chosen, state.editBaseline, { afterOtherPlanned }).map((w) =>
      w.kind === "waited" ? copy.editMatch.warnWaited(w.people, w.more) : w.kind === "inARow" ? copy.editMatch.warnInARow(w.names) : copy.editMatch.warnUneven(w.chosen, w.even),
    );
  }, [state.editCourtId, state.editQueueIndex, state.editT1A, state.editT1B, state.editT2A, state.editT2B, state.editBaseline, livePlayers, state.matches]);
  // Under the teams: both sides' tiers and whether they are balanced, once all four are chosen. The court card's rule and words.
  const editTeamNote = useMemo<string | null>(() => {
    if (!state.editCourtId && state.editQueueIndex === null) return null;
    const four = [state.editT1A, state.editT1B, state.editT2A, state.editT2B].map((id) => livePlayers.find((p) => p.id === id));
    if (four.some((p) => !p)) return null;
    const [a, b, c, d] = four as Player[];
    return balanceNoteFor([a, b], [c, d]);
  }, [state.editCourtId, state.editQueueIndex, state.editT1A, state.editT1B, state.editT2A, state.editT2B, livePlayers]);
  // The match still running on the court the Next match sheet is open for.
  const editRunning = useMemo(
    () => (state.editEndsMatchId ? (state.matches.find((m) => m.id === state.editEndsMatchId && m.status === "in_progress") ?? null) : null),
    [state.editEndsMatchId, state.matches],
  );
  // The planned matches the sheet can fill itself from; tapping one sets the four slots
  // and counts as the app's own pick, so it brings no warnings.
  const editPlannedChoices = useMemo(() => {
    if (!state.editCourtId && state.editQueueIndex === null) return [];
    return plannedChoices(plan, livePlayers, state.matches, editRunning, state.editBaseline).map((c) => ({
      ...c,
      onUse: () =>
        setState((st) => ({
          ...st,
          editT1A: c.team1[0],
          editT1B: c.team1[1],
          editT2A: c.team2[0],
          editT2B: c.team2[1],
          editBaseline: { t1: [c.team1[0], c.team1[1]], t2: [c.team2[0], c.team2[1]] },
        })),
    }));
  }, [plan, livePlayers, state.matches, state.editCourtId, state.editQueueIndex, state.editBaseline, editRunning]);

  const editablePlayers = useMemo<EditablePlayerOption[]>(() => {
    const picking = state.editCourtId || state.editQueueIndex !== null;
    const inMatch = picking ? [state.editT1A, state.editT1B, state.editT2A, state.editT2B].map((id) => getPlayer(id)).filter((p): p is Player => Boolean(p)) : [];
    // a planned match can use anyone in the rotation, including players on court now
    const pool = state.editQueueIndex !== null ? state.players.filter((p) => p.status === "ready") : readyPlayers;
    // Next match: the four on this court are about to be free, so they can be picked too (after everyone else)
    const finishing = editRunning ? finishingPlayers(livePlayers, editRunning) : [];
    // read from live numbers and in the order the queue is in, so the names read as they were called
    const options = pickerOptions({ pool, placed: inMatch, finishing, live: livePlayers });
    if (state.editQueueIndex === null) return options;
    // A planned match is only kept when all four are free by the time it starts. The ones who aren't are shown apart,
    // disabled, with why, rather than offered and then refused on Save. Whoever is already placed stays tappable (to take back out).
    const busy = busyForPlanned({ index: state.editQueueIndex, plan, matches: state.matches, courts: state.courts, now: new Date() });
    const placed = new Set([state.editT1A, state.editT1B, state.editT2A, state.editT2B]);
    const reasonOf = (id: string) => {
      const b = busy.get(id);
      return b ? (b.kind === "court" ? copy.editMatch.busyCourt(b.courtId) : copy.editMatch.busyPlanned) : undefined;
    };
    const free = options.filter((o) => placed.has(o.id) || !busy.has(o.id));
    const stuck = options.filter((o) => !placed.has(o.id) && busy.has(o.id)).map((o) => ({ ...o, busy: reasonOf(o.id) }));
    return [...free, ...stuck];
  }, [readyPlayers, state.players, state.editCourtId, state.editQueueIndex, state.editT1A, state.editT1B, state.editT2A, state.editT2B, state.matches, state.courts, plan, getPlayer, editRunning, livePlayers]);

  const sk = state.scorekeeperMatchId ? state.matches.find((m) => m.id === state.scorekeeperMatchId) : null;
  const skT1Names = sk ? teamNames(sk.t1, state.players) : ["", ""];
  const skT2Names = sk ? teamNames(sk.t2, state.players) : ["", ""];
  // the match's own rule, so a later edit of a game to 21 isn't judged as a game to 30
  const skPointsTo = pointsToOf(sk?.pointsTo);
  const skGameOver = sk ? isOverTarget(state.scorekeeperT1, state.scorekeeperT2, skPointsTo) : false;
  // A tie can never be a real badminton result — hard-blocked, no override.
  // A score that just hasn't reached the winning threshold yet might still
  // be a real result (an early forfeit/injury with a genuine winner), so
  // that case only gets a soft second-tap confirmation, not a hard block.
  const skIsTie = sk ? state.scorekeeperT1 === state.scorekeeperT2 : false;
  const skCheck = sk ? scoreCheck(state.scorekeeperT1, state.scorekeeperT2, skPointsTo) : "ok";
  const skLikelyIncomplete = skCheck !== "ok";
  const skServer = sk && state.scorekeeperServe ? serverOf(state.scorekeeperServe, { t1: state.scorekeeperT1, t2: state.scorekeeperT2 }) : null;
  const skServe = skServer
    ? { name: (skServer.team === "t1" ? skT1Names : skT2Names)[skServer.player], side: skServer.side, team: skServer.team === "t1" ? ("a" as const) : ("b" as const), player: skServer.player }
    : null;
  // Server unknown (sheet reopened, page reloaded, score typed): the four
  // players to pick from, instead of a guess.
  const skServerChoices =
    sk?.status === "in_progress" && !skServe
      ? ([["t1", 0], ["t1", 1], ["t2", 0], ["t2", 1]] as const).map(([team, index]) => ({
          label: (team === "t1" ? skT1Names : skT2Names)[index],
          onPick: () => skPickServer(team, index),
        }))
      : [];

  const playingCount = useMemo(() => state.players.filter((p) => isPlaying(p.id)).length, [state.players, isPlaying]);
  const pausedCount = useMemo(() => state.players.filter((p) => p.status === "paused").length, [state.players]);

  // A compact "is anyone being neglected" readout — the longest-waiting
  // player and the spread between whoever's played the most vs. least, both
  // computed only from players actually in the rotation (excludes anyone not
  // yet checked in or who's left, since neither has a meaningful wait/game
  // count to compare against everyone else's).
  const sessionHealth = useMemo<SessionHealth>(() => {
    const inRotation = livePlayers.filter((p) => p.status !== "left" && p.status !== "expected");
    const longestWaiter = [...readyPlayers].sort((a, b) => b.skipped - a.skipped)[0] || null;
    const gameCounts = inRotation.map((p) => p.games);
    const gameSpread = gameCounts.length > 0 ? Math.max(...gameCounts) - Math.min(...gameCounts) : 0;
    const longestWaitMatches = longestWaiter ? longestWaiter.skipped : 0;
    return {
      longestWaitName: longestWaiter ? longestWaiter.name : null,
      longestWaitMatches,
      gameSpread,
      minPlayed: gameCounts.length > 0 ? Math.min(...gameCounts) : 0,
      maxPlayed: gameCounts.length > 0 ? Math.max(...gameCounts) : 0,
      hasWarning: longestWaitMatches >= 2 || gameSpread >= 2,
    };
  }, [livePlayers, readyPlayers]);
  // Everyone on the roster by games played, fewest first, so a player who is
  // being left behind is easy to spot: ⚠ marks 2+ games below the busiest.
  const gamesPlayedVM = useMemo<GamesPlayedVM>(
    () => buildGamesPlayed(livePlayers, new Set(livePlayers.filter((p) => isPlaying(p.id)).map((p) => p.id)), nightOver),
    [livePlayers, isPlaying, nightOver],
  );

  const expectedCount = useMemo(() => state.players.filter((p) => p.status === "expected").length, [state.players]);
  // Too few players for the courts open: advice, not a rule.
  const playersHint = fewPlayersHint(
    state.players.filter((p) => p.status === "ready").length,
    openCourts(state.courts, state.matches, new Date()).length,
  );
  const setupInProgress = useMemo(() => (state.setupBackup ? state.setupBackup.matches.filter((m) => m.status === "in_progress").length : 0), [state.setupBackup]);
  const activeMatchesCount = useMemo(() => state.matches.filter((m) => m.status === "in_progress").length, [state.matches]);
  // closed "score later" and still unscored: ending the night would leave them out of Rankings
  const pendingScoresCount = useMemo(() => pendingScores(state.matches).length, [state.matches]);
  const pendingDeleteMatch = state.pendingDeleteMatchId ? state.matches.find((m) => m.id === state.pendingDeleteMatchId) : null;
  const pendingDeleteCourtName = pendingDeleteMatch ? state.courts.find((c) => c.id === pendingDeleteMatch.courtId)?.name || "the court" : "";

  // Everyone who has played, in list order (ranked first, then players still short of a rank),
  // numbered by position so the unranked players carry on from the last rank. Players
  // excluded from the rankings are left off the card.
  const shareRankingsTop = useMemo<ShareRankingEntry[]>(
    () =>
      rankingsVM
        .filter((r) => r.played > 0 && r.section !== "notRanked")
        .map((r, i) => ({
          rank: i + 1,
          medal: r.medal,
          name: r.name,
          initials: r.initials,
          level: r.level,
          wins: r.wins,
          losses: r.losses,
          score: r.score,
        })),
    [rankingsVM],
  );

  const liveShareHighlights = useMemo(() => buildHighlights(livePlayers, state.sessionResultMode), [livePlayers, state.sessionResultMode]);
  // a past night's picture is made from what was saved with that night; otherwise it is tonight's
  const pastShare = useMemo(() => {
    const n = sharePastId ? library.sessions.find((x) => x.id === sharePastId && x.deletedAt === null) : undefined;
    return n ? pastShareOf(n) : null;
  }, [sharePastId, library]);
  const shareTop = pastShare ? pastShare.top : shareRankingsTop;
  const shareHighlights = pastShare ? pastShare.highlights : liveShareHighlights;
  const shareEarly = pastShare ? pastShare.early : standings.early;
  const shareName = pastShare ? pastShare.sessionName : state.sessionName;
  const shareSchedule = pastShare ? pastShare.sessionSchedule : state.sessionSchedule;
  const sharePlayersCount = pastShare ? pastShare.playersCount : state.players.length;
  const shareMatchesCompleted = pastShare ? pastShare.matchesCompleted : state.completedCount;
  const shareCardKey = JSON.stringify([shareTop, shareHighlights, shareEarly, sharePhoto?.id ?? null, shareName, shareSchedule, sharePlayersCount, shareMatchesCompleted, pastShare?.dateMs ?? null]);
  useEffect(() => {
    if (!state.shareRankingsOpen) {
      shareBlobRef.current = null;
      setShareFallbackUrl(null);
      return;
    }
    shareBlobRef.current = null;
    // Waiting for the card to be on the page: the effect runs again the moment it is.
    if (!shareCardReady) return;
    let cancelled = false;
    renderRankingsImage()
      .then((blob) => {
        if (!cancelled) shareBlobRef.current = blob;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [state.shareRankingsOpen, shareCardReady, shareCardKey, renderRankingsImage]);

  // ---- costs ---------------------------------------------------------------------------
  // Who sees them: the phones that run the night (`canSetup`). The sheet is for tonight's night or a saved one; its sums are
  // in lib/costs.ts and everything it changes goes through `costs.update`, into the phone's own costs key.
  const [costsOpen, setCostsOpen] = useState<{ nightId: string; tonight: boolean } | null>(null);
  const tonightCostId = "n" + state.sessionId;
  const canSplitTonight = state.matches.some((m) => m.status === "completed");
  /** The night to split costs of, as the costs need to know it: who was on it and which matches were played. */
  const costNightOf = (open: { nightId: string; tonight: boolean }): { night: CostNight; title: string; dateLabel: string } | null => {
    if (open.tonight) {
      const played = new Set(state.matches.flatMap((m) => [...m.t1, ...m.t2]));
      // someone on the roster who never came isn't part of the night (as in the copy kept in Past sessions)
      const players = state.players.filter((p) => p.status !== "expected" || played.has(p.id)).map((p) => ({ id: p.id, name: p.name }));
      // dated as Past sessions will date it (snapshotNight): by the night's last activity, so the sheet, the message and Past sessions agree
      const ended = endNightState(state.players, state.matches);
      const endedAt = lastActivityMs(ended.matches, ended.players) ?? Date.now();
      return { night: { id: tonightCostId, players, matches: state.matches }, title: state.sessionName.trim() || copy.past.untitled, dateLabel: formatDate(endedAt) };
    }
    const n = library.sessions.find((x) => x.id === open.nightId && x.deletedAt === null);
    if (!n || n.kind === "summary") return null;
    return { night: { id: n.id, players: n.players.map((p) => ({ id: p.id, name: p.name })), matches: n.matches }, title: n.name.trim() || copy.past.untitled, dateLabel: formatDate(n.endedAt) };
  };
  const costsSheet = (open: { nightId: string; tonight: boolean }) => {
    const info = costNightOf(open);
    if (!info) return null;
    const { night, title, dateLabel } = info;
    const saved = costs.book[night.id];
    const details = saved?.details ?? blankDetails(night.id, costs.book);
    const { people, canAdd } = nightPeople(night, saved);
    // an edit always counts as newer than what it changes, and as made after the night's last clear
    const stamp = (now: number, previous: number, clearedAt: number) => Math.max(now, previous + 1, clearedAt + 1);
    const edit = (change: (cur: NightCosts, now: number) => NightCosts | null) =>
      costs.update((book) => {
        const cur = book[night.id] ?? { details: blankDetails(night.id, book), people: {} };
        const next = change(cur, Date.now());
        return next === null ? book : { ...book, [night.id]: next };
      });
    const changeDetails = (patch: Partial<CostDetails>) =>
      edit((cur, now) => ({ ...cur, details: { ...cur.details, ...patch, updatedAt: stamp(now, cur.details.updatedAt, cur.details.clearedAt) } }));
    const personOf = (cur: NightCosts, id: string) => nightPeople(night, cur).people.find((p) => p.id === id);
    const putPerson = (cur: NightCosts, p: CostPerson, now: number): NightCosts => ({ ...cur, people: { ...cur.people, [p.id]: { ...p, updatedAt: stamp(now, p.updatedAt, cur.details.clearedAt) } } });
    const result = calculateCosts(details, people);
    const message = buildCostMessage({ name: info.title, dateLabel, result, paymentNote: details.paymentNote });
    return {
      title,
      dateLabel,
      status: costs.status,
      details,
      result,
      canAdd,
      setMode: (mode: CostMode) => changeDetails({ mode }),
      setAmount: (field: "court" | "shuttle" | "other" | "price", text: string) => changeDetails({ [field]: parseRp(text) }),
      setPaymentNote: (text: string) => changeDetails({ paymentNote: text }),
      // null: the shared amount; 0: Free
      setCustom: (id: string, amount: number | null) =>
        edit((cur, now) => {
          const p = personOf(cur, id);
          return p ? putPerson(cur, { ...p, custom: amount === null ? null : Math.max(0, Math.round(amount)) }, now) : null;
        }),
      // ticking records what they owe at that moment, so a later change of the amounts doesn't take the tick away
      setPaid: (id: string, paid: boolean) =>
        edit((cur, now) => {
          const all = nightPeople(night, cur).people;
          const p = all.find((x) => x.id === id);
          if (!p || !p.included || p.moved) return null;
          const next = paid ? (calculateCosts(cur.details, all).rows.find((r) => r.id === id)?.owes ?? 0) : null;
          return p.paid === next ? null : putPerson(cur, { ...p, paid: next }, now);
        }),
      // someone who has paid stays until they are unticked
      setIncluded: (id: string, included: boolean) =>
        edit((cur, now) => {
          const p = personOf(cur, id);
          if (p) return p.moved || p.included === included || (!included && p.paid !== null) ? null : putPerson(cur, { ...p, included }, now);
          const player = night.players.find((x) => x.id === id);
          return included && player ? putPerson(cur, { id, name: player.name, included: true, custom: null, paid: null, updatedAt: 0 }, now) : null;
        }),
      message,
      onShare: () => shareOrCopyText(message),
      onClose: () => setCostsOpen(null),
    };
  };
  const costsVM = canSetup
    ? {
        canSplitTonight,
        openTonight: () => {
          if (canSplitTonight) setCostsOpen({ nightId: tonightCostId, tonight: true });
        },
        openNight: (nightId: string) => {
          if (costNightOf({ nightId, tonight: false })) setCostsOpen({ nightId, tonight: false });
        },
        sheet: costsOpen ? costsSheet(costsOpen) : null,
      }
    : null;

  return {
    isActiveMode: !state.sessionEnded,
    isReviewMode: state.sessionEnded,

    remote: {
      isRemoteMode,
      firebaseConfigured,
      authReady,
      role: remoteRole,
      roleStep: remoteRoleStep,
      pinError: remotePinError,
      checking: remoteChecking,
      connected: remoteConnected,
      missing: remoteMissing,
      sessionLabel: remoteSessionLabel,
      chooseRole: chooseRemoteRole,
      submitPin: submitUmpirePin,
      back: backToRoleChoice,
      // Reads the link again from the start: the answer may only have been slow.
      retry: () => window.location.reload(),
    },

    /** Splitting a night's costs; null on a phone that doesn't run the night. */
    costs: costsVM,

    library: {
      notice: lib.problem ? problemText(lib.problem) : null,
      onRetry: lib.problem?.startsWith("save-") ? lib.retry : null,
      onDismissNotice: lib.dismiss,
      backup,
      account: accountVM,
      access: accessVM,
      deleted: deletedVM,
      past: { rows: pastRows, detail: pastDetail, onDelete: deletePast, onCopyLink: copyPastLink, onShareRankings: sharePastRankings },
      newLink: state.newLinkUrl ? { url: state.newLinkUrl, onCopy: copyNewLink, onDismiss: dismissNewLink } : null,
      picker: { chips: pickerChips, total: pickerChips.length, onPickSetup: pickForSetup, onPickManage: pickForManage },
      regulars: { rows: regularRows, onSave: saveRegular, onArchive: archiveRegularRow, onDelete: deleteRegularRow, onMerge: mergeRegularRows },
    },

    header: {
      sessionName: state.sessionName,
      sessionSchedule: state.sessionSchedule,
      matchesCompleted: state.completedCount,
      // No estimate yet (fresh session), or actual play has outpaced the
      // initial one ("17/16" reads like a bug) — just show the count alone.
      matchesTotal: state.totalEstimate > 0 && state.completedCount <= state.totalEstimate ? state.totalEstimate : null,
      progressWidth: (state.totalEstimate > 0 ? Math.min(100, Math.round((state.completedCount / state.totalEstimate) * 100)) : 0) + "%",
      needsSetup: isFirstRun(state.players.length, state.courts.length),
      onOpenSetup: openSetup,
    },

    tabs: { active: state.activeTab, setActiveTab, onTabTap },

    session: {
      tierChecks: tierChecksVM,
      onConfirmAllTiers: confirmTiers,
      confirmTiers: confirmTiersVM,
      // the same answer the matchmaking uses to decide whether a guessed tier counts in full or as half
      guessesCountInFull: mostlyNew(state.players),
      onConfirmListed: confirmListed,
      tiersReviewOpen: state.tiersReviewOpen && !nobodyToConfirm,
      onReviewTiers: reviewTiers,
      onCloseTiersReview: closeTiersReview,
      scoresToAdd: scoresToAddVM,
      playersCount: state.players.length,
      courtsCount: state.courts.length,
      playingCount,
      readyWaitingCount: readyPlayers.length,
      pausedCount,
      expectedCount,
      hasExpected: expectedCount > 0,
      onCheckInAll: checkInAll,
      onAddPlayers: goAddPlayers,
      courtsVM,
      queueVM,
      plannedIds: upcoming.groups,
      waitingVM,
      waitingCount: waitingVM.length,
      hasNotInRotation: notInRotationVM.length > 0,
      notInRotationVM,
      recentResultsVM,
      sessionHealth,
      gamesPlayedVM,
      fewPlayersHint: playersHint,
      scheduleOver,
      scheduleEndLabel: scheduleEndTime(state.sessionSchedule),
      playerOptions: state.players.map<PlayerOption>((p) => ({ id: p.id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)),
    },

    matches: {
      courtsCount: state.courts.length,
      matchLogVM,
      pickSummary: pickSummaryText,
    },

    rankings: { rankingsVM, resultMode: state.sessionResultMode, early: standings.early, canEdit: canSetup, onShareRankings },

    manage: {
      intent: manageIntent,
      onIntentHandled: manageIntentHandled,
      playersCount: state.players.length,
      courtsCount: state.courts.length,
      newPlayerName: state.newPlayerName,
      newPlayerLevel: state.newPlayerLevel,
      onNewPlayerNameChange,
      setNewPlayerLevel,
      onAddPlayer: () => addPlayer("ready"),
      onAddPlayers: (names: string[]) => addPlayers(names, "ready"),
      managePlayersVM,
      players: state.players,
      requestA: state.requestA,
      requestB: state.requestB,
      onRequestAChange,
      onRequestBChange,
      onAddPartnerRequest,
      hasRequestedPairs: requestedPairsVM.length > 0,
      requestedPairsVM,
      onAddCourt,
      onRemoveCourt,
      planAhead: state.planAhead,
      onTogglePlanAhead: togglePlanAhead,
      hardGames: state.hardGames,
      hardEvery,
      onSetHardEvery: setHardEvery,
      pointsTo: pointsToOf(state.pointsTo),
      onSetPointsTo: setPointsTo,
      rulesText:
        state.sessionResultMode === "score" ? copy.manage.rulesScore(pointsToOf(state.pointsTo)) : state.sessionResultMode === "winner" ? copy.manage.rulesWinner : copy.manage.rulesNone,
      onToggleHardGames: toggleHardGames,
      hardNote:
        upperConfirmed < 4
          ? copy.manage.hardFew(upperConfirmed)
          : state.hardGames && effectiveHardEvery(state.players, state.hardEvery) !== hardEveryOf(state.hardEvery)
            ? copy.manage.hardSameFour(effectiveHardEvery(state.players, state.hardEvery))
            : null,
      courtHours: state.courts.map((c) => ({
        id: c.id,
        name: c.name,
        closesAt: c.closesAt ?? "",
        state: (c.paused ? "paused" : state.matches.some((m) => m.status === "in_progress" && m.courtId === c.id) ? "playing" : "free") as "playing" | "free" | "paused",
      })),
      onSetCourtClosesAt: setCourtClosesAt,
      onOpenSetup: openSetup,
      onEndSession: openEndConfirm,
      onResetSession: openResetConfirm,
      resultMode: state.sessionResultMode,
      canSetup,
      canManageAccess,
      shareEnabled: firebaseConfigured,
      shareUrl,
      // a group's nights have no PIN of their own: the cohost PIN belongs to the group (see Cohost in Manage)
      sessionPin: groupRole === null ? state.sessionPin : "",
      onCopyShareLink: copyShareLink,
    },

    scorekeeper: {
      open: !!sk,
      courtLabel: sk ? copy.courtName(sk.courtId) : "",
      t1p1: skT1Names[0],
      t1p2: skT1Names[1],
      t2p1: skT2Names[0],
      t2p2: skT2Names[1],
      t1: state.scorekeeperT1,
      t2: state.scorekeeperT2,
      isGameOver: skGameOver,
      isLikelyIncomplete: skLikelyIncomplete,
      isImpossible: skCheck === "impossible",
      gamePoint: sk && sk.status === "in_progress" ? gamePointFor(state.scorekeeperT1, state.scorekeeperT2, skPointsTo) : { a: false, b: false },
      pointsTo: skPointsTo,
      isTie: skIsTie,
      isEditingCompleted: sk?.status === "completed",
      resultMode: sk?.resultMode ?? "score",
      serve: skServe,
      serverChoices: skServerChoices,
      onSwapReceivers: skSwapReceivers,
      addT1: () => skPoint(1),
      addT2: () => skPoint(2),
      setT1: skSetT1,
      setT2: skSetT2,
      focusSelect: skFocusSelect,
      undo: skUndo,
      saveFinal: skSaveFinal,
      close: closeScorekeeper,
      onCancelMatch: () => {
        if (state.scorekeeperMatchId) openDeleteMatchConfirm(state.scorekeeperMatchId);
      },
    },

    editMatch: {
      open: !!state.editCourtId || state.editQueueIndex !== null,
      title:
        state.editQueueIndex !== null
          ? copy.editMatch.titleQueue(state.editQueueIndex === 0)
          : state.editEndsMatchId
            ? copy.editMatch.titleNext(state.editCourtId || "")
            : copy.editMatch.titleCourt(state.editCourtId || ""),
      confirmLabel: state.editQueueIndex !== null ? copy.editMatch.saveMatch : copy.editMatch.startThis,
      courtLabel: state.editCourtId || "",
      editablePlayers,
      t1A: state.editT1A,
      t1B: state.editT1B,
      t2A: state.editT2A,
      t2B: state.editT2B,
      onPickPlayer,
      onClearSlot,
      onStart: onEditStart,
      onAutoFill: autoFillEdit,
      close: closeEdit,
      warnings: editWarnings,
      teamNote: editTeamNote,
      endsRunningNote: state.editEndsMatchId
        ? (editRunning?.resultMode ?? "score") === "none"
          ? copy.editMatch.endsRunningNoScore(state.editCourtId || "")
          : copy.editMatch.endsRunning(state.editCourtId || "")
        : null,
      finishingLabel: state.editEndsMatchId ? copy.editMatch.finishingOn(state.editCourtId || "") : null,
      showAutoFill: !state.editEndsMatchId,
      plannedChoices: editPlannedChoices,
    },

    confirm: {
      open: !!state.confirmAction,
      title:
        state.confirmAction === "end"
          ? activeMatchesCount > 0
            ? copy.confirm.endInProgressTitle(activeMatchesCount)
            : copy.confirm.endTitle
          : state.confirmAction === "reset"
            ? copy.confirm.resetTitle
            : pendingDeleteMatch?.status === "in_progress"
              ? copy.confirm.cancelMatchTitle
              : copy.confirm.deleteTitle(pendingDeleteMatch?.num ?? null),
      body:
        state.confirmAction === "end"
          ? (activeMatchesCount > 0 ? copy.confirm.endInProgressBody(activeMatchesCount) : copy.confirm.endBody) +
            (pendingScoresCount > 0 ? " " + copy.confirm.endPending(pendingScoresCount) : "")
          : state.confirmAction === "reset"
            ? state.matches.some((m) => m.status === "completed")
              ? copy.confirm.resetSavesBody
              : copy.confirm.resetBody
            : pendingDeleteMatch?.status === "in_progress"
              ? copy.confirm.cancelMatchBody(pendingDeleteCourtName)
              : copy.confirm.deleteBody,
      actionLabel:
        state.confirmAction === "end"
          ? activeMatchesCount > 0
            ? copy.confirm.endInProgressAction(activeMatchesCount)
            : copy.confirm.endAction
          : state.confirmAction === "reset"
            ? copy.confirm.resetAction
            : pendingDeleteMatch?.status === "in_progress"
              ? copy.confirm.cancelMatchAction
              : copy.confirm.deleteAction,
      // "Cancel" next to "Delete"; a button that says "Cancel match" needs a different way out.
      cancelLabel: state.confirmAction === "deleteMatch" && pendingDeleteMatch?.status !== "in_progress" ? copy.common.cancel : copy.common.goBack,
      onConfirm: confirmActionRun,
      close: closeConfirm,
    },

    setup: {
      open: state.setupOpen,
      step: state.setupStep,
      stepLabel: state.setupStep + 1,
      progressWidth: ((state.setupStep + 1) / 4) * 100 + "%",
      name: state.setupName,
      schedule: state.setupSchedule,
      onNameChange: onSetupNameChange,
      onScheduleChange: onSetupScheduleChange,
      namePlaceholder: newNightName({ ...state, setupName: "" }) !== copy.defaultSessionName ? newNightName({ ...state, setupName: "" }) : copy.setup.namePlaceholder,
      reviewName: newNightName(state),
      reviewSchedule: state.setupSchedule.trim() || state.sessionSchedule,
      rosterPlayers: state.players.map((p) => ({ id: p.id, name: p.name, level: p.level, tierText: tierLabel(p) })),
      onSavePlayer: (id: string, name: string, level: SkillLevel) => {
        const p = state.players.find((x) => x.id === id);
        return p ? updatePlayer(id, name, level, !!p.isHost, p.inRankings !== false) : false;
      },
      onRemovePlayer: removePlayer,
      // Nothing came before this set-up: nobody has told a new person what the app is for yet.
      firstOpen: state.setupBackup === null,
      lastSessionCount: state.setupBackup?.players.length ?? 0,
      onSameAsLast: sameAsLastSession,
      reviewHasHistory: !!state.setupBackup && (state.setupBackup.completedCount > 0 || state.setupBackup.players.some((p) => p.status !== "expected")),
      reviewConsequence: copy.setup.consequence(state.setupBackup?.completedCount ?? 0),
      // matches still on court in the night being put away: starting the new one cancels them (no score)
      reviewInProgress: setupInProgress,
      reviewInProgressNote: setupInProgress > 0 ? copy.setup.inProgress(setupInProgress) : "",
      canBack: state.setupStep > 0,
      isLast: state.setupStep === 3,
      close: closeSetup,
      next: setupNext,
      back: setupBack,
      finish: finishSetup,
      playersCount: state.players.length,
      courtsCount: state.courts.length,
      newPlayerName: state.newPlayerName,
      newPlayerLevel: state.newPlayerLevel,
      onNewPlayerNameChange,
      setNewPlayerLevel,
      onAddPlayer: () => addPlayer("expected"),
      onAddPlayers: (names: string[]) => addPlayers(names, "expected"),
      onAddCourt,
      onRemoveCourt,
      courtHours: state.courts.map((c) => ({ id: c.id, name: c.name, closesAt: c.closesAt ?? "" })),
      onSetCourtClosesAt: setCourtClosesAt,
      resultMode: state.setupResultMode,
      onSetResultMode: setSetupResultMode,
      pointsTo: pointsToOf(state.setupPointsTo),
      onSetPointsTo: setSetupPointsTo,
    },

    shareRankings: {
      open: state.shareRankingsOpen,
      top: shareTop,
      highlights: shareHighlights,
      early: shareEarly,
      sessionName: shareName,
      sessionSchedule: shareSchedule,
      playersCount: sharePlayersCount,
      matchesCompleted: shareMatchesCompleted,
      /** The night's own date for the picture; null means today. */
      dateMs: pastShare?.dateMs ?? null,
      close: closeShareRankings,
      download: downloadRankingsImage,
      cardRef: setShareCard,
      photo: sharePhoto?.url ?? null,
      onPickPhoto: pickSharePhoto,
      onClearPhoto: clearSharePhoto,
      fallbackImageUrl: shareFallbackUrl,
      onOpenImage: openRankingsImage,
      onCloseImage: closeRankingsImage,
    },

    connection,
    toast: {
      message: state.toastMsg,
      aboveSheet: sheetOpen,
      undo: state.toastMsg !== null && state.undoWin !== null ? { label: copy.toast.undo, run: undoQuickWin } : null,
    },

    // Null unless this device runs the session, courts exist, it hasn't been
    // dismissed and the last 30 minutes of the schedule have started.
    photoReminder:
      photoMinutesLeft !== null && !state.photoReminderShown && !state.sessionEnded && state.courts.length > 0 && (!isRemoteMode || remoteRole === "umpire")
        ? { minutesLeft: photoMinutesLeft, onDismiss: dismissPhotoReminder }
        : null,

    courtCloseReminders: courtReminders.map((r) => ({
      courtId: r.courtId,
      message:
        r.minutesLeft > 0
          ? copy.banner.courtClosesSoon(r.name, r.closesAt, r.minutesLeft)
          : copy.banner.courtClosed(r.name, r.closesAt),
      // Can't pause under a running match; it pauses by itself when that ends.
      onPause: r.busy ? null : () => togglePauseCourt(r.courtId),
      onKeepOpen: () => keepOpenPastClosing(r.courtId),
    })),

    review: {
      sessionName: state.sessionName,
      sessionSchedule: state.sessionSchedule,
      matchesCompleted: state.completedCount,
      playersCount: state.players.length,
      courtsCount: state.courts.length,
      resultMode: state.sessionResultMode,
      rankingsVM,
      onShareRankings,
      onStartNew: onStartNewFromReview,
      onReopen: canSetup ? reopenSession : undefined,
    },
  };
}

export type SessionStore = ReturnType<typeof useSessionStore>;
