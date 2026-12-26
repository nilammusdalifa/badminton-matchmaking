// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../lib/copy";
import { makeBlankPlayer } from "../lib/session";
import type { SkillLevel } from "../types";
import { useSessionStore } from "./useSessionStore";

// Findings from the matchmaking audit (2026-12-25), tested through the store as the umpire uses it.
const KEY = "smashmatch.v1";
const T0 = Date.UTC(2026, 11, 25, 19, 0, 0);
const LEVELS: SkillLevel[] = ["A", "B", "C", "A", "B", "C", "A", "B", "C", "A", "B", "C"];
const saved = (n: number, extra: Record<string, unknown> = {}) => ({
  players: Array.from({ length: n }, (_, i) => makeBlankPlayer("p" + i, "P" + String(i).padStart(2, "0"), LEVELS[i % LEVELS.length], "ready")),
  matches: [],
  courts: [
    { id: "1", name: "Court 1" },
    { id: "2", name: "Court 2" },
  ],
  completedCount: 0,
  totalEstimate: 0,
  sessionName: "Audit",
  sessionSchedule: "",
  sessionEnded: false,
  sessionResultMode: "winner",
  requestedPairs: [],
  history: [],
  photoReminderShown: false,
  queue: [],
  planAhead: true,
  hardGames: true,
  hardEvery: 2,
  ...extra,
});

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}

type R = { current: ReturnType<typeof useSessionStore> };
const court = (r: R, name: string) => r.current.session.courtsVM.find((c) => c.name === name)!;
const offered = (r: R, name: string) => {
  const s = court(r, name).suggestion;
  return s ? `${s.team1Label} vs ${s.team2Label}` : "none";
};
let clock = T0;
const tick = (ms: number) => {
  clock += ms;
  vi.setSystemTime(clock);
};

describe("audit findings", () => {
  beforeEach(() => {
    clock = T0;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    vi.stubGlobal("localStorage", memoryStorage());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("finding 1: with both courts free, starting Court 1 never changes Court 2's four (12 players, 10 rounds)", () => {
    localStorage.setItem(KEY, JSON.stringify(saved(12)));
    const { result } = renderHook(() => useSessionStore());
    const changes: string[] = [];
    for (let round = 1; round <= 10; round++) {
      const before = offered(result, "Court 2");
      act(() => court(result, "Court 1").suggestion!.onStart());
      tick(1000);
      const after = offered(result, "Court 2");
      if (before !== after) changes.push(`round ${round}: ${before} -> ${after}`);
      act(() => court(result, "Court 2").suggestion!.onStart());
      tick(15 * 60000);
      act(() => court(result, "Court 1").match!.onWinT1());
      act(() => court(result, "Court 2").match!.onWinT1());
      tick(1000);
    }
    expect(changes).toEqual([]);
  });

  it("finding 2: Skip next sits a player out of one whole match and doesn't count as waiting (QA TC-14, TC-15)", () => {
    localStorage.setItem(KEY, JSON.stringify(saved(12)));
    const { result } = renderHook(() => useSessionStore());
    const waiting = (name: string) => result.current.session.waitingVM.find((w) => w.name === name);
    const onCard = (name: string, who: string) => offered(result, name).includes(who);
    // pick someone Court 2 would otherwise take
    const s2 = court(result, "Court 2").suggestion!;
    const who = s2.team1Label.split(" & ")[0];
    const sat = waiting(who)!.skipped;
    act(() => waiting(who)!.onSkip());
    expect(onCard("Court 1", who) || onCard("Court 2", who)).toBe(false);
    act(() => court(result, "Court 1").suggestion!.onStart());
    tick(1000);
    expect(onCard("Court 2", who)).toBe(false);
    act(() => court(result, "Court 2").suggestion!.onStart());
    tick(15 * 60000);
    // still skipping until Court 1's match (the one they sat out) finishes, and no wait counted
    const resting = result.current.session.notInRotationVM.find((n) => n.name === who);
    expect(resting).toBeDefined();
    act(() => court(result, "Court 1").match!.onWinT1());
    expect(waiting(who)).toBeDefined();
    expect(waiting(who)!.skipped).toBe(sat);
  });

  it("finding 3: a new night is set up to 30 points, and the next one starts with that choice (QA TC-24)", () => {
    localStorage.setItem(KEY, JSON.stringify(saved(8, { sessionResultMode: "score" })));
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.manage.pointsTo).toBe(21);
    act(() => result.current.manage.onOpenSetup());
    expect(result.current.setup.pointsTo).toBe(21);
    act(() => result.current.setup.onSetPointsTo(30));
    act(() => result.current.setup.finish());
    expect(result.current.manage.pointsTo).toBe(30);
    expect(result.current.manage.rulesText).toBe(copy.manage.rulesScore(30));
    act(() => result.current.manage.onOpenSetup());
    expect(result.current.setup.pointsTo).toBe(30);
  });

  it("finding 3: a match to 30 isn't over at 21-15, and keeps its rule when the setting changes", () => {
    localStorage.setItem(KEY, JSON.stringify(saved(8, { sessionResultMode: "score", pointsTo: 30 })));
    const { result } = renderHook(() => useSessionStore());
    act(() => court(result, "Court 1").suggestion!.onStart());
    // the setting changes mid-match: the match keeps the rule it started with
    act(() => result.current.manage.onSetPointsTo(21));
    act(() => court(result, "Court 1").match!.onEnterScore());
    for (let i = 0; i < 21; i++) act(() => result.current.scorekeeper.addT1());
    for (let i = 0; i < 15; i++) act(() => result.current.scorekeeper.addT2());
    expect(result.current.scorekeeper.isGameOver).toBe(false);
    expect(result.current.scorekeeper.isLikelyIncomplete).toBe(true);
    expect(court(result, "Court 1").state).toBe("playing");
    for (let i = 0; i < 9; i++) act(() => result.current.scorekeeper.addT1());
    expect(result.current.scorekeeper.isGameOver).toBe(true);
    expect(court(result, "Court 1").state).toBe("scoreNeeded");
  });

  it("finding 5: Confirm all keeps the listed tier of the newcomers who played as expected (QA TC-27)", () => {
    const names = ["P00", "P01", "P02", "P03", "P04", "P05", "P06", "P07"];
    const players = names.map((n, i) => ({ ...makeBlankPlayer("p" + i, n, "B", "ready"), ...(i < 4 ? { tierUnconfirmed: true as const } : {}) }));
    localStorage.setItem(KEY, JSON.stringify(saved(8, { players })));
    const { result } = renderHook(() => useSessionStore());
    act(() => court(result, "Court 1").suggestion!.onStart());
    tick(1000);
    act(() => court(result, "Court 2").suggestion!.onStart());
    tick(15 * 60000);
    act(() => court(result, "Court 1").match!.onWinT1());
    act(() => court(result, "Court 2").match!.onWinT1());
    const checks = result.current.session.tierChecks;
    expect(checks.length).toBeGreaterThan(0);
    const ids = checks.map((c) => c.id);
    act(() => result.current.session.onConfirmAllTiers(ids));
    expect(result.current.session.tierChecks).toHaveLength(0);
    expect(result.current.manage.players.find((p) => p.name === "P00")).toBeDefined();
  });

  it("finding 7: Manage says where each partner request stands, and why it waits (QA TC-18/19/20)", () => {
    localStorage.setItem(KEY, JSON.stringify(saved(8, { requestedPairs: [["p0", "p3"], ["p1", "p2"]] })));
    const { result } = renderHook(() => useSessionStore());
    const rows = () => result.current.manage.requestedPairsVM;
    // both courts free and nothing in the way: the first request goes into the next match
    expect(rows()[0].waiting).toBe(false);
    expect(rows()[0].status).toBe(copy.manage.requestNext);
    // a player who is resting: the request is kept and says so
    act(() => result.current.session.waitingVM.find((w) => w.name === "P03")!.onPause());
    expect(rows()).toHaveLength(2);
    expect(rows()[0].waiting).toBe(true);
    expect(rows()[0].status).toBe(copy.manage.requestWait.resting);
  });

  it("finding 7: a locked planned match goes before a request that isn't in it", () => {
    const names = Array.from({ length: 16 }, (_, i) => "P" + String(i).padStart(2, "0"));
    const players = names.map((n, i) => makeBlankPlayer("p" + i, n, LEVELS[i % LEVELS.length], "ready"));
    localStorage.setItem(KEY, JSON.stringify(saved(16, { players })));
    const { result } = renderHook(() => useSessionStore());
    act(() => court(result, "Court 1").suggestion!.onStart());
    tick(1000);
    act(() => court(result, "Court 2").suggestion!.onStart());
    tick(1000);
    // 8 wait with both courts playing, so the plan is locked: ask for two who are not in the first locked match
    const locked = result.current.session.queueVM[0];
    expect(locked.locked).toBe(true);
    const inFirst = [...locked.team1Label.split(" & "), ...locked.team2Label.split(" & ")];
    const waiting = result.current.session.waitingVM.map((w) => w.name).filter((n) => !inFirst.includes(n));
    const [x, y] = waiting.slice(0, 2).map((n) => result.current.manage.players.find((pl) => pl.name === n)!.id);
    act(() => {
      result.current.manage.onRequestAChange({ target: { value: x } } as never);
      result.current.manage.onRequestBChange({ target: { value: y } } as never);
    });
    act(() => result.current.manage.onAddPartnerRequest());
    expect(result.current.manage.requestedPairsVM).toHaveLength(1);
    expect(result.current.manage.requestedPairsVM[0].status).toBe(copy.manage.requestWait.locked);
  });

  it("finding 8: Manage says when there are too few confirmed A and B players for hard matches (QA TC-30)", () => {
    const mk = (levels: SkillLevel[], unconfirmed: number[] = []) =>
      levels.map((lv, i) => ({ ...makeBlankPlayer("p" + i, "P0" + i, lv, "ready"), ...(unconfirmed.includes(i) ? { tierUnconfirmed: true as const } : {}) }));
    // 5 confirmed upper players: nothing to say
    localStorage.setItem(KEY, JSON.stringify(saved(8, { players: mk(["A", "B", "A", "B", "B", "C", "D", "D"]) })));
    const first = renderHook(() => useSessionStore());
    expect(first.result.current.manage.hardNote).toBeNull();
    first.unmount();
    // 3 confirmed (a fourth is still a guess, a host doesn't count): the note says how many there are
    const players = mk(["A", "B", "A", "A", "C", "C", "D", "D"], [3]);
    players[2] = { ...players[2], isHost: true };
    localStorage.setItem(KEY, JSON.stringify(saved(8, { players })));
    const second = renderHook(() => useSessionStore());
    expect(second.result.current.manage.hardNote).toBe(copy.manage.hardFew(2));
  });

  it("finding 9: cancelling a match puts back the partner request it used, once (QA TC-17)", () => {
    localStorage.setItem(KEY, JSON.stringify(saved(8, { requestedPairs: [["p0", "p3"]] })));
    const { result } = renderHook(() => useSessionStore());
    const first = result.current.manage.requestedPairsVM[0];
    expect(first.label).toBe("P00 + P03");
    // the next match has the pair on one team, so the request is used up
    act(() => court(result, "Court 1").suggestion!.onStart());
    expect(result.current.manage.requestedPairsVM).toHaveLength(0);
    // the umpire adds the same pair again, then cancels the match
    act(() => {
      result.current.manage.onRequestAChange({ target: { value: "p3" } } as never);
      result.current.manage.onRequestBChange({ target: { value: "p0" } } as never);
    });
    act(() => result.current.manage.onAddPartnerRequest());
    expect(result.current.manage.requestedPairsVM).toHaveLength(1);
    const live = result.current.matches.matchLogVM.find((m) => m.status === "in_progress");
    act(() => live!.onDelete());
    act(() => result.current.confirm.onConfirm());
    expect(result.current.manage.requestedPairsVM).toHaveLength(1);
  });

  it("finding 9: cancelling brings a used request back when it wasn't added again", () => {
    localStorage.setItem(KEY, JSON.stringify(saved(8, { requestedPairs: [["p0", "p3"]] })));
    const { result } = renderHook(() => useSessionStore());
    act(() => court(result, "Court 1").suggestion!.onStart());
    expect(result.current.manage.requestedPairsVM).toHaveLength(0);
    act(() => result.current.matches.matchLogVM[0].onDelete());
    act(() => result.current.confirm.onConfirm());
    expect(result.current.manage.requestedPairsVM.map((r) => r.label)).toEqual(["P00 + P03"]);
  });

  it("finding 11: after a match is deleted the next one gets a number nobody has (QA TC-32)", () => {
    localStorage.setItem(KEY, JSON.stringify(saved(12)));
    const { result } = renderHook(() => useSessionStore());
    act(() => court(result, "Court 1").suggestion!.onStart());
    tick(1000);
    act(() => court(result, "Court 2").suggestion!.onStart());
    tick(15 * 60000);
    act(() => court(result, "Court 1").match!.onWinT1());
    act(() => court(result, "Court 2").match!.onWinT1());
    act(() => court(result, "Court 1").suggestion!.onStart());
    // delete match 2 (1, 2, 3 -> 1, 3), then start another
    const log = result.current.matches.matchLogVM;
    const two = log.find((m) => m.matchNumber === 2)!;
    act(() => two.onDelete());
    act(() => result.current.confirm.onConfirm());
    tick(1000);
    act(() => court(result, "Court 2").suggestion!.onStart());
    const nums = result.current.matches.matchLogVM.map((m) => m.matchNumber).sort((a, b) => a - b);
    expect(new Set(nums).size).toBe(nums.length);
    expect(nums).toEqual([1, 3, 4]);
  });

  it("finding 10: Leave then Undo straight away keeps the sat-out count, and the button says Undo (QA TC-05)", () => {
    localStorage.setItem(KEY, JSON.stringify(saved(10)));
    const { result } = renderHook(() => useSessionStore());
    const row = (name: string) => result.current.manage.managePlayersVM.find((p) => p.name === name)!;
    act(() => court(result, "Court 1").suggestion!.onStart());
    tick(1000);
    const waiter = result.current.session.waitingVM.find((w) => w.skipped > 0)!;
    const before = waiter.skipped;
    expect(before).toBeGreaterThan(0);
    act(() => row(waiter.name).actions.find((a) => a.label === copy.status.leave)!.onClick());
    expect(row(waiter.name).actions[0].label).toBe(copy.status.undoLeave);
    act(() => row(waiter.name).actions[0].onClick());
    expect(result.current.session.waitingVM.find((w) => w.name === waiter.name)!.skipped).toBe(before);
    // leave again, and let a match start first: no undo, they rejoin afresh
    act(() => row(waiter.name).actions.find((a) => a.label === copy.status.leave)!.onClick());
    tick(1000);
    act(() => court(result, "Court 2").suggestion!.onStart());
    expect(row(waiter.name).actions[0].label).toBe(copy.status.rejoin);
  });

  it("finding 13: each match records whether it started as the app picked, shuffled or changed by hand (QA TC-34)", () => {
    localStorage.setItem(KEY, JSON.stringify(saved(12)));
    const { result } = renderHook(() => useSessionStore());
    const savedMatches = () => (JSON.parse(localStorage.getItem(KEY)!).matches as { madeBy?: string; courtId: string }[]).map((m) => m.madeBy);
    // 1. as suggested
    act(() => court(result, "Court 1").suggestion!.onStart());
    // 2. after Shuffle on Court 2
    tick(1000);
    act(() => court(result, "Court 2").suggestion!.onRegenerate());
    act(() => court(result, "Court 2").suggestion!.onStart());
    expect(savedMatches()).toEqual(["app", "shuffled"]);
    tick(15 * 60000);
    act(() => court(result, "Court 1").match!.onWinT1());
    act(() => court(result, "Court 2").match!.onWinT1());
    // 3. the edit sheet opened and started untouched is still the app's pick; changed, it is by hand
    act(() => court(result, "Court 1").onEdit!());
    act(() => result.current.editMatch.onStart());
    tick(1000);
    act(() => court(result, "Court 2").onEdit!());
    const slot = result.current.editMatch.t1A;
    act(() => result.current.editMatch.onClearSlot("t1A"));
    const swapIn = result.current.editMatch.editablePlayers.map((p) => p.id).find((id) => ![result.current.editMatch.t1B, result.current.editMatch.t2A, result.current.editMatch.t2B, slot].includes(id))!;
    act(() => result.current.editMatch.onPickPlayer(swapIn));
    act(() => result.current.editMatch.onStart());
    expect(savedMatches().slice(2)).toEqual(["app", "edited"]);
    // the umpire sees the share that was changed
    expect(result.current.matches.pickSummary).toContain("1");
    expect(result.current.matches.pickSummary).toBeTruthy();
  });

  it("finding 14: once the night is over an open match says Not finished and nobody is marked Behind (QA TC-31, TC-33)", () => {
    const T = Date.UTC(2026, 11, 25, 19, 0, 0);
    const done = (n: number, four: string[]) => ({ id: "m" + (T + n * 60000), round: 0, num: n, courtId: "1", status: "completed", t1: [four[0], four[1]], t2: [four[2], four[3]], s1: 21, s2: 10, elapsedAtTick0: 0 });
    const matches = [
      done(1, ["p0", "p1", "p2", "p3"]),
      done(2, ["p0", "p1", "p2", "p3"]),
      done(3, ["p0", "p1", "p2", "p3"]),
      { ...done(4, ["p4", "p5", "p6", "p7"]), courtId: "2", status: "in_progress", s1: 0, s2: 0 },
    ];
    const base = saved(8, { matches });
    // while it is running: Live, and p7 is behind the busiest player
    localStorage.setItem(KEY, JSON.stringify({ ...base, sessionEnded: false }));
    const live = renderHook(() => useSessionStore());
    expect(live.result.current.matches.matchLogVM.find((m) => m.status === "in_progress")!.notFinished).toBeFalsy();
    expect(live.result.current.rankings.rankingsVM.some((r) => r.behind)).toBe(true);
    live.unmount();
    // the night has ended: the open match is Not finished, and the final list has no Behind
    localStorage.setItem(KEY, JSON.stringify({ ...base, sessionEnded: true }));
    const over = renderHook(() => useSessionStore());
    expect(over.result.current.matches.matchLogVM.find((m) => m.status === "in_progress")!.notFinished).toBe(true);
    expect(over.result.current.rankings.rankingsVM.some((r) => r.behind)).toBe(false);
  });
  it("QA TC-43: once the night is over the Fewest matches row shows the average only, no behind count or warning marks", () => {
    const T = Date.UTC(2026, 11, 25, 19, 0, 0);
    const done = (n: number, four: string[]) => ({ id: "m" + (T + n * 60000), round: 0, num: n, courtId: "1", status: "completed", t1: [four[0], four[1]], t2: [four[2], four[3]], s1: 21, s2: 10, elapsedAtTick0: 0 });
    const matches = [done(1, ["p0", "p1", "p2", "p3"]), done(2, ["p0", "p1", "p2", "p3"]), done(3, ["p0", "p1", "p2", "p3"]), { ...done(4, ["p4", "p5", "p6", "p7"]), courtId: "2", status: "in_progress", s1: 0, s2: 0 }];
    const base = saved(8, { matches });
    localStorage.setItem(KEY, JSON.stringify({ ...base, sessionEnded: false }));
    const live = renderHook(() => useSessionStore());
    expect(live.result.current.session.gamesPlayedVM.behind).toBeGreaterThan(0);
    expect(live.result.current.session.gamesPlayedVM.rows.some((r) => r.warn)).toBe(true);
    live.unmount();
    localStorage.setItem(KEY, JSON.stringify({ ...base, sessionEnded: true }));
    const over = renderHook(() => useSessionStore());
    expect(over.result.current.session.gamesPlayedVM.average).toBeGreaterThan(0);
    expect(over.result.current.session.gamesPlayedVM.behind).toBe(0);
    expect(over.result.current.session.gamesPlayedVM.rows.some((r) => r.warn)).toBe(false);
  });
  it("QA TC-44: with 8 or fewer here and exactly four at A or B, Manage says hard matches come every 3rd round, only while the setting is on and not already every 3rd round", () => {
    const mk = (levels: SkillLevel[]) => levels.map((lv, i) => makeBlankPlayer("p" + i, "P0" + i, lv, "ready"));
    const four = mk(["A", "B", "A", "B", "C", "C", "D", "D"]);
    localStorage.setItem(KEY, JSON.stringify(saved(8, { players: four, hardGames: true, hardEvery: 2 })));
    const on = renderHook(() => useSessionStore());
    expect(on.result.current.manage.hardNote).toBe(copy.manage.hardSameFour(3));
    on.unmount();
    localStorage.setItem(KEY, JSON.stringify(saved(8, { players: four, hardGames: false, hardEvery: 2 })));
    const off = renderHook(() => useSessionStore());
    expect(off.result.current.manage.hardNote).toBeNull();
    off.unmount();
    // already every 3rd round: nothing changes, nothing to say
    localStorage.setItem(KEY, JSON.stringify(saved(8, { players: four, hardGames: true, hardEvery: 3 })));
    const third = renderHook(() => useSessionStore());
    expect(third.result.current.manage.hardNote).toBeNull();
    third.unmount();
    // a ninth player: back to the setting
    localStorage.setItem(KEY, JSON.stringify(saved(9, { players: [...four, makeBlankPlayer("p8", "P08", "C", "ready")], hardGames: true, hardEvery: 2 })));
    const back = renderHook(() => useSessionStore());
    expect(back.result.current.manage.hardNote).toBeNull();
  });
  it("Pair by form is gone: a session saved with it still opens, Manage has no switch, and a winning run changes nothing about the teams, notes or tags", () => {
    // four players, p0+p1 have beaten p2+p3 three times
    const T = Date.UTC(2026, 11, 25, 19, 0, 0);
    const won = (n: number) => ({ id: "m" + (T + n * 60000), round: 0, num: n, courtId: "1", status: "completed", t1: ["p0", "p1"], t2: ["p2", "p3"], s1: 21, s2: 10, elapsedAtTick0: 0 });
    for (const pairByForm of [true, false]) {
      const base = saved(4, { matches: [won(1), won(2), won(3)], completedCount: 3, courts: [{ id: "1", name: "Court 1" }], pairByForm });
      localStorage.setItem(KEY, JSON.stringify(base));
      const { result, unmount } = renderHook(() => useSessionStore());
      const manage = result.current.manage as unknown as Record<string, unknown>;
      expect("pairByForm" in manage).toBe(false);
      expect("onTogglePairByForm" in manage).toBe(false);
      expect(court(result, "Court 1").suggestion!.reason).not.toMatch(/streak|struggling/);
      expect(result.current.session.waitingVM.some((w) => "form" in w)).toBe(false);
      unmount();
    }
  });
});
