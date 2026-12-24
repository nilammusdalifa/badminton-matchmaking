import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  stored: null as unknown,
  offset: 0,
  writes: [] as { path: string; value: unknown }[],
  reject: [] as boolean[],
  /** What `.info/connected` reports: false is a device with no connection. */
  connected: true,
  /** A read or write that never settles, as Firebase does while offline. */
  hangGet: false,
  hangSet: false,
  /** The database refuses to clear the try record (rules from before that was allowed). */
  rejectRemove: false,
  /** What is at sessions/s1/data on the server, for the merged push. */
  server: null as unknown,
  /** The session's try counter (sessions/s1/tries); `triesReads` are what
   * successive reads return first, as when another device tries meanwhile. */
  tries: null as unknown,
  triesReads: [] as unknown[],
  /** Rules from before the session count: reading it is refused. */
  triesDenied: false,
}));

const never = () => new Promise<never>(() => {});

vi.mock("firebase/database", () => ({
  ref: (_db: unknown, path: string) => ({ path }),
  get: async (r: { path: string }) => {
    if (fake.hangGet) return never();
    if (fake.triesDenied && r.path.endsWith("/tries")) throw new Error("PERMISSION_DENIED");
    const value = r.path.endsWith("/tries") ? (fake.triesReads.length ? fake.triesReads.shift() : fake.tries) : fake.stored;
    return { val: () => value, exists: () => value !== null };
  },
  update: async (r: { path: string }, value: unknown) => {
    fake.writes.push({ path: r.path, value });
    if (fake.hangSet) return never();
    if (fake.reject.shift()) throw new Error("PERMISSION_DENIED");
  },
  set: async (r: { path: string }, value: unknown) => {
    fake.writes.push({ path: r.path, value });
    if (fake.hangSet) return never();
    if (fake.reject.shift()) throw new Error("PERMISSION_DENIED");
  },
  runTransaction: async (r: { path: string }, update: (current: unknown) => unknown) => {
    if (fake.reject.shift()) throw Object.assign(new Error("permission_denied"), { code: "PERMISSION_DENIED" });
    const next = update(fake.server);
    if (next === undefined) return { committed: false, snapshot: { val: () => fake.server } };
    fake.writes.push({ path: r.path, value: next });
    fake.server = next;
    return { committed: true, snapshot: { val: () => next } };
  },
  remove: async (r: { path: string }) => {
    fake.writes.push({ path: r.path, value: "(removed)" });
    if (fake.rejectRemove) throw new Error("PERMISSION_DENIED");
  },
  onValue: (r: { path: string }, cb: (snap: { val: () => unknown }) => void) => {
    cb({ val: () => (r.path === ".info/connected" ? fake.connected : fake.offset) });
    return () => {};
  },
  off: () => {},
  serverTimestamp: () => ({ ".sv": "timestamp" }),
}));
vi.mock("./firebase", () => ({ auth: { currentUser: { uid: "u1" } }, database: {}, firebaseConfigured: true }));

const { claimUmpireAccess, CLAIM_CONNECT_WAIT_MS, CLAIM_STEP_TIMEOUT_MS, pushErrorCode, pushSessionMerged, pushSessionToFirebase } = await import("./firebaseSync");

const NOW = 50_000_000;
const ATTEMPT = "sessions/s1/attempts/u1";
const SESSION = "sessions/s1";
const TS = { ".sv": "timestamp" };
/** A try as the app writes it: this device's count and the session's, in one write. */
const tryWrite = (count: number, guess: string, tries = 1) => ({ path: SESSION, value: { "attempts/u1": { count, at: TS, guess }, tries: { count: tries, at: TS } } });
const counts = (w: { value: unknown }) => {
  const v = w.value as Record<string, { count: number }> | string;
  return typeof v === "string" ? v : [v["attempts/u1"].count, v.tries.count];
};
const CLAIM = "sessions/s1/editorClaims/u1";

describe("claimUmpireAccess", () => {
  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    fake.stored = null;
    fake.offset = 0;
    fake.writes = [];
    fake.reject = [];
    fake.connected = true;
    fake.hangGet = false;
    fake.hangSet = false;
    fake.rejectRemove = false;
    fake.tries = null;
    fake.triesReads = [];
    fake.triesDenied = false;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("says unavailable straight away, without counting a try, when there is no connection", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fake.connected = false;
    const result = claimUmpireAccess("s1", "123456");
    await vi.advanceTimersByTimeAsync(CLAIM_CONNECT_WAIT_MS);
    expect(await result).toBe("unavailable");
    expect(fake.writes).toEqual([]);
  });
  it("gives up with unavailable when a read never answers", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fake.hangGet = true;
    const result = claimUmpireAccess("s1", "123456");
    await vi.advanceTimersByTimeAsync(CLAIM_STEP_TIMEOUT_MS + 2500);
    expect(await result).toBe("unavailable");
  });
  it("gives up with unavailable when a write never answers", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fake.hangSet = true;
    const result = claimUmpireAccess("s1", "123456");
    await vi.advanceTimersByTimeAsync(CLAIM_STEP_TIMEOUT_MS + 2500);
    expect(await result).toBe("unavailable");
  });

  it("clears this device's tries once the PIN is right, so a later PIN change starts from 5 fresh tries", async () => {
    fake.stored = { count: 4, at: NOW - 60_000, guess: "111111" };
    expect(await claimUmpireAccess("s1", "123456")).toBe("ok");
    expect(fake.writes).toEqual([tryWrite(5, "123456"), { path: CLAIM, value: "123456" }, { path: ATTEMPT, value: "(removed)" }]);
  });
  it("still lets the umpire in when the tries can't be cleared", async () => {
    fake.rejectRemove = true;
    expect(await claimUmpireAccess("s1", "123456")).toBe("ok");
  });
  it("keeps the tries after a wrong PIN", async () => {
    fake.reject = [false, true];
    expect(await claimUmpireAccess("s1", "000000")).toBe("wrong-pin");
    expect(fake.writes.map((w) => w.path)).toEqual([SESSION, CLAIM]);
  });
  it("counts the try (this device's and the session's, in one write), then claims, in that order", async () => {
    expect(await claimUmpireAccess("s1", "123456")).toBe("ok");
    expect(fake.writes.slice(0, 2)).toEqual([tryWrite(1, "123456"), { path: CLAIM, value: "123456" }]);
  });
  it("counts on from an earlier try in the window", async () => {
    fake.stored = { count: 2, at: NOW - 60_000, guess: "111111" };
    await claimUmpireAccess("s1", "123456");
    expect(counts(fake.writes[0])).toEqual([3, 1]);
  });
  it("says wrong PIN when the claim is rejected", async () => {
    fake.reject = [false, true];
    expect(await claimUmpireAccess("s1", "000000")).toBe("wrong-pin");
  });
  it("says locked without writing anything once the tries are used up", async () => {
    fake.stored = { count: 5, at: NOW - 60_000, guess: "111111" };
    expect(await claimUmpireAccess("s1", "123456")).toBe("locked");
    expect(fake.writes).toEqual([]);
  });
  it("uses the server's clock for the lock", async () => {
    // Local clock says the lock is over; the server is 2 minutes behind, so it isn't.
    fake.stored = { count: 5, at: NOW - 660_000, guess: "111111" };
    fake.offset = -120_000;
    expect(await claimUmpireAccess("s1", "123456")).toBe("locked");
    expect(fake.writes).toEqual([]);
  });
  it("retries once with the other count when the clocks disagree", async () => {
    fake.stored = { count: 2, at: NOW - 599_000, guess: "111111" };
    fake.offset = 0;
    fake.reject = [true];
    expect(await claimUmpireAccess("s1", "123456")).toBe("ok");
    expect(fake.writes.map(counts)).toEqual([[3, 1], [1, 1], "123456", "(removed)"]);
  });
  it("is unavailable when the retry is rejected too", async () => {
    fake.stored = { count: 2, at: NOW - 60_000, guess: "111111" };
    fake.reject = [true, true];
    expect(await claimUmpireAccess("s1", "123456")).toBe("unavailable");
    expect(fake.writes.map((w) => w.path)).toEqual([SESSION, SESSION]);
  });
  it("is unavailable when the first try is rejected and there is no other count", async () => {
    fake.reject = [true];
    expect(await claimUmpireAccess("s1", "123456")).toBe("unavailable");
    expect(fake.writes).toHaveLength(1);
  });
  it("says locked without a second write when the retry would go over the limit", async () => {
    // Local clock: the lock is over (count 1). Server rejects that: it is not.
    fake.stored = { count: 5, at: NOW - 600_000, guess: "111111" };
    fake.reject = [true];
    expect(await claimUmpireAccess("s1", "123456")).toBe("locked");
    expect(fake.writes).toHaveLength(1);
    expect(counts(fake.writes[0])).toEqual([1, 1]);
  });

  // The session's own counter: 20 tries in 10 minutes across every device, so
  // signing in again and again for fresh per-device tries gets nowhere.
  it("counts on from other devices' tries on the session", async () => {
    fake.tries = { count: 7, at: NOW - 60_000 };
    await claimUmpireAccess("s1", "123456");
    expect(counts(fake.writes[0])).toEqual([1, 8]);
  });
  it("starts the session count again a lock period after its last try", async () => {
    fake.tries = { count: 20, at: NOW - 600_000 };
    expect(await claimUmpireAccess("s1", "123456")).toBe("ok");
    expect(counts(fake.writes[0])).toEqual([1, 1]);
  });
  it("says locked without writing once the session has had 20 tries in the window, even on a fresh device", async () => {
    fake.tries = { count: 20, at: NOW - 60_000 };
    expect(await claimUmpireAccess("s1", "123456")).toBe("locked");
    expect(fake.writes).toEqual([]);
  });
  it("tries the other session count when the clocks disagree about its window", async () => {
    fake.tries = { count: 4, at: NOW - 600_500 }; // just past the window here, not yet on the server
    fake.reject = [true];
    expect(await claimUmpireAccess("s1", "123456")).toBe("ok");
    expect(fake.writes.slice(0, 2).map(counts)).toEqual([[1, 1], [1, 5]]);
  });
  it("counts the try the old way while the live database still has the old rules", async () => {
    fake.triesDenied = true;
    expect(await claimUmpireAccess("s1", "123456")).toBe("ok");
    expect(fake.writes[0]).toEqual({ path: ATTEMPT, value: { count: 1, at: TS, guess: "123456" } });
  });
  it("reads the session count again when another device tried at the same moment", async () => {
    fake.triesReads = [{ count: 3, at: NOW - 1000 }, { count: 4, at: NOW - 500 }];
    fake.reject = [true];
    expect(await claimUmpireAccess("s1", "123456")).toBe("ok");
    expect(fake.writes.slice(0, 2).map(counts)).toEqual([[1, 4], [1, 5]]);
  });
});

describe("pushSessionToFirebase result", () => {
  beforeEach(() => {
    fake.writes = [];
    fake.reject = [];
  });
  const data = { sessionName: "x" } as unknown as Parameters<typeof pushSessionToFirebase>[1];

  it("reports a write that landed", async () => {
    const results: unknown[] = [];
    pushSessionToFirebase("s1", data, 3, (r) => results.push(r));
    await vi.waitFor(() => expect(results).toEqual([{ ok: true }]));
    expect(fake.writes[0]).toEqual({ path: "sessions/s1/data", value: { sessionName: "x", rev: 3 } });
  });
  it("reports a refused write with its code", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.reject = [true];
    const results: unknown[] = [];
    pushSessionToFirebase("s1", data, 3, (r) => results.push(r));
    await vi.waitFor(() => expect(results).toEqual([{ ok: false, code: "PERMISSION_DENIED" }]));
  });
  it("still works fire-and-forget with no callback", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.reject = [true];
    expect(() => pushSessionToFirebase("s1", data, 3)).not.toThrow();
    await vi.waitFor(() => expect(fake.writes).toHaveLength(1));
  });
  it("reads the error code from Firebase errors", () => {
    expect(pushErrorCode(Object.assign(new Error("PERMISSION_DENIED: Permission denied"), { code: "PERMISSION_DENIED" }))).toBe("PERMISSION_DENIED");
    expect(pushErrorCode(new Error("PERMISSION_DENIED: Permission denied"))).toBe("PERMISSION_DENIED");
    expect(pushErrorCode(Object.assign(new Error("x"), { code: "permission_denied" }))).toBe("PERMISSION_DENIED");
    expect(pushErrorCode(new Error("offline"))).toBe("UNKNOWN");
    expect(pushErrorCode("nope")).toBe("UNKNOWN");
  });
});

describe("pushSessionMerged", () => {
  const session = (over: Record<string, unknown> = {}) =>
    ({ players: [], matches: [], courts: [{ id: "1", name: "Court 1" }], completedCount: 0, totalEstimate: 0, sessionName: "Night", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score", requestedPairs: [], history: [], photoReminderShown: false, queue: [], planAhead: true, ...over }) as unknown as Parameters<typeof pushSessionMerged>[3];
  beforeEach(() => {
    fake.writes = [];
    fake.reject = [];
  });

  it("writes this device's copy with the next rev when the server hasn't moved", async () => {
    fake.server = { ...session(), rev: 4 };
    const result = await pushSessionMerged("s1", session(), 4, session({ sessionName: "Mine" }));
    expect(result).toMatchObject({ ok: true, committed: { sessionName: "Mine", rev: 5 } });
  });

  it("merges onto the server's newer copy instead of overwriting it", async () => {
    fake.server = { ...session({ courts: [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }] }), rev: 6 }; // the other device added a court
    const result = await pushSessionMerged("s1", session(), 4, session({ sessionName: "Mine" }));
    expect(result.ok && result.committed).toMatchObject({ sessionName: "Mine", rev: 7 });
    expect(result.ok && result.committed.courts.map((c) => c.id)).toEqual(["1", "2"]);
  });

  it("creates the session when there is nothing on the server yet", async () => {
    fake.server = null;
    const result = await pushSessionMerged("s1", null, 0, session());
    expect(result).toMatchObject({ ok: true, committed: { rev: 1 } });
  });

  it("reports a refused write with its code", async () => {
    fake.server = { ...session(), rev: 4 };
    fake.reject = [true];
    expect(await pushSessionMerged("s1", session(), 4, session({ sessionName: "Mine" }))).toEqual({ ok: false, code: "PERMISSION_DENIED" });
  });
});
