// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Match } from "../types";
import type { FirebasePayload } from "../lib/firebaseSync";
import type { LiveEntry } from "../lib/livePoints";
import { makeBlankPlayer } from "../lib/session";

// Firebase, faked: the test plays the server's live snapshots, and the separate live-points path.
const fb = vi.hoisted(() => ({
  listener: null as ((p: unknown) => void) | null,
  liveCb: null as ((e: Record<string, LiveEntry>) => void) | null,
  livePushes: [] as { id: string; s1: number; s2: number }[],
  liveRemoves: [] as string[],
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
    pushSessionOwnership: () => {},
    subscribeToConnection: () => () => {},
    subscribeToRemoteSession: (_id: string, cb: (p: unknown) => void) => {
      fb.listener = cb;
      return () => {};
    },
    pushSessionMerged: vi.fn(async (_id: string, _base: unknown, baseRev: number, mine: object) => ({ ok: true, committed: { ...mine, rev: baseRev + 1 }, dropped: [] })),
  };
});
vi.mock("../lib/livePoints", async (orig) => {
  const real = await orig<typeof import("../lib/livePoints")>();
  return {
    ...real,
    subscribeToLivePoints: (_id: string, cb: (e: Record<string, LiveEntry>) => void) => {
      fb.liveCb = cb;
      cb({});
      return () => {};
    },
    pushLivePoints: vi.fn(async (_id: string, matchId: string, p: { s1: number; s2: number }) => {
      fb.livePushes.push({ id: matchId, ...p });
      return true;
    }),
    removeLivePoints: vi.fn(async (_id: string, matchId: string) => void fb.liveRemoves.push(matchId)),
  };
});

const { useSessionStore } = await import("./useSessionStore");
const { copy } = await import("../lib/copy");

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}

const T0 = 1_798_000_000_000;
const MID = "m" + T0;
const running = (s1 = 0, s2 = 0): Match => ({ id: MID, round: 0, num: 1, courtId: "1", status: "in_progress", t1: ["a", "b"], t2: ["c", "d"], s1, s2, elapsedAtTick0: 0 });
const night = (matches: Match[]) => ({
  players: ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => makeBlankPlayer(id, id.toUpperCase(), "B", "ready")),
  matches,
  courts: [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }],
  completedCount: 0, totalEstimate: 0, sessionName: "Night", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score" as const,
  requestedPairs: [], history: [], photoReminderShown: false, queue: [], planAhead: true,
});
const SID = "s-live";
const entry = (s1: number, s2: number, by = "other-phone"): LiveEntry => ({ s1, s2, by, at: T0 });
const courtMatch = (r: { current: ReturnType<typeof useSessionStore> }) => r.current.session.courtsVM.find((c) => c.id === "1")!.match!;

describe("live points on the phone that runs the night", () => {
  beforeEach(() => {
    fb.listener = null;
    fb.liveCb = null;
    fb.livePushes = [];
    fb.liveRemoves = [];
    vi.stubGlobal("localStorage", memoryStorage());
    window.history.replaceState(null, "", "/");
    window.scrollTo = vi.fn();
    localStorage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: SID, sessionPin: "123456" }));
    localStorage.setItem("smashmatch.v1", JSON.stringify(night([running()])));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends the points as they are scored, and removes them when the match is saved", async () => {
    const { result } = renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.liveCb).not.toBeNull());
    act(() => courtMatch(result).onEnterScore());
    act(() => result.current.scorekeeper.addT1());
    await waitFor(() => expect(fb.livePushes).toEqual([{ id: MID, s1: 1, s2: 0 }]));
    act(() => result.current.scorekeeper.addT2());
    expect(courtMatch(result)).toMatchObject({ s1: 1, s2: 1 });
    act(() => result.current.scorekeeper.close());
    act(() => courtMatch(result).onQuickFinish());
    await waitFor(() => expect(fb.liveRemoves).toContain(MID));
  });

  it("an older copy of the night from the server never takes points back from this phone", async () => {
    localStorage.setItem("smashmatch.v1", JSON.stringify(night([running(7, 5)])));
    const { result } = renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.listener).not.toBeNull());
    act(() => fb.listener!({ ...night([running(2, 1)]), rev: 3 } as FirebasePayload));
    expect(courtMatch(result)).toMatchObject({ s1: 7, s2: 5 });
  });

  it("shows the points another scorer sent", async () => {
    const { result } = renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.liveCb).not.toBeNull());
    act(() => fb.liveCb!({ [MID]: entry(11, 8) }));
    await waitFor(() => expect(courtMatch(result)).toMatchObject({ s1: 11, s2: 8 }));
  });
});

describe("live points on a phone that only follows the night", () => {
  beforeEach(() => {
    fb.listener = null;
    fb.liveCb = null;
    fb.livePushes = [];
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
    window.history.replaceState(null, "", "/?view=sLINK");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  const watch = async () => {
    const hook = renderHook(() => useSessionStore());
    act(() => hook.result.current.remote.chooseRole("player"));
    await waitFor(() => expect(fb.listener).not.toBeNull());
    act(() => fb.listener!({ ...night([running()]), rev: 1 } as FirebasePayload));
    return hook;
  };

  it("shows In play, not 0–0, until points come through", async () => {
    const { result } = await watch();
    await waitFor(() => expect(result.current.session.courtsVM.find((c) => c.id === "1")?.match).toBeDefined());
    expect(courtMatch(result).pointsKnown).toBe(false);
    expect(result.current.matches.matchLogVM.find((m) => m.id === MID)?.score).toBe(copy.matches.inPlay);
    act(() => fb.liveCb?.({ [MID]: entry(0, 0) }));
    await waitFor(() => expect(courtMatch(result).pointsKnown).toBe(true));
  });

  it("never sends points", async () => {
    const { result } = await watch();
    act(() => fb.liveCb?.({ [MID]: entry(4, 2) }));
    await waitFor(() => expect(courtMatch(result)).toMatchObject({ s1: 4, s2: 2 }));
    expect(fb.livePushes).toEqual([]);
  });
});
