import { describe, expect, it, vi } from "vitest";
import type { Match, Player } from "../types";
import type { PersistedState } from "./persistence";
import { makeBlankPlayer } from "./session";
import { enqueueOutbox, endNightState, finalCopy, flushOutbox, OUTBOX_KEY, readOutbox, resetMemoryOutbox } from "./sessionSwitch";

const T0 = 1_798_000_000_000;
const done = (n: number): Match => ({ id: "m" + (T0 + n), round: 0, num: n, courtId: "1", status: "completed", t1: ["a", "b"], t2: ["c", "d"], s1: 21, s2: 10, elapsedAtTick0: 0 });
const live = (n: number): Match => ({
  ...done(n), status: "in_progress", s1: 3, s2: 2,
  counterSnapshot: { a: { skipped: 4, consecutiveGames: 0, skipNextRound: false, maxConsecutive: 1 }, b: { skipped: 2, consecutiveGames: 1, skipNextRound: false, maxConsecutive: 1 }, c: { skipped: 0, consecutiveGames: 0, skipNextRound: false, maxConsecutive: 0 }, d: { skipped: 1, consecutiveGames: 0, skipNextRound: false, maxConsecutive: 0 } },
});
const state = (matches: Match[]): PersistedState => ({
  players: ["a", "b", "c", "d"].map((id) => ({ ...makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), skipped: 0, consecutiveGames: 1 }) as Player),
  matches, courts: [{ id: "1", name: "Court 1" }], completedCount: matches.filter((m) => m.status === "completed").length, totalEstimate: 0,
  sessionName: "Night", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score", requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true,
});

function memoryStorage() {
  const items = new Map<string, string>();
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}

describe("the last copy of a night", () => {
  it("drops a match still on court and puts the players back as they were before it, as ending a session does", () => {
    const { players, matches } = endNightState(state([done(1), live(2)]).players, [done(1), live(2)]);
    expect(matches.map((m) => m.id)).toEqual(["m" + (T0 + 1)]);
    expect(players.find((p) => p.id === "a")?.skipped).toBe(4);
  });

  it("is marked ended, so people watching the old link see the result, not a night still going", () => {
    const final = finalCopy(state([done(1), live(2)]));
    expect(final.sessionEnded).toBe(true);
    expect(final.matches).toHaveLength(1);
    expect(final.completedCount).toBe(1);
  });
});

describe("the outbox of final copies waiting to reach Firebase", () => {
  const item = (id: string, name = "Night") => ({ sessionId: id, base: null, baseRev: 3, final: { ...state([done(1)]), sessionName: name }, queuedAt: T0 });

  it("keeps a final copy on the phone until it has been sent", () => {
    resetMemoryOutbox();
    const storage = memoryStorage();
    expect(enqueueOutbox(item("s1"), storage)).toBe(true);
    expect(readOutbox(storage).map((i) => i.sessionId)).toEqual(["s1"]);
    expect(JSON.parse(storage.items.get(OUTBOX_KEY)!).items).toHaveLength(1);
  });

  it("a newer final copy for the same night replaces the older one", () => {
    resetMemoryOutbox();
    const storage = memoryStorage();
    enqueueOutbox(item("s1", "first"), storage);
    enqueueOutbox(item("s1", "second"), storage);
    expect(readOutbox(storage)).toHaveLength(1);
    expect(readOutbox(storage)[0].final.sessionName).toBe("second");
  });

  it("sends what is waiting and takes it off the list only once it was accepted", async () => {
    resetMemoryOutbox();
    const storage = memoryStorage();
    enqueueOutbox(item("s1"), storage);
    enqueueOutbox(item("s2"), storage);
    const push = vi.fn(async (i: { sessionId: string }) => ({ ok: i.sessionId === "s1" }));
    const out = await flushOutbox(push, storage);
    expect(push).toHaveBeenCalledTimes(2);
    expect(out).toEqual({ sent: 1, kept: 1 });
    expect(readOutbox(storage).map((i) => i.sessionId)).toEqual(["s2"]);
  });

  it("keeps everything when offline, and sends it later", async () => {
    resetMemoryOutbox();
    const storage = memoryStorage();
    enqueueOutbox(item("s1"), storage);
    await flushOutbox(async () => ({ ok: false }), storage);
    expect(readOutbox(storage)).toHaveLength(1);
    expect(readOutbox(storage)[0].attempts).toBe(1);
    await flushOutbox(async () => ({ ok: true }), storage);
    expect(readOutbox(storage)).toHaveLength(0);
  });

  it("does not send twice at once", async () => {
    resetMemoryOutbox();
    const storage = memoryStorage();
    enqueueOutbox(item("s1"), storage);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const push = vi.fn(async () => {
      await gate;
      return { ok: true };
    });
    const first = flushOutbox(push, storage);
    const second = flushOutbox(push, storage);
    release();
    await Promise.all([first, second]);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("never crashes on a damaged outbox, and keeps it", () => {
    resetMemoryOutbox();
    const storage = memoryStorage();
    storage.items.set(OUTBOX_KEY, "{oops");
    expect(readOutbox(storage)).toEqual([]);
    expect(storage.items.get(OUTBOX_KEY)).toBe("{oops");
  });

  it("holds a final copy in memory when the phone can't save it, so it is still sent", async () => {
    resetMemoryOutbox();
    const storage = { ...memoryStorage(), setItem: () => { throw Object.assign(new Error("full"), { name: "QuotaExceededError" }); } };
    expect(enqueueOutbox(item("s1"), storage)).toBe(false);
    const push = vi.fn(async () => ({ ok: true }));
    await flushOutbox(push, storage);
    expect(push).toHaveBeenCalledTimes(1);
  });
});
