import type { Court, Match, Player, QueueItem, SkillLevel } from "../../types";
import { carriesSinceHard, dCarriesSinceRelief, isHardMatch, isLower, isLowerMatch } from "../hardGames";
import { queueReasons } from "../queueReasons";
import { MAX_CONSECUTIVE, applyAfterMatch, applyMatchStart, courtSuggestions, holdOthers, offeredElsewhere, setTier, startsAtSameMoment, courtsDueToPause, dropStarted, joinRotation, lockableWaiting, lockedCount, makeBlankPlayer, markReady, openCourts, planQueue, playerPriority, readyPool, recomputePlayerStats, tierPointsOf } from "../session";

/** Plays whole evenings through the app's own matchmaking functions — the
 * same ones the Session tab uses — with random game lengths, and measures how
 * fair and varied the rotation is. Deterministic (seeded), so a regression in
 * the rotation rules shows up as a failing number, not a flaky one. */

export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Scenario {
  players: number;
  /** [opens, closes] as "HH:MM" per court; closes may be omitted. */
  courts: { opens: string; closes: string }[];
  /** The last `count` players check in at `at` instead of at the start. */
  late?: { count: number; at: string };
  /** The first `count` players are hosts. "flag" marks them isHost; "checkin"
   * checks them in only once every open court has started its first match. */
  hosts?: { count: number; mode: "flag" | "checkin" };
  /** "Lock planned matches": the plan (one match per open court) is locked once 8+
   * players wait. Off, it is only a live preview. Either way it is planned. */
  planAhead?: boolean;
  /** Skill tier mix: the first `a` players are A, the next `b` are B, then `c`
   * C and the rest D (C when only three counts are given). Default is thirds of A/B/C. */
  levels?: [a: number, b: number, c: number] | [a: number, b: number, c: number, d: number];
  /** Give every player a hidden true skill and let the "organizer" set tiers
   * (`tiers` of them, equal-sized) from a view of it that is off by
   * `misjudge` standard deviations. Overrides `levels`. Each match then
   * records whether its favourite, by true skill, had more than a 70% chance. */
  skill?: { tiers: 3 | 4; misjudge: number };
  /** Plan hard (all-A/B) games for upper players who carried twice. Default off. */
  hardGames?: boolean;
  /** How often a hard game (and a lower game) is due: every round, 2nd (default) or 3rd. */
  hardEvery?: 1 | 2 | 3;
  /** With `skill`: team 1 wins with the probability the hidden skills give (the slope the `lopsided` metric uses), and the loser scores 0 to 19 against 21; otherwise team 1 always wins. */
  skillResults?: true;
  /** Team 1 wins with probability 1 / (1 + e^(-0.7 × gap in true tier points)), the loser scoring 0 to 19
   * against 21; otherwise team 1 always wins. Lets "Pair by form" (on by default) see real streaks. */
  tierResults?: true;
  /** The last `count` players are newcomers: listed A or B (at random) with their tier a guess, really 0 to 3
   * steps lower (at random, never below D). The organizer sets their true tier after their first finished
   * match ("first"), or never ("never"). */
  newcomers?: { count: number; confirm: "first" | "never" };
  /** A share of the group (rounded up, so 0.5 is half or more) is new: tier marked as a guess, though the listed tier
   * is the true one. The organizer confirms them after their first finished match ("first"), or never ("never"). */
  unconfirmed?: { share: number; confirm: "first" | "never" };
  /** Every match lasts exactly this many minutes (default: 14 to 23 at random), so courts that start together finish together. */
  matchMinutes?: number;
}

const clock = (min: number) => new Date(2026, 8, 30, Math.floor(min / 60), min % 60, 0, 0);
const minutes = (hhmm: string) => parseInt(hhmm.slice(0, 2), 10) * 60 + parseInt(hhmm.slice(3), 10);

export interface Night {
  /** Who started when (minute of the clock), in order: for looking at a night by hand. */
  starts: { t: number; ids: string[] }[];
  matches: number;
  distinctFoursomes: number;
  /** Matches that are neither a hard game nor a lower game (those repeat the same players by design), and the distinct foursomes among them. */
  mixedMatches: number;
  distinctMixedFoursomes: number;
  /** Distinct matchups: the same four split into different teams count as a new one. */
  distinctMatchups: number;
  /** Matches started while a ready player ranked above one of the four (by playerPriority) was left out. */
  skipStarts: number;
  /** Over every match start, waiting players passed over by the plan for whom queueReasons gives no reason. */
  unexplained: number;
  avgDistinctPartners: number;
  gamesGap: number;
  maxInARow: number;
  maxWait: number;
  /** Longest wait seen once only one court was left running. */
  waitOneCourt: number;
  hostGames: number;
  hostFirstStart: number;
  otherGames: number;
  /** Pairs who partnered more than once. */
  partnerTwice: number;
  /** Times a player went straight back on court the minute they finished. */
  straightBack: number;
  /** Longest a player waited between games (or for their first), in minutes. */
  maxWaitMin: number;
  /** Matches that started exactly as the queue had shown them. */
  fromQueue: number;
  /** Matches that started as a locked (not preview) planned match. */
  fromLocked: number;
  /** Share of the time "Then" included players from the court that has been playing longest. */
  thenMix: number;
  /** Hard games played per A/B player (a hard match counts once for each of its four). */
  hardPerUpper: number;
  /** Worst carries any A/B player had reached (since their last hard game) when a match started. */
  maxCarries: number;
  /** Worst `skipped` of a lower-tier (C or D) player at the moment they start a match. */
  maxWaitC: number;
  /** Pairs of an all-A/B match and another match on court at the same time… */
  hardOverlaps: number;
  /** …where the other match holds both an A and a C. */
  acOverlaps: number;
  /** Matches started as a D-free game for a C who had carried a D twice. */
  reliefStarts: number;
  /** Worst D-carries any C had (since their last D-free match) when a match started. */
  maxDCarries: number;
  /** Worst `skipped` of a D player at the moment they start a match. */
  maxWaitD: number;
  /** Per match, how far apart the two teams' tier points are (A=3, B=2, C=1, D=0). */
  tierGaps: number[];
  /** Matches whose favourite, by hidden true skill, had more than a 70% chance (with `skill` only). */
  lopsided: number;
  /** Matches whose teams are 2+ tier points apart by true tier (`newcomers` play below their listed tier). */
  unevenTrue: number;
  /** Uneven matches (by true tier) split by kind: hard and lower games (`levelIds`), and the mixed ones. */
  /** No-D relief games (a C who carried a D) among the mixed ones, and how many of those were uneven. */
  reliefCount: number;
  reliefUneven: number;
  levelCount: number;
  levelUneven: number;
  mixedCount: number;
  mixedUneven: number;
  /** Newcomers' first matches, and how many of them were uneven by true tier. */
  newFirst: number;
  newFirstUneven: number;
  /** Times a free court's four changed because another court started a match at the same moment. */
  court2Changes: number;
  /** Players who started a third (or later) match in a row while a rested free player wasn't playing. */
  avoidableThird: number;
  /** Longest run of matches anyone played in a row by the clock: a run breaks only when the player
   * was free in a minute when matches started and was in none of them (so starting on Court 2 a
   * moment after Court 1 doesn't break it, unlike the rotation counter before 2026-12-25). */
  trueRun: number;
  /** Late check-ins only: over matches started once they arrived, the most any late player played
   * minus what the typical (median) regular played. Above 1 means they caught up instead of taking turns. */
  lateExtra: number;
  /** Share of the night's pairs (teams of two) two or more tier steps apart, e.g. A with C. */
  farPairs: number;
  /** All-A/B matches and all-C/D matches played (by chance or by plan). */
  hardMatches: number;
  lowerMatches: number;
  /** The most an A/B player's hard matches went over half of the matches they played. */
  hardOver: number;
  upperGames: number;
  lowerGames: number;
}

export function playNight(scenario: Scenario, random: () => number, shuffleRoster: boolean): Night {
  const levels: SkillLevel[] = ["A", "B", "C"];
  const hostCount = scenario.hosts?.count ?? 0;
  const lateFrom = scenario.players - (scenario.late?.count ?? 0);
  let players: Player[] = Array.from({ length: scenario.players }, (_, i) => {
    const mix = scenario.levels;
    const level: SkillLevel = mix
      ? i < mix[0]
        ? "A"
        : i < mix[0] + mix[1]
          ? "B"
          : mix.length === 3 || i < mix[0] + mix[1] + mix[2]
            ? "C"
            : "D"
      : levels[Math.min(2, Math.floor((i * 3) / scenario.players))];
    const p = makeBlankPlayer("p" + i, "P" + String(i + 1).padStart(2, "0"), level, i >= lateFrom || (i < hostCount && scenario.hosts?.mode === "checkin") ? "expected" : "ready");
    if (i < hostCount && scenario.hosts?.mode === "flag") p.isHost = true;
    return p;
  });
  const trueSkill = new Map<string, number>();
  if (scenario.skill) {
    const { tiers, misjudge } = scenario.skill;
    const gauss = () => Math.sqrt(-2 * Math.log(random() || 1e-9)) * Math.cos(2 * Math.PI * random());
    const seen = players.map((p) => {
      const s = gauss();
      trueSkill.set(p.id, s);
      return { id: p.id, seen: s + gauss() * misjudge };
    });
    const names: SkillLevel[] = ["A", "B", "C", "D"];
    const rank = new Map([...seen].sort((a, b) => b.seen - a.seen).map((x, i) => [x.id, names[Math.floor((i * tiers) / players.length)]]));
    players = players.map((p) => ({ ...p, level: rank.get(p.id)! }));
  }
  // newcomers: the last `count` on the roster, listed A or B, really 0-3 steps lower
  const trueLevel = new Map(players.map((p) => [p.id, p.level] as const));
  const newIds = new Set<string>();
  if (scenario.newcomers) {
    const names: SkillLevel[] = ["A", "B", "C", "D"];
    players = players.map((p, i) => {
      if (i < players.length - scenario.newcomers!.count) return p;
      const listed = random() < 0.5 ? 0 : 1;
      const drop = Math.floor(random() * 4);
      trueLevel.set(p.id, names[Math.min(3, listed + drop)]);
      newIds.add(p.id);
      return { ...p, level: names[listed], tierUnconfirmed: true as const };
    });
  }
  const unconfirmedIds = new Set<string>();
  const truePts = (team: readonly string[]) => team.reduce((sum, id) => sum + tierPointsOf(trueLevel.get(id)), 0);
  if (shuffleRoster) players = players.map((p) => ({ p, k: random() })).sort((a, b) => a.k - b.k).map((x) => x.p);
  if (scenario.unconfirmed) {
    const count = Math.ceil(players.length * scenario.unconfirmed.share);
    players = players.map((p, i) => (i < count ? { ...p, tierUnconfirmed: true as const } : p));
    for (const p of players.slice(0, count)) unconfirmedIds.add(p.id);
  }

  let courts: Court[] = scenario.courts.map((c, i) => ({ id: String(i + 1), name: "Court " + (i + 1), closesAt: c.closes }));
  const opens = scenario.courts.map((c) => minutes(c.opens));
  let matches: Match[] = [];
  const endsAt = new Map<string, number>();
  const startAt = new Map<string, number>();
  const levelIds = new Set<string>(); // hard and lower games
  const reliefIds = new Set<string>(); // no-D games for a C who carried a D
  let maxWait = 0;
  let waitOneCourt = 0;
  let queue: QueueItem[] = [];
  let fromQueue = 0;
  let fromLocked = 0;
  let thenSamples = 0;
  let thenWithLongest = 0;
  let maxWaitMin = 0;
  let maxCarries = 0;
  let maxWaitC = 0;
  let reliefStarts = 0;
  let maxDCarries = 0;
  let maxWaitD = 0;
  let straightBack = 0;
  let skipStarts = 0;
  let unexplained = 0;
  let unevenTrue = 0;
  let newFirst = 0;
  let newFirstUneven = 0;
  let court2Changes = 0;
  let avoidableThird = 0;
  const lastEnd = new Map<string, number>();
  const starts: { t: number; ids: string[] }[] = [];
  const hostIds = new Set(players.slice(0, 0).map((p) => p.id));
  for (const p of players) if (p.name <= "P" + String(hostCount).padStart(2, "0") && hostCount > 0) hostIds.add(p.id);
  let hostFirstStart = NaN;
  const arriveAt = scenario.late ? minutes(scenario.late.at) : Infinity;
  const start = Math.min(...opens);
  const latest = Math.max(...scenario.courts.map((c) => minutes(c.closes))) + 60;
  // as in the store: everyone here at the start is checked in together (Check In All), so they
  // share one arrival time and roster order breaks the tie; later check-ins and match ends stamp their own
  players = players.map((p) => (p.status === "ready" ? markReady(p, clock(start).getTime()) : p));

  // as the store keeps it: what other free courts offered when a match started at the same moment
  let held: { matches: number; completed: number; items: Record<string, QueueItem> } | null = null;
  for (let t = start; t <= latest; t++) {
    const now = clock(t);
    // late arrivals check in
    if (t >= arriveAt) {
      const arriving = players.filter((p) => p.status === "expected" && p.name > "P" + String(lateFrom).padStart(2, "0")).map((p) => p.id);
      if (arriving.length) players = joinRotation(players, matches, arriving, now.getTime());
    }
    // hosts checked in by hand once round 1 is under way
    if (scenario.hosts?.mode === "checkin" && matches.length >= scenario.courts.length) {
      const arriving = players.filter((p) => hostIds.has(p.id) && p.status === "expected").map((p) => p.id);
      if (arriving.length) players = joinRotation(players, matches, arriving, now.getTime());
    }
    // finish matches whose time is up
    for (const m of matches) {
      if (m.status === "in_progress" && (endsAt.get(m.id) ?? 0) <= t) {
        const gapSkill = scenario.skillResults ? [...m.t1].reduce((a, id) => a + (trueSkill.get(id) ?? 0), 0) - [...m.t2].reduce((a, id) => a + (trueSkill.get(id) ?? 0), 0) : 0;
        const team1Wins = scenario.skillResults
          ? random() < 1 / (1 + Math.exp(-0.62 * gapSkill))
          : scenario.tierResults
            ? random() < 1 / (1 + Math.exp(-0.7 * (truePts(m.t1) - truePts(m.t2))))
            : true;
        const loserScore = Math.floor(random() * 20);
        matches = matches.map((x) => (x.id === m.id ? { ...x, status: "completed", s1: team1Wins ? 21 : loserScore, s2: team1Wins ? loserScore : 21 } : x));
        for (const id of [...m.t1, ...m.t2]) lastEnd.set(id, t);
        // saving the result stamps the four free again, as the store does
        players = applyAfterMatch(players, m, now.getTime());
        // the organizer watched a newcomer's first match and sets their true tier
        if (scenario.newcomers?.confirm === "first")
          for (const id of [...m.t1, ...m.t2]) if (newIds.has(id) && players.find((p) => p.id === id)?.tierUnconfirmed) players = setTier(players, id, trueLevel.get(id)!, matches);
        if (scenario.unconfirmed?.confirm === "first")
          for (const id of [...m.t1, ...m.t2]) if (unconfirmedIds.has(id) && players.find((p) => p.id === id)?.tierUnconfirmed) players = setTier(players, id, trueLevel.get(id)!, matches);
      }
    }
    // courts that have reached closing time pause themselves
    const due = courtsDueToPause(courts, matches, now).map((c) => c.id);
    if (due.length) courts = courts.map((c) => (due.includes(c.id) ? { ...c, paused: true } : c));
    // start matches on free courts that are open
    const open = courts.filter((_, i) => opens[i] <= t);
    // the other free courts' fours just before a match started, to see whether that start changed them
    let pending: Map<string, string> | null = null;
    const fourKey = (s: { four: Player[] }) => s.four.map((p) => p.id).sort().join("|");
    for (;;) {
      // team 1 always wins in these nights, so form would only mislead: it is off unless the scenario asks for it
      const live = recomputePlayerStats(players, matches);
      // mirrors the store: the plan is always one match per open court; with "Lock planned matches"
      // (planAhead) on, all of it is locked once 8+ players wait, otherwise it is only a live preview
      // (the full plan goes to courtSuggestions either way)
      const full = planQueue({ players: live, matches, courts: open, requestedPairs: [], existing: queue, now, enabled: true, hardGames: scenario.hardGames, hardEvery: scenario.hardEvery });
      queue = full.slice(0, lockedCount(full.length, Boolean(scenario.planAhead), lockableWaiting(live, matches, open, now, queue.length > 0)));
      const completedNow = matches.filter((m) => m.status === "completed").length;
      const heldItems = held && held.matches === matches.length && held.completed === completedNow ? held.items : undefined;
      const suggestions = courtSuggestions(open, live, matches, [], {}, now, full, scenario.hardGames, scenario.hardEvery, heldItems);
      if (pending) {
        for (const [cid, key] of pending) {
          const s = suggestions[cid];
          if (s && !s.waitFor && fourKey(s) !== key) court2Changes++;
        }
        pending = null;
      }
      const first = matches.find((m) => m.status === "in_progress");
      if (full.length === 2 && first) {
        thenSamples++;
        const longest = [...first.t1, ...first.t2];
        if ([...full[1].team1, ...full[1].team2].some((id) => longest.includes(id))) thenWithLongest++;
      }
      // as the umpire does: a court waiting to mix (waitFor) waits
      const courtId = Object.keys(suggestions).find((id) => suggestions[id] && !suggestions[id]!.waitFor);
      if (!courtId) break;
      const sug = suggestions[courtId]!;
      const ids = sug.four.map((p) => p.id);
      // the Waiting list's order, as the store builds it: was anyone ranked above one of the four left out?
      // hosts on standby sit at the top of the line by design, so they don't count as passed over
      const ordered = playerPriority(readyPool(live, matches).filter((p) => !p.isHost || ids.includes(p.id)));
      const lastOfFour = Math.max(...ids.map((id) => ordered.findIndex((p) => p.id === id)));
      if (ordered.slice(0, lastOfFour).some((p) => !ids.includes(p.id))) skipStarts++;
      // and does everyone the plan passed over get a reason, as the Waiting list shows it?
      const plannedIds = new Set(full.flatMap((item) => [...item.team1, ...item.team2]));
      const reasons = queueReasons({
        ordered,
        plan: full,
        matches,
        requestedPairs: [],
        singleCourt: openCourts(open, matches, now).length === 1,
      });
      ordered.forEach((p, i) => {
        const passedOver = !plannedIds.has(p.id) && ordered.slice(i + 1).some((q) => plannedIds.has(q.id));
        if (passedOver && reasons.get(p.id) == null) unexplained++;
      });
      if (sug.queueIndex !== undefined) fromQueue++;
      for (const id of ids) {
        const waited = t - (lastEnd.get(id) ?? start);
        maxWaitMin = Math.max(maxWaitMin, waited);
        if (lastEnd.has(id) && waited === 0) straightBack++;
      }
      const carries = [...carriesSinceHard(live, matches).values()];
      if (carries.length) maxCarries = Math.max(maxCarries, ...carries);
      for (const p of live) if (isLower(p.level) && ids.includes(p.id)) maxWaitC = Math.max(maxWaitC, p.skipped);
      for (const p of live) if (p.level === "D" && ids.includes(p.id)) maxWaitD = Math.max(maxWaitD, p.skipped);
      const dCarries = [...dCarriesSinceRelief(live, matches).values()];
      if (dCarries.length) maxDCarries = Math.max(maxDCarries, ...dCarries);
      if (sug.noD) reliefStarts++;
      if (dropStarted(queue, ids).length < queue.length) fromLocked++;
      queue = dropStarted(queue, ids);
      // whoever another open court is offering keeps their games in a row (and isn't "rested" for the avoidable-third measure)
      const alongside = offeredElsewhere(suggestions, courtId);
      pending = new Map(Object.entries(suggestions).flatMap(([id, other]) => (id !== courtId && other && !other.waitFor ? [[id, fourKey(other)] as [string, string]] : [])));
      if (Math.abs(truePts([sug.team1[0].id, sug.team1[1].id]) - truePts([sug.team2[0].id, sug.team2[1].id])) >= 2) {
        unevenTrue++;
        for (const id of ids) if (newIds.has(id) && !matches.some((m) => m.t1.includes(id) || m.t2.includes(id))) newFirstUneven++;
      }
      for (const id of ids) if (newIds.has(id) && !matches.some((m) => m.t1.includes(id) || m.t2.includes(id))) newFirst++;
      // a third in a row while a rested free player (not taken by another court) sat out
      const restedLeft = readyPool(live, matches).filter((p) => !p.isHost && !ids.includes(p.id) && !alongside.includes(p.id) && p.consecutiveGames < MAX_CONSECUTIVE);
      if (restedLeft.length > 0) avoidableThird += live.filter((p) => ids.includes(p.id) && p.consecutiveGames >= MAX_CONSECUTIVE).length;
      const sameMoment = startsAtSameMoment(suggestions, courtId);
      held = sameMoment ? { matches: matches.length + 1, completed: completedNow, items: holdOthers(suggestions, courtId) } : null;
      // an id as the store makes it, "m" + the time it started (+ the count, so two in a minute differ): the
      // typical match length and "waiting to mix" are read from it
      const matchId = "m" + (now.getTime() + matches.length);
      players = applyMatchStart(players, matches, ids, sameMoment, matchId);
      const match: Match = {
        id: matchId,
        round: 0,
        num: matches.length + 1,
        courtId,
        status: "in_progress",
        t1: [sug.team1[0].id, sug.team1[1].id],
        t2: [sug.team2[0].id, sug.team2[1].id],
        s1: 0,
        s2: 0,
        elapsedAtTick0: 0,
      };
      matches = [...matches, match];
      if (sug.hard || sug.lower) levelIds.add(match.id);
      if (sug.noD) reliefIds.add(match.id);
      startAt.set(match.id, t);
      starts.push({ t, ids });
      endsAt.set(match.id, t + (scenario.matchMinutes ?? 14 + Math.floor(random() * 10)));
      const waiting = Math.max(...players.filter((p) => p.status === "ready" && !p.isHost).map((p) => p.skipped));
      maxWait = Math.max(maxWait, waiting);
      if (courts.filter((c) => !c.paused).length === 1) waitOneCourt = Math.max(waitOneCourt, waiting);
      if (Number.isNaN(hostFirstStart) && ids.some((id) => hostIds.has(id))) hostFirstStart = t - start;
    }
  }

  const finished = recomputePlayerStats(players, matches);
  const partners = new Map<string, Set<string>>();
  const foursomes = new Set<string>();
  const matchups = new Set<string>();
  for (const m of matches) {
    foursomes.add([...m.t1, ...m.t2].sort().join("|"));
    matchups.add([[...m.t1].sort().join("|"), [...m.t2].sort().join("|")].sort().join(" v "));
    for (const team of [m.t1, m.t2]) {
      for (const [x, y] of [[team[0], team[1]], [team[1], team[0]]]) {
        if (!partners.has(x)) partners.set(x, new Set());
        partners.get(x)!.add(y);
      }
    }
  }
  // players who checked in late can't catch up on games, so they're left out of the gap
  const partnerCount = new Map<string, number>();
  for (const m of matches) {
    for (const team of [m.t1, m.t2]) {
      const k = [...team].sort().join("|");
      partnerCount.set(k, (partnerCount.get(k) ?? 0) + 1);
    }
  }
  const partnerTwice = [...partnerCount.values()].filter((n) => n > 1).length;
  const levelOf = new Map(finished.map((p) => [p.id, p.level] as const));
  const upperCount = finished.filter((p) => p.level === "A" || p.level === "B").length;
  const isHard = (m: Match) => isHardMatch(m, (id) => levelOf.get(id));
  const hardAppearances = matches.filter(isHard).length * 4;
  let hardOverlaps = 0;
  let acOverlaps = 0;
  for (const h of matches.filter(isHard)) {
    for (const o of matches) {
      if (o === h || isHard(o) || !(startAt.get(o.id)! < endsAt.get(h.id)! && startAt.get(h.id)! < endsAt.get(o.id)!)) continue;
      hardOverlaps++;
      const four = [...o.t1, ...o.t2].map((id) => levelOf.get(id));
      if (four.includes("A") && four.some(isLower)) acOverlaps++;
    }
  }
  // hosts marked as hosts are on standby: they only fill a short court, so they aren't in the games gap
  const games = finished.filter((p) => Number(p.id.slice(1)) < lateFrom && !p.isHost).map((p) => p.games);
  const tierPoints = (team: string[]) => team.reduce((sum, id) => sum + tierPointsOf(levelOf.get(id)), 0);
  const tierGaps = matches.map((m) => Math.abs(tierPoints(m.t1) - tierPoints(m.t2)));
  const avgGames = (f: (l: SkillLevel) => boolean) => { const g = finished.filter((p) => f(p.level)).map((p) => p.games); return g.reduce((a, b) => a + b, 0) / Math.max(1, g.length); };
  const upperGames = avgGames((l) => l === 'A' || l === 'B'), lowerGames = avgGames((l) => l === 'C' || l === 'D');
  const pairs = matches.flatMap((m) => [m.t1, m.t2]);
  const farPairs = pairs.length ? pairs.filter(([a, b]) => Math.abs(tierPointsOf(levelOf.get(a)) - tierPointsOf(levelOf.get(b))) >= 2).length / pairs.length : 0;
  return {
    upperGames, lowerGames,
    hardOver: Math.max(-99, ...finished.filter((p) => p.level === "A" || p.level === "B").map((p) => matches.filter((m) => isHard(m) && (m.t1.includes(p.id) || m.t2.includes(p.id))).length - matches.filter((m) => m.t1.includes(p.id) || m.t2.includes(p.id)).length / 2)),
    farPairs,
    hardMatches: matches.filter(isHard).length,
    lowerMatches: matches.filter((m) => isLowerMatch(m, (id) => levelOf.get(id))).length,
    matches: matches.length,
    distinctFoursomes: foursomes.size,
    mixedMatches: matches.filter((m) => !levelIds.has(m.id)).length,
    distinctMixedFoursomes: new Set(matches.filter((m) => !levelIds.has(m.id)).map((m) => [...m.t1, ...m.t2].sort().join("|"))).size,
    distinctMatchups: matchups.size,
    skipStarts,
    unexplained,
    avgDistinctPartners: finished.reduce((sum, p) => sum + (partners.get(p.id)?.size ?? 0), 0) / finished.length,
    gamesGap: Math.max(...games) - Math.min(...games),
    starts,
    maxInARow: Math.max(...players.map((p) => p.maxConsecutive)),
    maxWait,
    waitOneCourt,
    hostGames: hostIds.size ? finished.filter((p) => hostIds.has(p.id)).reduce((sum, p) => sum + p.games, 0) / hostIds.size : 0,
    partnerTwice,
    straightBack,
    maxWaitMin,
    fromQueue,
    fromLocked,
    thenMix: thenSamples ? thenWithLongest / thenSamples : 0,
    hardPerUpper: upperCount ? hardAppearances / upperCount : 0,
    maxCarries,
    maxWaitC,
    hardOverlaps,
    acOverlaps,
    reliefStarts,
    maxDCarries,
    maxWaitD,
    tierGaps,
    trueRun: (() => {
      const byMinute = new Map<number, Match[]>();
      for (const m of matches) byMinute.set(startAt.get(m.id)!, [...(byMinute.get(startAt.get(m.id)!) ?? []), m]);
      const run = new Map<string, number>();
      let most = 0;
      for (const t of [...byMinute.keys()].sort((a, b) => a - b)) {
        const playing = new Set(byMinute.get(t)!.flatMap((m) => [...m.t1, ...m.t2]));
        const onCourt = new Set(matches.filter((m) => startAt.get(m.id)! < t && endsAt.get(m.id)! > t).flatMap((m) => [...m.t1, ...m.t2]));
        for (const p of finished) {
          if (playing.has(p.id)) {
            run.set(p.id, (run.get(p.id) ?? 0) + 1);
            most = Math.max(most, run.get(p.id)!);
          } else if (!onCourt.has(p.id) && (Number(p.id.slice(1)) < lateFrom || t >= arriveAt)) run.set(p.id, 0);
        }
      }
      return most;
    })(),
    reliefCount: matches.filter((m) => reliefIds.has(m.id)).length,
    reliefUneven: matches.filter((m) => reliefIds.has(m.id) && Math.abs(truePts(m.t1) - truePts(m.t2)) >= 2).length,
    levelCount: matches.filter((m) => levelIds.has(m.id)).length,
    levelUneven: matches.filter((m) => levelIds.has(m.id) && Math.abs(truePts(m.t1) - truePts(m.t2)) >= 2).length,
    mixedCount: matches.filter((m) => !levelIds.has(m.id)).length,
    mixedUneven: matches.filter((m) => !levelIds.has(m.id) && Math.abs(truePts(m.t1) - truePts(m.t2)) >= 2).length,
    unevenTrue,
    newFirst,
    newFirstUneven,
    court2Changes,
    avoidableThird,
    // a 1.0 gap in summed true skill is about a 65% chance for the favourite
    lopsided: scenario.skill
      ? matches.filter((m) => {
          const sum = (team: string[]) => team.reduce((t, id) => t + (trueSkill.get(id) ?? 0), 0);
          return 1 / (1 + Math.exp(-0.62 * Math.abs(sum(m.t1) - sum(m.t2)))) > 0.7;
        }).length
      : 0,
    lateExtra: (() => {
      if (!scenario.late) return 0;
      const after = new Map<string, number>();
      for (const m of matches) if ((startAt.get(m.id) ?? 0) >= arriveAt) for (const id of [...m.t1, ...m.t2]) after.set(id, (after.get(id) ?? 0) + 1);
      const late = finished.filter((p) => Number(p.id.slice(1)) >= lateFrom).map((p) => after.get(p.id) ?? 0);
      const regular = finished.filter((p) => Number(p.id.slice(1)) < lateFrom && !p.isHost).map((p) => after.get(p.id) ?? 0);
      const sorted = [...regular].sort((a, b) => a - b);
      return Math.max(...late) - sorted[Math.floor(sorted.length / 2)];
    })(),
    hostFirstStart: hostFirstStart,
    otherGames: finished.filter((p) => !hostIds.has(p.id)).reduce((sum, p) => sum + p.games, 0) / Math.max(1, finished.filter((p) => !hostIds.has(p.id)).length),
  };
}

export function summarize(scenario: Scenario, nights: number, shuffleRoster: boolean) {
  const random = rng(12345);
  const results = Array.from({ length: nights }, () => playNight(scenario, random, shuffleRoster));
  const avg = (f: (n: Night) => number) => results.reduce((s, n) => s + f(n), 0) / results.length;
  const worst = (f: (n: Night) => number) => Math.max(...results.map(f));
  const best = (f: (n: Night) => number) => Math.min(...results.map(f));
  const tierGaps = results.flatMap((n) => n.tierGaps);
  const waits = results.map((n) => n.maxWaitMin).sort((a, b) => a - b);
  return {
    /** The longest wait of a night, at the 90th percentile of nights: a typical bad night, not the single worst. */
    p90WaitMin: waits[Math.floor(0.9 * (waits.length - 1))],
    /** Average tier-point gap between the two teams, over every match of every night. */
    reliefStarts: avg((n) => n.reliefStarts),
    maxDCarries: worst((n) => n.maxDCarries),
    maxWaitD: worst((n) => n.maxWaitD),
    meanGap: tierGaps.reduce((s, g) => s + g, 0) / Math.max(1, tierGaps.length),
    /** Share of all matches, pooled over the nights, whose teams are 2+ tier points apart by true tier. */
    reliefShare: results.reduce((s, n) => s + n.reliefCount, 0) / Math.max(1, results.reduce((s, n) => s + n.matches, 0)),
    reliefUnevenShare: results.reduce((s, n) => s + n.reliefUneven, 0) / Math.max(1, results.reduce((s, n) => s + n.reliefCount, 0)),
    otherUnevenShare: results.reduce((s, n) => s + n.mixedUneven - n.reliefUneven, 0) / Math.max(1, results.reduce((s, n) => s + n.mixedCount - n.reliefCount, 0)),
    levelShare: results.reduce((s, n) => s + n.levelCount, 0) / Math.max(1, results.reduce((s, n) => s + n.matches, 0)),
    levelUnevenShare: results.reduce((s, n) => s + n.levelUneven, 0) / Math.max(1, results.reduce((s, n) => s + n.levelCount, 0)),
    mixedUnevenShare: results.reduce((s, n) => s + n.mixedUneven, 0) / Math.max(1, results.reduce((s, n) => s + n.mixedCount, 0)),
    unevenShare: results.reduce((s, n) => s + n.unevenTrue, 0) / Math.max(1, results.reduce((s, n) => s + n.matches, 0)),
    /** Share of newcomers' first matches (pooled) that were uneven by true tier. */
    newFirstUnevenShare: results.reduce((s, n) => s + n.newFirstUneven, 0) / Math.max(1, results.reduce((s, n) => s + n.newFirst, 0)),
    court2Changes: results.reduce((s, n) => s + n.court2Changes, 0),
    avoidableThird: results.reduce((s, n) => s + n.avoidableThird, 0),
    trueRun: worst((n) => n.trueRun),
    /** Share of matches whose teams are 2 or more tier points apart (e.g. A+C vs C+C). */
    gap2Share: tierGaps.filter((g) => g >= 2).length / Math.max(1, tierGaps.length),
    /** Share of matches whose favourite by true skill had more than a 70% chance (with `skill` only). */
    lopsidedShare: results.reduce((s, n) => s + n.lopsided, 0) / Math.max(1, results.reduce((s, n) => s + n.matches, 0)),
    matches: avg((n) => n.matches),
    foursomes: avg((n) => n.distinctFoursomes),
    minFoursomes: best((n) => n.distinctFoursomes),
    partners: avg((n) => n.avgDistinctPartners),
    gap: worst((n) => n.gamesGap),
    avgGap: avg((n) => n.gamesGap),
    inARow: worst((n) => n.maxInARow),
    lateExtra: worst((n) => n.lateExtra),
    upperGames: avg((n) => n.upperGames),
    lowerGames: avg((n) => n.lowerGames),
    maxHardOver: worst((n) => n.hardOver),
    farPairs: avg((n) => n.farPairs),
    hardMatches: avg((n) => n.hardMatches),
    lowerMatches: avg((n) => n.lowerMatches),
    wait: worst((n) => n.maxWait),
    partnerTwice: avg((n) => n.partnerTwice),
    straightBack: avg((n) => n.straightBack),
    maxWaitMin: worst((n) => n.maxWaitMin),
    fromQueueShare: avg((n) => (n.matches ? n.fromQueue / n.matches : 0)),
    lockedShare: avg((n) => (n.matches ? n.fromLocked / n.matches : 0)),
    thenMix: avg((n) => n.thenMix),
    hardPerUpper: avg((n) => n.hardPerUpper),
    maxCarries: worst((n) => n.maxCarries),
    maxWaitC: worst((n) => n.maxWaitC),
    /** Of every all-A/B match and another on court at the same time, the share
     * where that other match held both an A and a C (pooled over all nights). */
    acOverlap: results.reduce((s, n) => s + n.acOverlaps, 0) / Math.max(1, results.reduce((s, n) => s + n.hardOverlaps, 0)),
    hardOverlaps: results.reduce((s, n) => s + n.hardOverlaps, 0),
    waitOneCourt: worst((n) => n.waitOneCourt),
    // hard and lower games take four of a small pool and so repeat by design; the check is that ordinary matches stay new
    minRatio: Math.min(...results.map((n) => (n.mixedMatches ? n.distinctMixedFoursomes / n.mixedMatches : 1))),
    /** The worst night's distinct matchups ÷ matches (the same four in new teams is a new matchup). */
    minMatchupRatio: Math.min(...results.map((n) => n.distinctMatchups / n.matches)),
    /** Average share of a night's matches started while a higher-ranked ready player was left out. */
    skipShare: avg((n) => (n.matches ? n.skipStarts / n.matches : 0)),
    /** Passed-over waiting players with no reason, summed over every match start of every night. */
    unexplained: results.reduce((s, n) => s + n.unexplained, 0),
    hostGames: avg((n) => n.hostGames),
    otherGames: avg((n) => n.otherGames),
    hostFirstStart: avg((n) => (Number.isNaN(n.hostFirstStart) ? 999 : n.hostFirstStart)),
    latestHostStart: worst((n) => (Number.isNaN(n.hostFirstStart) ? 999 : n.hostFirstStart)),
  };
}
