// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "../test/memoryStorage";
import type { CostBook, CostChanges, CostDetails, CostPerson } from "../lib/costs";
import type { Regular } from "../lib/library";

// The costs of a phone, with Firebase faked: the test plays the account's copy and records what is sent. The merging
// itself is tested in costs.merge.test.ts, and the rules on the emulator.
const fb = vi.hoisted(() => ({
  onData: null as null | ((b: CostBook) => void),
  onError: null as null | ((code: string) => void),
  subscribed: [] as string[],
  writes: [] as CostChanges[],
  failWrites: false,
  failNext: 0,
}));
vi.mock("../lib/firebase", () => ({ firebaseConfigured: true, auth: null, database: {} }));
vi.mock("../lib/costsFirebase", () => ({
  subscribeCosts: vi.fn((_db: unknown, gid: string, onData: (b: CostBook) => void, onError: (code: string) => void) => {
    fb.subscribed.push(gid);
    fb.onData = onData;
    fb.onError = onError;
    return () => {};
  }),
  writeCostChanges: vi.fn(async (_db: unknown, _gid: string, changes: CostChanges) => {
    if (fb.failWrites) throw new Error("permission-denied");
    if (fb.failNext > 0) {
      fb.failNext -= 1;
      throw new Error("permission-denied");
    }
    fb.writes.push(changes);
  }),
}));

const { useCosts } = await import("./useCosts");
const { HOST_COSTS_KEY, OWN_COSTS_KEY, readCosts } = await import("../lib/costsStorage");

const COHOST_KEY = "smashmatch.cohost.v1";
const det = (nightId: string, o: Partial<CostDetails> = {}): CostDetails => ({
  nightId, mode: "split", court: 0, shuttle: 0, other: 0, price: 0, paymentNote: "", clearedAt: 0, updatedAt: 1, ...o,
});
const person = (id: string, o: Partial<CostPerson> = {}): CostPerson => ({ id, name: `Name ${id}`, included: true, custom: null, paid: null, updatedAt: 1, ...o });
const night = (id: string, who: Record<string, Partial<CostPerson>>): CostBook => ({
  [id]: { details: det(id), people: Object.fromEntries(Object.entries(who).map(([pid, o]) => [pid, person(pid, o)])) },
});
const tick = (book: CostBook, id: string, paid: number, at: number): CostBook => {
  const nightId = Object.keys(book)[0];
  const n = book[nightId];
  return { ...book, [nightId]: { ...n, people: { ...n.people, [id]: { ...n.people[id], paid, updatedAt: at } } } };
};
const regular = (id: string, o: Partial<Regular> = {}): Regular => ({
  id, name: `Name ${id}`, tier: "B", tierConfirmed: true, isHost: false, inRankings: true, lastPlayedAt: null, nightsPlayed: 0, archived: false, createdAt: 0, updatedAt: 0, deletedAt: null, ...o,
});

type Opts = Parameters<typeof useCosts>[0];
const base: Opts = { enabled: true, role: "owner", groupId: "gtest1234", uidKnown: true, connected: true, regulars: [] };
let storage: ReturnType<typeof memoryStorage>;
const saved = (key: string) => readCosts(key, storage).book;
const put = (key: string, book: CostBook) => storage.setItem(key, JSON.stringify({ version: 1, nights: book }));
const seat = () => storage.setItem(COHOST_KEY, JSON.stringify({ groupId: "gtest1234", uid: "host-uid" }));

beforeEach(() => {
  storage = memoryStorage();
  vi.stubGlobal("localStorage", storage);
  fb.onData = null;
  fb.onError = null;
  fb.subscribed = [];
  fb.writes = [];
  fb.failWrites = false;
});
afterEach(() => vi.unstubAllGlobals());

describe("costs on the phone", () => {
  it("opens with what was saved, and saves each edit", () => {
    put(OWN_COSTS_KEY, night("ns1", { r1: {} }));
    const { result } = renderHook(() => useCosts({ ...base, role: null, groupId: null }));
    expect(Object.keys(result.current.book)).toEqual(["ns1"]);
    act(() => result.current.update((b) => tick(b, "r1", 33000, 20)));
    expect(result.current.book.ns1.people.r1.paid).toBe(33000);
    expect(saved(OWN_COSTS_KEY).ns1.people.r1.paid).toBe(33000);
  });
  it("without an account the status is phone, and nothing is subscribed", () => {
    const { result } = renderHook(() => useCosts({ ...base, role: null, groupId: null }));
    expect(result.current.status).toBe("phone");
    expect(fb.subscribed).toEqual([]);
  });
  it("when not enabled it holds nothing, saves nothing and doesn't touch what is saved", () => {
    const text = JSON.stringify({ version: 1, nights: night("ns1", { r1: {} }) });
    storage.setItem(OWN_COSTS_KEY, text);
    const { result } = renderHook(() => useCosts({ ...base, enabled: false, role: null, groupId: null }));
    expect(result.current.book).toEqual({});
    act(() => result.current.update(() => night("ns9", { r9: {} })));
    expect(result.current.book).toEqual({});
    expect(storage.getItem(OWN_COSTS_KEY)).toBe(text);
    expect(fb.subscribed).toEqual([]);
  });
  it("when the phone can't keep an edit the status says so, and the next edit that can be kept clears it", () => {
    const { result } = renderHook(() => useCosts({ ...base, groupId: null, role: null }));
    const realSet = storage.setItem;
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    act(() => result.current.update(() => night("ns1", { r1: { paid: 33000, updatedAt: 30 } })));
    expect(result.current.status).toBe("unsaved");
    expect(result.current.book.ns1.people.r1.paid).toBe(33000); // still on screen
    storage.setItem = realSet;
    act(() => result.current.update((b) => tick(b, "r1", 40000, 31)));
    expect(result.current.status).toBe("phone");
    expect(saved(OWN_COSTS_KEY).ns1.people.r1.paid).toBe(40000);
  });
  it("a saved text this app can't read (from a newer version) is shown as not saved, and left as it is", () => {
    storage.setItem(OWN_COSTS_KEY, JSON.stringify({ version: 99, nights: {} }));
    const { result } = renderHook(() => useCosts({ ...base, groupId: null, role: null }));
    act(() => result.current.update(() => night("ns1", { r1: {} })));
    expect(result.current.status).toBe("unsaved");
    expect(JSON.parse(storage.getItem(OWN_COSTS_KEY) as string).version).toBe(99);
  });
  it("drop takes nights away from the phone and clear empties it", () => {
    put(OWN_COSTS_KEY, { ...night("ns1", { r1: {} }), ...night("ns2", { r2: {} }) });
    const { result } = renderHook(() => useCosts({ ...base, role: null, groupId: null }));
    act(() => result.current.drop(["ns2"]));
    expect(Object.keys(result.current.book)).toEqual(["ns1"]);
    expect(Object.keys(saved(OWN_COSTS_KEY))).toEqual(["ns1"]);
    act(() => result.current.clear());
    expect(result.current.book).toEqual({});
    expect(storage.getItem(OWN_COSTS_KEY)).toBeNull();
  });
  it("joins two merged regulars", () => {
    put(OWN_COSTS_KEY, tick(tick(night("ns1", { r1: {}, r2: {} }), "r1", 33000, 5), "r2", 33000, 6));
    const { result } = renderHook(() => useCosts({ ...base, role: null, groupId: null, regulars: [regular("r1"), regular("r2", { mergedInto: "r1" })] }));
    expect(result.current.book.ns1.people.r1.paid).toBe(66000);
    expect(result.current.book.ns1.people.r2.moved).toBe(true);
  });
});

describe("a host's costs", () => {
  it("a host's own costs are untouched: edits go to the host's key, and when the seat is lost it is gone and the own key is as it was", () => {
    put(OWN_COSTS_KEY, night("own", { r1: { paid: 1000 } }));
    const ownText = storage.getItem(OWN_COSTS_KEY);
    seat();
    const { result, rerender } = renderHook((o: Opts) => useCosts(o), { initialProps: { ...base, role: "cohost" } as Opts });
    expect(result.current.book).toEqual({}); // the group's costs, not the host's own
    act(() => result.current.update(() => night("group", { g1: { paid: 5000 } })));
    expect(saved(HOST_COSTS_KEY).group.people.g1.paid).toBe(5000);
    expect(storage.getItem(OWN_COSTS_KEY)).toBe(ownText);

    storage.removeItem(COHOST_KEY); // the owner took the seat away
    rerender({ ...base, role: null, groupId: null });
    expect(storage.getItem(HOST_COSTS_KEY)).toBeNull();
    expect(storage.getItem(OWN_COSTS_KEY)).toBe(ownText);
    expect(Object.keys(result.current.book)).toEqual(["own"]);
  });
  it("a slow start doesn't delete the host's copy", () => {
    put(HOST_COSTS_KEY, night("group", { g1: { paid: 5000 } }));
    const text = storage.getItem(HOST_COSTS_KEY);
    seat();
    const { result } = renderHook(() => useCosts({ ...base, role: null, groupId: null, uidKnown: false }));
    expect(storage.getItem(HOST_COSTS_KEY)).toBe(text);
    expect(Object.keys(result.current.book)).toEqual(["group"]);
  });
  it("a removed host whose phone now only watches the link still loses the costs it held", () => {
    // what happens for real: the owner removes the host, the host's phone goes back to the join screen (?view=), where
    // costs are off, and the seat note is gone
    put(HOST_COSTS_KEY, night("group", { g1: { paid: 5000 } }));
    renderHook(() => useCosts({ ...base, enabled: false, role: null, groupId: null }));
    expect(storage.getItem(HOST_COSTS_KEY)).toBeNull();
  });
  it("a phone that still holds the seat keeps its copy while costs are off (it opened the link to watch)", () => {
    put(HOST_COSTS_KEY, night("group", { g1: { paid: 5000 } }));
    const text = storage.getItem(HOST_COSTS_KEY);
    seat();
    renderHook(() => useCosts({ ...base, enabled: false, role: null, groupId: null }));
    expect(storage.getItem(HOST_COSTS_KEY)).toBe(text);
  });
  it("a phone that isn't the host any more and has a leftover copy loses it once the user is known", () => {
    put(HOST_COSTS_KEY, night("group", { g1: {} }));
    renderHook(() => useCosts({ ...base, role: "owner" }));
    expect(storage.getItem(HOST_COSTS_KEY)).toBeNull();
  });
});

describe("the account", () => {
  it("sends what the account lacks, keeps both phones' ticks, and is saved once the account has it", async () => {
    put(OWN_COSTS_KEY, tick(night("ns1", { r1: {}, r2: {} }), "r1", 33000, 20));
    const { result } = renderHook(() => useCosts(base));
    expect(result.current.status).toBe("waiting");
    act(() => fb.onData?.(tick(night("ns1", { r1: {}, r2: {} }), "r2", 33000, 21)));
    await waitFor(() => expect(result.current.status).toBe("saved"));
    expect([result.current.book.ns1.people.r1.paid, result.current.book.ns1.people.r2.paid]).toEqual([33000, 33000]);
    expect(fb.writes).toHaveLength(1);
    expect(fb.writes[0].people.map((p) => p.person.id)).toEqual(["r1"]);
    expect(saved(OWN_COSTS_KEY).ns1.people.r2.paid).toBe(33000);
  });
  it("sends a new tick", async () => {
    const { result } = renderHook(() => useCosts(base));
    act(() => fb.onData?.({}));
    await waitFor(() => expect(result.current.status).toBe("saved"));
    act(() => result.current.update(() => night("ns1", { r1: { paid: 33000, updatedAt: 30 } })));
    await waitFor(() => expect(fb.writes.length).toBeGreaterThan(0));
    expect(fb.writes.flatMap((w) => w.people.map((p) => p.person.id))).toContain("r1");
  });
  it("a night that was dropped is taken out of the account and doesn't come back from it", async () => {
    const both = { ...night("ns1", { r1: {} }), ...night("ns2", { r2: {} }) };
    put(OWN_COSTS_KEY, both);
    const { result } = renderHook(() => useCosts(base));
    act(() => fb.onData?.(both));
    act(() => result.current.drop(["ns2"]));
    await waitFor(() => expect(fb.writes.some((w) => w.removeNights.includes("ns2"))).toBe(true));
    expect(Object.keys(result.current.book)).toEqual(["ns1"]);
    act(() => fb.onData?.(both)); // the account hasn't caught up yet
    expect(Object.keys(result.current.book)).toEqual(["ns1"]);
  });
  it("refused by the rules: status is phone, and nothing else changes", async () => {
    const { result } = renderHook(() => useCosts(base));
    act(() => fb.onError?.("permission-denied"));
    expect(result.current.status).toBe("phone");
    act(() => result.current.update(() => night("ns1", { r1: { paid: 33000, updatedAt: 30 } })));
    expect(saved(OWN_COSTS_KEY).ns1.people.r1.paid).toBe(33000);
    expect(result.current.book.ns1.people.r1.paid).toBe(33000);
    expect(fb.writes).toEqual([]);
    expect(fb.subscribed).toHaveLength(1); // not asked again and again
  });
  it("a refused save gives status phone, keeps the book and doesn't loop", async () => {
    fb.failWrites = true;
    const { result } = renderHook(() => useCosts(base));
    act(() => fb.onData?.({}));
    act(() => result.current.update(() => night("ns1", { r1: { paid: 33000, updatedAt: 30 } })));
    await waitFor(() => expect(result.current.status).toBe("phone"));
    expect(result.current.book.ns1.people.r1.paid).toBe(33000);
    expect(saved(OWN_COSTS_KEY).ns1.people.r1.paid).toBe(33000);
    expect(fb.subscribed).toHaveLength(1);
  });
  it("one line refused because the other phone's was newer doesn't stop the rest from being saved", async () => {
    // both phones ticked Ari offline; this phone also ticked Budi. Its Ari tick is refused (older), and the account then sends the other phone's.
    put(OWN_COSTS_KEY, { ...tick(tick(night("ns1", { r1: {}, r2: {}, r3: {} }), "r1", 33000, 20), "r2", 33000, 21) });
    fb.failNext = 1;
    const { result } = renderHook(() => useCosts(base));
    act(() => fb.onData?.({}));
    await waitFor(() => expect(fb.failNext).toBe(0));
    act(() => fb.onData?.(tick(night("ns1", { r1: {}, r2: {}, r3: {} }), "r1", 33000, 25)));
    act(() => fb.onData?.(tick(tick(night("ns1", { r1: {}, r2: {}, r3: {} }), "r1", 33000, 25), "r3", 33000, 40)));
    await waitFor(() => expect(result.current.status).toBe("saved"));
    expect(fb.writes.flatMap((w) => w.people.map((p) => p.person.id))).toContain("r2");
    expect(result.current.book.ns1.people.r3.paid).toBe(33000); // the other phone's later tick arrived
    expect(fb.subscribed).toHaveLength(1);
  });
  it("tries again when the connection comes back", async () => {
    const { result, rerender } = renderHook((o: Opts) => useCosts(o), { initialProps: base });
    act(() => fb.onError?.("permission-denied"));
    expect(result.current.status).toBe("phone");
    rerender({ ...base, connected: false });
    rerender({ ...base, connected: true });
    await waitFor(() => expect(fb.subscribed).toHaveLength(2));
    act(() => fb.onData?.({}));
    await waitFor(() => expect(result.current.status).toBe("saved"));
  });
  it("is waiting while there is no connection", () => {
    const { result } = renderHook(() => useCosts({ ...base, connected: false }));
    act(() => fb.onData?.({}));
    expect(result.current.status).toBe("waiting");
  });
});
