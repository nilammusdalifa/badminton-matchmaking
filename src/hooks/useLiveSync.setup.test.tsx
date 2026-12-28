// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PersistedState } from "../lib/persistence";
import { makeBlankPlayer } from "../lib/session";

// Opening the app for the first time must put nothing in the database: no empty session, no owner stamp. Both wait
// until set-up has finished and there is a night to share.
const fb = vi.hoisted(() => ({
  listener: null as ((p: unknown) => void) | null,
  pushes: [] as PersistedState[],
  ownership: [] as string[],
}));
vi.mock("../lib/firebase", () => ({ firebaseConfigured: true, auth: { currentUser: { uid: "host" } }, database: {}, ensureAnonymousAuth: () => Promise.resolve("host") }));
vi.mock("../lib/firebaseSync", async (orig) => {
  const real = await orig<typeof import("../lib/firebaseSync")>();
  return {
    ...real,
    pushSessionOwnership: (id: string) => void fb.ownership.push(id),
    subscribeToRemoteSession: (_id: string, cb: (p: unknown) => void) => {
      fb.listener = cb;
      return () => {};
    },
    pushSessionMerged: vi.fn(async (_id: string, _base: unknown, baseRev: number, mine: PersistedState) => {
      fb.pushes.push(mine);
      return { ok: true, committed: { ...mine, rev: baseRev + 1 }, dropped: [] };
    }),
  };
});

const { useLiveSync } = await import("./useLiveSync");

const doc = (ids: string[]): PersistedState => ({
  players: ids.map((id) => makeBlankPlayer(id, id.toUpperCase(), "B", "ready")),
  matches: [], courts: ids.length ? [{ id: "1", name: "Court 1" }] : [], completedCount: 0, totalEstimate: 0, sessionName: "", sessionSchedule: "", sessionEnded: false,
  sessionResultMode: "score", requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true,
});

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}

const open = (setUpDone: boolean | undefined) =>
  renderHook(
    ({ done }: { done: boolean | undefined }) =>
      useLiveSync({ sessionId: "s1", sessionPin: "123456", viewSessionId: null, remoteRole: null, setUpDone: done, showServerCopy: () => {}, showSavedCopy: () => {}, showToast: () => {}, onUmpireDropped: () => {} }),
    { initialProps: { done: setUpDone } },
  );

describe("nothing is sent until set-up is finished", () => {
  beforeEach(() => {
    fb.listener = null;
    fb.pushes = [];
    fb.ownership = [];
    vi.stubGlobal("localStorage", memoryStorage());
  });
  afterEach(() => vi.unstubAllGlobals());

  it("a first open stamps no owner and sends no empty night", async () => {
    const { result } = open(false);
    await waitFor(() => expect(result.current.authReady).toBe(true));
    await waitFor(() => expect(fb.listener).not.toBeNull());
    act(() => fb.listener!(null)); // the link is empty: the first answer
    act(() => result.current.sendLatest(doc([]), "s1"));
    await new Promise((r) => setTimeout(r, 20));
    expect(fb.ownership).toEqual([]);
    expect(fb.pushes).toEqual([]);
  });

  it("when set-up finishes, the owner is stamped and the night is sent", async () => {
    const { result, rerender } = open(false);
    await waitFor(() => expect(result.current.authReady).toBe(true));
    await waitFor(() => expect(fb.listener).not.toBeNull());
    act(() => fb.listener!(null));
    act(() => result.current.sendLatest(doc([]), "s1"));
    rerender({ done: true });
    act(() => result.current.sendLatest(doc(["a", "b", "c", "d"]), "s1"));
    await waitFor(() => expect(fb.pushes).toHaveLength(1));
    expect(fb.pushes[0].players).toHaveLength(4);
    expect(fb.ownership).toEqual(["s1"]);
  });

  it("a phone that already has a night is unchanged: it is stamped and sent as before", async () => {
    const { result } = open(undefined);
    await waitFor(() => expect(fb.listener).not.toBeNull());
    act(() => fb.listener!(null));
    act(() => result.current.sendLatest(doc(["a", "b", "c", "d"]), "s1"));
    await waitFor(() => expect(fb.pushes).toHaveLength(1));
    expect(fb.ownership).toEqual(["s1"]);
  });
});
