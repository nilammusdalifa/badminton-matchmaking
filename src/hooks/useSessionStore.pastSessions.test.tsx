// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Match, Player } from "../types";
import type { FirebasePayload } from "../lib/firebaseSync";
import { copy } from "../lib/copy";
import { readLibrary } from "../lib/library";
import { OUTBOX_KEY } from "../lib/sessionSwitch";
import { makeBlankPlayer, markReady } from "../lib/session";

// Phase 4: a new session is a new night with its own live link, and the old night is kept, in Past sessions and
// at its old link. Firebase is faked: the test plays the server's snapshots and records every save and its link.
const fb = vi.hoisted(() => ({
  listeners: {} as Record<string, ((p: unknown) => void) | undefined>,
  unsubscribed: [] as string[],
  pushes: [] as { id: string; base: unknown; baseRev: number; mine: { players: { name: string }[]; matches: { id: string }[]; sessionEnded: boolean; sessionName: string } }[],
  ownership: [] as { id: string; pin: string; uid: string }[],
  offline: false,
}));
vi.mock("../lib/firebase", () => ({
  firebaseConfigured: true,
  auth: { currentUser: { uid: "host-uid" } },
  database: {},
  ensureAnonymousAuth: () => Promise.resolve("host-uid"),
}));
vi.mock("../lib/firebaseSync", async (orig) => {
  const real = await orig<typeof import("../lib/firebaseSync")>();
  return {
    ...real,
    pushSessionOwnership: (id: string, pin: string, uid: string) => void fb.ownership.push({ id, pin, uid }),
    // the server confirms a final copy once it has been accepted
    confirmSessionEnded: async (id: string) => fb.pushes.some((p) => p.id === id && p.mine.sessionEnded),
    // live sharing's connection is not under test here: the phone counts as connected
    subscribeToConnection: () => () => {},
    subscribeToRemoteSession: (id: string, cb: (p: unknown) => void) => {
      fb.listeners[id] = cb;
      return () => void fb.unsubscribed.push(id);
    },
    pushSessionMerged: vi.fn(async (id: string, base: unknown, baseRev: number, mine: (typeof fb.pushes)[number]["mine"]) => {
      if (fb.offline) return { ok: false, code: "UNAVAILABLE" };
      fb.pushes.push({ id, base, baseRev, mine });
      return { ok: true, committed: { ...mine, rev: baseRev + 1 }, dropped: [] };
    }),
  };
});

const { useSessionStore } = await import("./useSessionStore");

const KEY = "smashmatch.v1";
const last = <T,>(a: T[]) => a[a.length - 1];
const T0 = 1_798_000_000_000;
const OLD = "s-old";

function memoryStorage() {
  const items = new Map<string, string>();
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}
const done = (n: number, ids: [string, string, string, string], extra: Partial<Match> = {}): Match => ({ id: "m" + (T0 + n * 1000), round: 0, num: n, courtId: "1", status: "completed", t1: [ids[0], ids[1]], t2: [ids[2], ids[3]], s1: 21, s2: 12, elapsedAtTick0: 0, madeBy: "app", ...extra });
const night = (extra: Record<string, unknown> = {}) => ({
  players: ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => markReady(makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), T0)) as Player[],
  matches: [done(1, ["a", "b", "c", "d"]), done(2, ["e", "f", "g", "h"])],
  courts: [{ id: "1", name: "Court 1" }],
  completedCount: 2, totalEstimate: 0, sessionName: "Old night", sessionSchedule: "Wed", sessionEnded: false, sessionResultMode: "score" as const,
  requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true,
  ...extra,
});
type R = { current: ReturnType<typeof useSessionStore> };
const lib = () => {
  const r = readLibrary(localStorage);
  return r.status === "ok" ? r.library : null;
};
const identity = () => JSON.parse(localStorage.getItem("smashmatch.identity.v1")!) as { sessionId: string; sessionPin: string };
const pushesTo = (id: string) => fb.pushes.filter((p) => p.id === id);
const typed = (r: R, name: string) => {
  act(() => r.current.setup.onNewPlayerNameChange({ target: { value: name } } as React.ChangeEvent<HTMLInputElement>));
  act(() => r.current.setup.onAddPlayer());
};

/** The app open on the old night, in step with the server (rev 5). */
async function openOldNight(extra: Record<string, unknown> = {}) {
  const saved = night(extra);
  localStorage.setItem(KEY, JSON.stringify(saved));
  localStorage.setItem("smashmatch.sync.v1", JSON.stringify({ sessionId: OLD, baseRev: 5, base: saved }));
  const hook = renderHook(() => useSessionStore());
  await waitFor(() => expect(fb.listeners[OLD]).toBeDefined());
  act(() => fb.listeners[OLD]!({ ...saved, rev: 5 } as FirebasePayload));
  return hook;
}
const startNew = (r: R, names = ["Pia", "Qori", "Rina", "Sari"]) => {
  act(() => r.current.header.onOpenSetup());
  for (const n of names) typed(r, n);
  act(() => r.current.setup.onAddCourt());
  act(() => r.current.setup.finish());
};

describe("starting a new session", () => {
  beforeEach(() => {
    fb.listeners = {};
    fb.unsubscribed = [];
    fb.pushes = [];
    fb.ownership = [];
    fb.offline = false;
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: OLD, sessionPin: "123456" }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the old night in Past sessions with every match, before anything else changes", async () => {
    const { result } = await openOldNight();
    startNew(result);
    const saved = lib()!.sessions;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ kind: "full", sessionId: OLD, name: "Old night", savedFrom: "new", deletedAt: null });
    expect(saved[0].players).toHaveLength(8);
    expect(saved[0].matches.map((m) => [m.t1, m.t2, m.s1, m.s2])).toEqual([[["a", "b"], ["c", "d"], 21, 12], [["e", "f"], ["g", "h"], 21, 12]]);
  });

  it("makes sure the old night's final copy is at the old link, ended, and that the old link never gets the new roster", async () => {
    const { result } = await openOldNight();
    startNew(result);
    await waitFor(() => expect(pushesTo(OLD).length).toBeGreaterThan(0));
    const final = last(pushesTo(OLD))!;
    expect(final.mine.sessionEnded).toBe(true);
    expect(final.mine.matches).toHaveLength(2);
    // built on what the server held: rev 5, plus one for each save this phone had already made to the old link
    expect(final.baseRev).toBe(5 + pushesTo(OLD).length - 1);
    for (const p of pushesTo(OLD)) expect(p.mine.players.map((x) => x.name)).not.toContain("Pia");
    expect(localStorage.getItem(OUTBOX_KEY) && JSON.parse(localStorage.getItem(OUTBOX_KEY)!).items).toEqual([]); // sent, so no longer waiting
  });

  it("moves to a new link: its own id, the same PIN, stamped to Firebase, and nothing of the old night in it", async () => {
    const { result } = await openOldNight();
    startNew(result);
    const next = identity();
    expect(next.sessionId).not.toBe(OLD);
    expect(next.sessionPin).toBe("123456");
    await waitFor(() => expect(fb.listeners[next.sessionId]).toBeDefined());
    expect(fb.unsubscribed).toContain(OLD);
    expect(fb.ownership.some((o) => o.id === next.sessionId && o.pin === "123456" && o.uid === "host-uid")).toBe(true);
    act(() => fb.listeners[next.sessionId]!(null)); // a link with nothing on it yet
    await waitFor(() => expect(pushesTo(next.sessionId).length).toBeGreaterThan(0));
    const first = pushesTo(next.sessionId)[0];
    expect(first.base).toBeNull();
    expect(first.baseRev).toBe(0);
    expect(first.mine.players.map((p) => p.name).sort()).toEqual(["Pia", "Qori", "Rina", "Sari"]);
    expect(first.mine.matches).toHaveLength(0);
    expect(first.mine.sessionEnded).toBe(false);
  });

  it("shows the new link for tonight, with a copy button", async () => {
    const { result } = await openOldNight();
    expect(result.current.library.newLink).toBeNull();
    startNew(result);
    expect(result.current.library.newLink?.url).toContain("?view=" + identity().sessionId);
    act(() => result.current.library.newLink!.onDismiss());
    expect(result.current.library.newLink).toBeNull();
  });

  it("ignores a late update from the old link, so another phone still watching it can't change tonight", async () => {
    const { result } = await openOldNight();
    startNew(result);
    const next = identity().sessionId;
    act(() => fb.listeners[next]!(null));
    await waitFor(() => expect(pushesTo(next).length).toBeGreaterThan(0));
    const before = fb.pushes.length;
    // the umpire on another phone scores one more match on the old link, and the update reaches this phone late
    act(() => fb.listeners[OLD]?.({ ...night({ matches: [done(1, ["a", "b", "c", "d"]), done(2, ["e", "f", "g", "h"]), done(3, ["a", "c", "e", "g"])], sessionEnded: true }), rev: 9 } as FirebasePayload));
    expect(result.current.manage.playersCount).toBe(4);
    expect(result.current.matches.matchLogVM).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 30));
    for (const p of fb.pushes.slice(before)) expect(p.id).not.toBe(OLD);
  });

  it("when offline, keeps the old night's final copy and sends it once back online", async () => {
    const { result } = await openOldNight();
    await waitFor(() => expect(pushesTo(OLD).length).toBeGreaterThan(0)); // the night is in step with the server
    const before = pushesTo(OLD).length;
    fb.offline = true;
    startNew(result);
    await waitFor(() => expect(JSON.parse(localStorage.getItem(OUTBOX_KEY)!).items).toHaveLength(1));
    expect(pushesTo(OLD)).toHaveLength(before); // nothing new reached the old link
    expect(lib()!.sessions).toHaveLength(1); // the past session doesn't wait for the network
    fb.offline = false;
    act(() => void window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(last(pushesTo(OLD))?.mine.sessionEnded).toBe(true));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(OUTBOX_KEY)!).items).toEqual([]));
  });

  it("still sends the final copy after the app is closed and opened again", async () => {
    const first = await openOldNight();
    fb.offline = true;
    startNew(first.result);
    await waitFor(() => expect(JSON.parse(localStorage.getItem(OUTBOX_KEY)!).items).toHaveLength(1));
    first.unmount();
    fb.offline = false;
    fb.pushes = [];
    renderHook(() => useSessionStore());
    await waitFor(() => expect(last(pushesTo(OLD))?.mine.sessionEnded).toBe(true));
  });

  it("starts again from a clean slate: nothing carries over but the PIN, and the name when none is typed", async () => {
    const { result } = await openOldNight();
    startNew(result);
    expect(result.current.manage.playersCount).toBe(4);
    expect(result.current.matches.matchLogVM).toHaveLength(0);
    // a name left empty in the wizard is last session's name, not "New session" (polish, 2026-12-30)
    expect(result.current.header.sessionName).toBe("Old night");
  });
});

describe("leaving the wizard without starting", () => {
  beforeEach(() => {
    fb.listeners = {};
    fb.unsubscribed = [];
    fb.pushes = [];
    fb.ownership = [];
    fb.offline = false;
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: OLD, sessionPin: "123456" }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("closing it halfway brings the old night back, with its old link, and saves nothing", async () => {
    const { result } = await openOldNight();
    act(() => result.current.header.onOpenSetup());
    typed(result, "Pia");
    typed(result, "Qori");
    expect(result.current.setup.rosterPlayers).toHaveLength(2);
    act(() => result.current.setup.close());
    expect(result.current.manage.playersCount).toBe(8);
    expect(result.current.matches.matchLogVM).toHaveLength(2);
    expect(identity().sessionId).toBe(OLD);
    expect(lib()!.sessions).toHaveLength(0);
    expect(JSON.parse(localStorage.getItem(KEY)!).players).toHaveLength(8);
    expect(fb.listeners[OLD]).toBeDefined();
    expect(fb.unsubscribed).not.toContain(OLD);
    await new Promise((r) => setTimeout(r, 30));
    for (const p of fb.pushes) expect(p.mine.players.map((x) => x.name)).not.toContain("Pia");
  });

  it("while it is open, the old night is still what is saved and still what the old link holds", async () => {
    const { result } = await openOldNight();
    act(() => result.current.header.onOpenSetup());
    typed(result, "Pia");
    const saved = JSON.parse(localStorage.getItem(KEY)!);
    expect(saved.players).toHaveLength(8);
    expect(saved.matches).toHaveLength(2);
  });

  it("a reload with the wizard open comes back to the old night and its old link", async () => {
    const first = await openOldNight();
    act(() => first.result.current.header.onOpenSetup());
    typed(first.result, "Pia");
    first.unmount();
    fb.listeners = {};
    const again = renderHook(() => useSessionStore());
    expect(again.result.current.manage.playersCount).toBe(8);
    expect(again.result.current.setup.open).toBe(false);
    expect(identity().sessionId).toBe(OLD);
    await waitFor(() => expect(fb.listeners[OLD]).toBeDefined());
  });

  it("keeps showing what another phone changes on the old night while the wizard is open", async () => {
    const { result } = await openOldNight();
    act(() => result.current.header.onOpenSetup());
    typed(result, "Pia");
    act(() => fb.listeners[OLD]!({ ...night({ matches: [done(1, ["a", "b", "c", "d"]), done(2, ["e", "f", "g", "h"]), done(3, ["a", "c", "e", "g"])], completedCount: 3 }), rev: 9 } as FirebasePayload));
    expect(result.current.setup.rosterPlayers.map((p) => p.name)).toEqual(["Pia"]); // the new night's draft is untouched
    act(() => result.current.setup.close());
    expect(result.current.matches.matchLogVM).toHaveLength(3);
  });
});

describe("Erase results", () => {
  beforeEach(() => {
    fb.listeners = {};
    fb.unsubscribed = [];
    fb.pushes = [];
    fb.offline = false;
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: OLD, sessionPin: "123456" }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("saves a copy to Past sessions first when a match was finished, and says so in the dialog", async () => {
    const { result } = await openOldNight();
    act(() => result.current.manage.onResetSession());
    expect(result.current.confirm.body).toBe(copy.confirm.resetSavesBody);
    act(() => result.current.confirm.onConfirm());
    const saved = lib()!.sessions;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ savedFrom: "erase", sessionId: OLD, linkMoved: true });
    expect(saved[0].matches).toHaveLength(2);
    expect(result.current.matches.matchLogVM).toHaveLength(0);
  });

  it("keeps the same link", async () => {
    const { result } = await openOldNight();
    act(() => result.current.manage.onResetSession());
    act(() => result.current.confirm.onConfirm());
    expect(identity().sessionId).toBe(OLD);
    expect(fb.unsubscribed).not.toContain(OLD);
  });

  it("saves nothing when no match was finished, and the dialog doesn't promise it", async () => {
    const { result } = await openOldNight({ matches: [], completedCount: 0 });
    act(() => result.current.manage.onResetSession());
    expect(result.current.confirm.body).toBe(copy.confirm.resetBody);
    act(() => result.current.confirm.onConfirm());
    expect(lib()!.sessions).toHaveLength(0);
  });

  it("clears 'Kept open for 1 more match' and an ended night, so the court and the session are normal again", async () => {
    // The court closes at 21:00. A real clock past that time pauses it (correctly), so the test sets its own clock:
    // 19:00 on the phone's local clock, which is what the app compares a closing time with. Only the date is faked.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 30, 19, 0));
    const { result } = await openOldNight({
      courts: [{ id: "1", name: "Court 1", closesAt: "21:00", keepOpenFor: "21:00", keepOpenBase: 2 }],
      sessionEnded: true,
    });
    act(() => result.current.manage.onResetSession());
    act(() => result.current.confirm.onConfirm());
    const saved = JSON.parse(localStorage.getItem(KEY)!);
    expect(saved.courts[0]).toEqual({ id: "1", name: "Court 1", closesAt: "21:00" });
    expect(saved.sessionEnded).toBe(false);
  });
});

describe("Past sessions in Manage", () => {
  beforeEach(() => {
    fb.listeners = {};
    fb.unsubscribed = [];
    fb.pushes = [];
    fb.offline = false;
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: OLD, sessionPin: "123456" }));
  });
  afterEach(() => vi.unstubAllGlobals());

  async function withTwoPast() {
    const hook = await openOldNight();
    startNew(hook.result); // the old night becomes a past session
    return hook;
  }

  it("lists nights newest first with date, name, players, matches and winner", async () => {
    const { result } = await withTwoPast();
    const rows = result.current.library.past.rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Old night", playersCount: 8, matchesCount: 2, summaryOnly: false });
    expect(typeof rows[0].dateLabel).toBe("string");
    expect(rows[0].dateLabel.length).toBeGreaterThan(3);
  });

  it("opens one read-only: final rankings and every match", async () => {
    const { result } = await withTwoPast();
    const detail = result.current.library.past.detail(result.current.library.past.rows[0].id)!;
    expect(detail.matches.map((m) => m.team1 + " v " + m.team2 + " " + m.score)).toEqual(["A & B v C & D 21–12", "E & F v G & H 21–12"]);
    expect(detail.rankings.length).toBe(8);
    expect(detail.canCopyLink).toBe(true);
  });

  it("copies the night's own link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    const { result } = await withTwoPast();
    await act(async () => result.current.library.past.onCopyLink(result.current.library.past.rows[0].id));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("?view=" + OLD));
  });

  it("shares the night's own link through the phone's share menu when there is one (TC-72)", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn();
    vi.stubGlobal("navigator", { ...navigator, share, clipboard: { writeText } });
    const { result } = await withTwoPast();
    await act(async () => result.current.library.past.onCopyLink(result.current.library.past.rows[0].id));
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: expect.stringContaining("?view=" + OLD) }));
    expect(writeText).not.toHaveBeenCalled();
  });

  it("deleting marks it deleted and takes it off the list", async () => {
    const { result } = await withTwoPast();
    const id = result.current.library.past.rows[0].id;
    act(() => result.current.library.past.onDelete(id));
    expect(result.current.library.past.rows).toHaveLength(0);
    expect(lib()!.sessions[0].deletedAt).not.toBeNull();
  });

  it("an erased night can't copy a link that now shows a later night", async () => {
    const { result } = await openOldNight();
    act(() => result.current.manage.onResetSession());
    act(() => result.current.confirm.onConfirm());
    const detail = result.current.library.past.detail(result.current.library.past.rows[0].id)!;
    expect(detail.canCopyLink).toBe(false);
  });

  it("shows old history as summary only", async () => {
    const saved = night();
    localStorage.setItem(KEY, JSON.stringify({ ...saved, history: [{ id: "s0", name: "Ancient", schedule: "", endedAt: new Date(T0 - 864e5).toISOString(), completedCount: 7, playersCount: 6, courtsCount: 1, topRankings: [{ rank: 1, name: "Zed", wins: 4, losses: 0 }] }] }));
    const { result } = renderHook(() => useSessionStore());
    const row = result.current.library.past.rows.find((r) => r.name === "Ancient")!;
    expect(row).toMatchObject({ summaryOnly: true, winner: "Zed", matchesCount: 7, playersCount: 6 });
    expect(result.current.library.past.detail(row.id)).toMatchObject({ summaryOnly: true, matches: [] });
  });
});
