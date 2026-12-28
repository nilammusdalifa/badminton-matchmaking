// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Match } from "../types";
import type { FirebasePayload } from "../lib/firebaseSync";
import { makeBlankPlayer } from "../lib/session";

// Firebase, faked: the test plays the server's live snapshots and records saves.
const fb = vi.hoisted(() => ({
  listener: null as ((p: unknown) => void) | null,
  pushes: [] as { base: unknown; baseRev: number; mine: { matches: { id: string }[] } }[],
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
    // live sharing's connection is not under test here: the phone counts as connected
    subscribeToConnection: () => () => {},
    subscribeToRemoteSession: (_id: string, cb: (p: unknown) => void) => {
      fb.listener = cb;
      return () => {};
    },
    pushSessionMerged: vi.fn(async (_id: string, base: unknown, baseRev: number, mine: { matches: { id: string }[] }) => {
      fb.pushes.push({ base, baseRev, mine });
      return { ok: true, committed: { ...mine, rev: baseRev + 1 }, dropped: [] };
    }),
  };
});

const { useSessionStore } = await import("./useSessionStore");
const fbSync = await import("../lib/firebaseSync");
const { copy } = await import("../lib/copy");

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}

const T0 = 1_798_000_000_000;
const done = (n: number, court: string, ids: [string, string, string, string]): Match => ({
  id: "m" + (T0 + n * 1000), round: 0, num: n, courtId: court, status: "completed", t1: [ids[0], ids[1]], t2: [ids[2], ids[3]], s1: 21, s2: 10, elapsedAtTick0: 0,
});
const session = (matches: Match[]) => ({
  players: ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => makeBlankPlayer(id, id.toUpperCase(), "B", "ready")),
  matches,
  courts: [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }],
  completedCount: matches.length, totalEstimate: 0, sessionName: "Night", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score" as const,
  requestedPairs: [], history: [], photoReminderShown: false, queue: [], planAhead: true,
});
const SID = "s-test";
const last = () => fb.pushes[fb.pushes.length - 1];
const nums = (r: { current: ReturnType<typeof useSessionStore> }) => r.current.matches.matchLogVM.map((m) => m.id).sort();

describe("live sync keeps every device's results", () => {
  beforeEach(() => {
    fb.listener = null;
    fb.pushes = [];
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: SID, sessionPin: "123456" }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("after a reload, sends results scored offline instead of throwing them away", async () => {
    const synced = session([]); // what the server held when the wifi dropped (rev 5)
    const offline = session([done(1, "1", ["a", "b", "c", "d"])]); // scored afterwards, never sent
    localStorage.setItem("smashmatch.v1", JSON.stringify(offline));
    localStorage.setItem("smashmatch.sync.v1", JSON.stringify({ sessionId: SID, baseRev: 5, base: synced }));
    const { result } = renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.listener).not.toBeNull());
    act(() => fb.listener!({ ...synced, rev: 5 } as FirebasePayload)); // back online: the server's old copy arrives
    expect(nums(result)).toEqual(["m" + (T0 + 1000)]);
    await waitFor(() => expect(last()?.mine.matches.map((m: { id: string }) => m.id)).toEqual(["m" + (T0 + 1000)]));
    expect(last()?.baseRev).toBe(5);
  });

  it("sends its copy again when the server has none, even with nothing new on this phone", async () => {
    const synced = session([done(1, "1", ["a", "b", "c", "d"])]);
    localStorage.setItem("smashmatch.v1", JSON.stringify(synced));
    localStorage.setItem("smashmatch.sync.v1", JSON.stringify({ sessionId: SID, baseRev: 5, base: synced }));
    renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.listener).not.toBeNull());
    act(() => fb.listener!(null)); // the shared copy is gone (deleted, or a fresh database)
    await waitFor(() => expect(last()?.mine.matches).toHaveLength(1));
    expect(last()?.base).toBeNull();
  });

  it("merges a newer copy from another device with this device's unsent result", async () => {
    const synced = session([]);
    const mine = session([done(1, "1", ["a", "b", "c", "d"])]);
    const theirs = session([done(2, "2", ["e", "f", "g", "h"])]); // the umpire saved Court 2 meanwhile (rev 6)
    localStorage.setItem("smashmatch.v1", JSON.stringify(mine));
    localStorage.setItem("smashmatch.sync.v1", JSON.stringify({ sessionId: SID, baseRev: 5, base: synced }));
    const { result } = renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.listener).not.toBeNull());
    act(() => fb.listener!({ ...theirs, rev: 6 } as FirebasePayload));
    expect(nums(result)).toEqual(["m" + (T0 + 1000), "m" + (T0 + 2000)]);
    await waitFor(() => expect(last()?.mine.matches).toHaveLength(2));
  });
});

describe("a remembered umpire whose PIN changed", () => {
  const VIEW = "s-remote";
  beforeEach(() => {
    fb.listener = null;
    fb.pushes = [];
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem("smashmatch.umpire.v1." + VIEW, "1");
    window.history.replaceState(null, "", "/?view=" + VIEW);
  });
  afterEach(() => {
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
  });

  it("is sent back to the PIN step on the first refused save, told why", async () => {
    const { result } = renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.listener).not.toBeNull());
    act(() => fb.listener!({ ...session([]), rev: 3 } as FirebasePayload));
    expect(result.current.remote.role).toBe("umpire");
    vi.mocked(fbSync.pushSessionMerged).mockResolvedValueOnce({ ok: false, code: "PERMISSION_DENIED" });
    act(() => result.current.session.courtsVM[0].suggestion!.onStart());
    await waitFor(() => expect(result.current.remote.role).toBeNull());
    expect(result.current.remote.roleStep).toBe("pin");
    expect(result.current.remote.pinError).toBe(copy.gate.pinChanged);
    expect(localStorage.getItem("smashmatch.umpire.v1." + VIEW)).toBeNull();
  });

  it("keeps the umpire in when a save fails only because the wifi dropped", async () => {
    const { result } = renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.listener).not.toBeNull());
    act(() => fb.listener!({ ...session([]), rev: 3 } as FirebasePayload));
    vi.mocked(fbSync.pushSessionMerged).mockResolvedValueOnce({ ok: false, code: "UNAVAILABLE" });
    act(() => result.current.session.courtsVM[0].suggestion!.onStart());
    await waitFor(() => expect(fb.pushes.length + vi.mocked(fbSync.pushSessionMerged).mock.calls.length).toBeGreaterThan(0));
    expect(result.current.remote.role).toBe("umpire");
  });
});
