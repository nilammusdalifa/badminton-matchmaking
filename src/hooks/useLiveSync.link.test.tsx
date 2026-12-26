// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FirebasePayload } from "../lib/firebaseSync";
import type { PersistedState } from "../lib/persistence";
import { makeBlankPlayer } from "../lib/session";

// When the host moves to a new link, the sync of the old link must be over for good: nothing it has in flight, no
// snapshot it is still to receive, and no copy made for it may touch the new link, or the other way round.
const fb = vi.hoisted(() => ({
  listeners: {} as Record<string, ((p: unknown) => void) | undefined>,
  pushes: [] as { id: string; baseRev: number; mine: PersistedState }[],
  held: [] as { id: string; resolve: (v: unknown) => void; mine: PersistedState }[],
  hold: new Set<string>(),
}));
vi.mock("../lib/firebase", () => ({ firebaseConfigured: true, auth: { currentUser: { uid: "host" } }, database: {}, ensureAnonymousAuth: () => Promise.resolve("host") }));
vi.mock("../lib/firebaseSync", async (orig) => {
  const real = await orig<typeof import("../lib/firebaseSync")>();
  return {
    ...real,
    pushSessionOwnership: () => {},
    subscribeToRemoteSession: (id: string, cb: (p: unknown) => void) => {
      fb.listeners[id] = cb;
      return () => {};
    },
    pushSessionMerged: vi.fn((id: string, _base: unknown, baseRev: number, mine: PersistedState) => {
      fb.pushes.push({ id, baseRev, mine });
      if (fb.hold.has(id)) return new Promise((resolve) => fb.held.push({ id, resolve, mine }));
      return Promise.resolve({ ok: true, committed: { ...mine, rev: baseRev + 1 }, dropped: [] });
    }),
  };
});

const { useLiveSync } = await import("./useLiveSync");

const doc = (name: string, ids: string[]): PersistedState => ({
  players: ids.map((id) => makeBlankPlayer(id, id.toUpperCase(), "B", "ready")),
  matches: [], courts: [{ id: "1", name: "Court 1" }], completedCount: 0, totalEstimate: 0, sessionName: name, sessionSchedule: "", sessionEnded: false,
  sessionResultMode: "score", requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true,
});
const night = doc("Old night", ["a", "b", "c", "d"]);
const fresh = doc("New night", ["p", "q", "r", "s"]);

function setup(sessionId: string, adoptOnly = false) {
  const showServerCopy = vi.fn();
  const showSavedCopy = vi.fn();
  const hook = renderHook(
    ({ id, adopt }) => useLiveSync({ sessionId: id, sessionPin: "123456", adoptOnly: adopt, viewSessionId: null, remoteRole: null, showServerCopy, showSavedCopy, showToast: () => {}, onUmpireDropped: () => {} }),
    { initialProps: { id: sessionId, adopt: adoptOnly } },
  );
  return { ...hook, showServerCopy, showSavedCopy };
}

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}

describe("moving to a new link", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    fb.listeners = {};
    fb.pushes = [];
    fb.held = [];
    fb.hold = new Set();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("a copy made for the old link is not sent once the hook is on the new one", async () => {
    const { result, rerender } = setup("A");
    await waitFor(() => expect(fb.listeners.A).toBeDefined());
    act(() => fb.listeners.A!({ ...night, rev: 1 } as FirebasePayload));
    rerender({ id: "B", adopt: false });
    await waitFor(() => expect(fb.listeners.B).toBeDefined());
    act(() => fb.listeners.B!(null));
    fb.pushes = [];
    act(() => result.current.sendLatest({ ...night, sessionName: "Edited old night" }, "A"));
    await new Promise((r) => setTimeout(r, 20));
    expect(fb.pushes).toEqual([]);
    act(() => result.current.sendLatest(fresh, "B"));
    await waitFor(() => expect(fb.pushes.map((p) => p.id)).toEqual(["B"]));
    expect(fb.pushes[0].mine.sessionName).toBe("New night");
  });

  it("the answer to a save still on its way to the old link doesn't become the new link's last known copy", async () => {
    const { result, rerender, showSavedCopy } = setup("A");
    await waitFor(() => expect(fb.listeners.A).toBeDefined());
    act(() => fb.listeners.A!({ ...night, rev: 1 } as FirebasePayload));
    fb.hold.add("A");
    act(() => result.current.sendLatest({ ...night, sessionName: "Edited" }, "A")); // a save to A, not answered yet
    await waitFor(() => expect(fb.held).toHaveLength(1));
    rerender({ id: "B", adopt: false });
    await waitFor(() => expect(fb.listeners.B).toBeDefined());
    act(() => fb.listeners.B!({ ...fresh, rev: 2 } as FirebasePayload));
    expect(result.current.takeSyncBase()).toMatchObject({ sessionId: "B", baseRev: 2 });
    // A's save is accepted late, with another phone's changes merged in
    await act(async () => fb.held[0].resolve({ ok: true, committed: { ...night, sessionName: "Merged old", rev: 9 }, dropped: [] }));
    expect(result.current.takeSyncBase()).toMatchObject({ sessionId: "B", baseRev: 2 });
    expect(result.current.takeSyncBase().base?.sessionName).toBe("New night");
    expect(showSavedCopy).not.toHaveBeenCalled();
  });

  it("starts the new link from nothing: not hydrated until the new link has answered, no base, no rev", async () => {
    const { result, rerender } = setup("A");
    await waitFor(() => expect(fb.listeners.A).toBeDefined());
    act(() => fb.listeners.A!({ ...night, rev: 7 } as FirebasePayload));
    expect(result.current.takeSyncBase()).toMatchObject({ sessionId: "A", baseRev: 7 });
    rerender({ id: "B", adopt: false });
    expect(result.current.takeSyncBase()).toEqual({ sessionId: "B", base: null, baseRev: 0 });
    act(() => result.current.sendLatest(fresh, "B"));
    await new Promise((r) => setTimeout(r, 20));
    expect(fb.pushes.filter((p) => p.id === "B")).toEqual([]); // nothing goes to a link before it has been read
    act(() => fb.listeners.B!(null));
    await waitFor(() => expect(fb.pushes.filter((p) => p.id === "B")).toHaveLength(1));
    expect(fb.pushes.find((p) => p.id === "B")?.baseRev).toBe(0);
  });

  it("a snapshot of the old link arriving late is not shown", async () => {
    const { rerender, showServerCopy } = setup("A");
    await waitFor(() => expect(fb.listeners.A).toBeDefined());
    const oldListener = fb.listeners.A!;
    act(() => oldListener({ ...night, rev: 1 } as FirebasePayload));
    showServerCopy.mockClear();
    rerender({ id: "B", adopt: false });
    await waitFor(() => expect(fb.listeners.B).toBeDefined());
    act(() => oldListener({ ...night, sessionName: "Another phone's edit", rev: 5 } as FirebasePayload));
    expect(showServerCopy).not.toHaveBeenCalled();
  });
});

describe("a phone that joins a night someone else started (the group's other phone, or a cohost's first start)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    fb.listeners = {};
    fb.pushes = [];
    fb.held = [];
    fb.hold = new Set();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends nothing while it has nothing of its own, even when the link has no data yet and a copy comes in", async () => {
    const { result } = setup("B", true);
    await waitFor(() => expect(fb.listeners.B).toBeDefined());
    act(() => fb.listeners.B!(null)); // the link is empty so far: not an invitation to put an empty night on it
    act(() => result.current.sendLatest(fresh, "B"));
    await new Promise((r) => setTimeout(r, 30));
    expect(fb.pushes).toEqual([]);
  });

  it("takes the link's data when it arrives, as it is, and sends nothing back", async () => {
    const { result, showServerCopy } = setup("B", true);
    await waitFor(() => expect(fb.listeners.B).toBeDefined());
    act(() => fb.listeners.B!(null));
    act(() => fb.listeners.B!({ ...night, rev: 3 } as FirebasePayload));
    expect(showServerCopy).toHaveBeenCalledWith(expect.objectContaining({ sessionName: "Old night" }));
    act(() => result.current.sendLatest(night, "B"));
    await new Promise((r) => setTimeout(r, 30));
    expect(fb.pushes).toEqual([]);
  });

  it("with data already on the link, an empty phone doesn't overwrite it either", async () => {
    const { result } = setup("B", true);
    await waitFor(() => expect(fb.listeners.B).toBeDefined());
    act(() => fb.listeners.B!({ ...night, rev: 1 } as FirebasePayload));
    act(() => result.current.sendLatest({ ...night, players: [], courts: [] }, "B"));
    await new Promise((r) => setTimeout(r, 30));
    expect(fb.pushes).toEqual([]);
  });

  it("once it has a night, it sends like any phone", async () => {
    const { result, rerender } = setup("B", true);
    await waitFor(() => expect(fb.listeners.B).toBeDefined());
    act(() => fb.listeners.B!({ ...night, rev: 1 } as FirebasePayload));
    rerender({ id: "B", adopt: false });
    act(() => result.current.sendLatest({ ...night, sessionName: "Edited here" }, "B"));
    await waitFor(() => expect(fb.pushes.map((p) => p.id)).toEqual(["B"]));
  });
});
