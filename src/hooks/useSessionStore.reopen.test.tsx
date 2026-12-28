// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FirebasePayload } from "../lib/firebaseSync";
import { copy } from "../lib/copy";
import { makeBlankPlayer } from "../lib/session";
import type { Match } from "../types";

// An ended night can be reopened from the results screen until a new session starts. The live link follows: ended
// when it ended, live again when it is reopened.
const fb = vi.hoisted(() => ({
  listener: null as ((p: unknown) => void) | null,
  pushes: [] as { mine: { sessionEnded: boolean; matches: { id: string }[] } }[],
}));
vi.mock("../lib/firebase", () => ({ firebaseConfigured: true, auth: { currentUser: { uid: "host-uid" } }, database: {}, ensureAnonymousAuth: () => Promise.resolve("host-uid") }));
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
    pushSessionMerged: vi.fn(async (_id: string, _base: unknown, baseRev: number, mine: { sessionEnded: boolean; matches: { id: string }[] }) => {
      fb.pushes.push({ mine });
      return { ok: true, committed: { ...mine, rev: baseRev + 1 }, dropped: [] };
    }),
  };
});
vi.mock("../lib/livePoints", async (orig) => ({ ...(await orig<typeof import("../lib/livePoints")>()), subscribeToLivePoints: () => () => {} }));

const { useSessionStore } = await import("./useSessionStore");
const lastPush = () => fb.pushes[fb.pushes.length - 1];

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}

const T0 = 1_798_000_000_000;
const done = (n: number): Match => ({ id: "m" + (T0 + n), round: 0, num: n, courtId: "1", status: "completed", t1: ["a", "b"], t2: ["c", "d"], s1: 21, s2: 10, elapsedAtTick0: 0 });
const night = () => ({
  players: ["a", "b", "c", "d", "e", "f"].map((id) => makeBlankPlayer(id, id.toUpperCase(), "B", "ready")),
  matches: [done(1)],
  courts: [{ id: "1", name: "Court 1" }],
  completedCount: 1, totalEstimate: 0, sessionName: "Night", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score" as const,
  requestedPairs: [], history: [], photoReminderShown: false, queue: [], planAhead: true,
});

describe("reopening an ended session", () => {
  beforeEach(() => {
    fb.listener = null;
    fb.pushes = [];
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
    localStorage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: "s-open", sessionPin: "123456" }));
    localStorage.setItem("smashmatch.v1", JSON.stringify(night()));
  });
  afterEach(() => vi.unstubAllGlobals());

  const ended = async () => {
    const hook = renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.listener).not.toBeNull());
    act(() => fb.listener!(null));
    act(() => hook.result.current.manage.onEndSession());
    act(() => hook.result.current.confirm.onConfirm());
    expect(hook.result.current.isReviewMode).toBe(true);
    return hook;
  };

  it("the results screen offers it, and tapping it brings the live session back with every match", async () => {
    const { result } = await ended();
    expect(result.current.review.onReopen).toBeTypeOf("function");
    act(() => result.current.review.onReopen!());
    expect(result.current.isReviewMode).toBe(false);
    expect(result.current.isActiveMode).toBe(true);
    expect(result.current.matches.matchLogVM).toHaveLength(1);
    expect(result.current.manage.playersCount).toBe(6);
    expect(result.current.toast.message).toBe(copy.toast.sessionReopened);
  });

  it("the live link is told: ended when it ended, live again when it is reopened", async () => {
    const { result } = await ended();
    await waitFor(() => expect(lastPush()?.mine.sessionEnded).toBe(true));
    act(() => result.current.review.onReopen!());
    await waitFor(() => expect(lastPush()?.mine.sessionEnded).toBe(false));
    expect(lastPush()?.mine.matches).toHaveLength(1);
  });

  it("ending it again after a reopen works as before", async () => {
    const { result } = await ended();
    act(() => result.current.review.onReopen!());
    act(() => result.current.manage.onEndSession());
    act(() => result.current.confirm.onConfirm());
    expect(result.current.isReviewMode).toBe(true);
  });

  it("is not offered to a phone that can't run the night", async () => {
    window.history.replaceState(null, "", "/?view=sOther");
    try {
      const hook = renderHook(() => useSessionStore());
      expect(hook.result.current.review.onReopen).toBeUndefined();
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("an older server copy that arrives after the reopen does not end the night again", async () => {
    const { result } = await ended();
    await waitFor(() => expect(fb.pushes.length).toBeGreaterThan(0));
    act(() => result.current.review.onReopen!());
    await waitFor(() => expect(lastPush()?.mine.sessionEnded).toBe(false));
    act(() => fb.listener!({ ...night(), sessionEnded: true, rev: 1 } as FirebasePayload));
    expect(result.current.isReviewMode).toBe(false);
  });
});
