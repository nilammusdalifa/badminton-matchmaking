// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOST_COSTS_KEY, OWN_COSTS_KEY } from "../lib/costsStorage";
import { readLibrary } from "../lib/library";
import { makeBlankPlayer, markReady } from "../lib/session";
import type { Match, Player } from "../types";

// What a cost is allowed to touch: nothing of it may be saved with the night, sent to the live link or kept in a past
// session. Firebase is faked and records every save; the test then looks for the words only a cost would carry.
const fb = vi.hoisted(() => ({
  pushes: [] as unknown[],
  ownership: [] as unknown[],
  listeners: {} as Record<string, ((p: unknown) => void) | undefined>,
}));
vi.mock("../lib/firebase", () => ({ firebaseConfigured: true, auth: { currentUser: { uid: "host-uid" } }, database: {}, ensureAnonymousAuth: () => Promise.resolve("host-uid") }));
vi.mock("../lib/firebaseSync", async (orig) => {
  const real = await orig<typeof import("../lib/firebaseSync")>();
  return {
    ...real,
    pushSessionOwnership: (id: string, pin: string, uid: string) => void fb.ownership.push({ id, pin, uid }),
    confirmSessionEnded: async () => true,
    subscribeToConnection: () => () => {},
    subscribeToRemoteSession: (id: string, cb: (p: unknown) => void) => {
      fb.listeners[id] = cb;
      return () => {};
    },
    pushSessionMerged: vi.fn(async (_id: string, _base: unknown, baseRev: number, mine: object) => {
      fb.pushes.push(mine);
      return { ok: true, committed: { ...mine, rev: baseRev + 1 }, dropped: [] };
    }),
  };
});

const { useSessionStore } = await import("./useSessionStore");

const KEY = "smashmatch.v1";
const T0 = 1_798_000_000_000;
const SECRET = "SECRET-NOTE-123";
function memoryStorage() {
  const items = new Map<string, string>();
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}
const done = (n: number, ids: [string, string, string, string]): Match => ({ id: "m" + (T0 + n * 1000), round: 0, num: n, courtId: "1", status: "completed", t1: [ids[0], ids[1]], t2: [ids[2], ids[3]], s1: 21, s2: 12, elapsedAtTick0: 0, madeBy: "app" });
const night = () => ({
  players: ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => markReady(makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), T0)) as Player[],
  matches: [done(1, ["a", "b", "c", "d"]), done(2, ["e", "f", "g", "h"])],
  courts: [{ id: "1", name: "Court 1" }],
  completedCount: 2, totalEstimate: 0, sessionName: "Old night", sessionSchedule: "Wed", sessionEnded: false, sessionResultMode: "score" as const,
  requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true,
});
type R = { current: ReturnType<typeof useSessionStore> };
const typed = (r: R, name: string) => {
  act(() => r.current.setup.onNewPlayerNameChange({ target: { value: name } } as React.ChangeEvent<HTMLInputElement>));
  act(() => r.current.setup.onAddPlayer());
};

describe("nothing about costs is sent or saved with the night", () => {
  let storage: ReturnType<typeof memoryStorage>;
  beforeEach(() => {
    fb.pushes = [];
    fb.ownership = [];
    fb.listeners = {};
    storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    window.scrollTo = vi.fn();
    window.history.replaceState(null, "", "/");
    storage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: "s-old", sessionPin: "123456" }));
    storage.setItem(KEY, JSON.stringify(night()));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("after entering a cost, a paid mark and a payment note, neither the saved night, the live link nor the past session has them", async () => {
    const { result } = renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.listeners["s-old"]).toBeDefined());
    act(() => fb.listeners["s-old"]!(null)); // a link with nothing on it yet: the night is sent, so anything that leaked would go with it
    await waitFor(() => expect(fb.pushes.length).toBeGreaterThan(0));
    act(() => result.current.costs!.openTonight());
    act(() => result.current.costs!.sheet!.setAmount("court", "300000"));
    act(() => result.current.costs!.sheet!.setPaymentNote(SECRET));
    act(() => result.current.costs!.sheet!.setPaid(result.current.costs!.sheet!.result.rows[0].id, true));
    act(() => result.current.costs!.sheet!.onClose());
    // the night carries on and is then put away
    act(() => result.current.header.onOpenSetup());
    for (const n of ["Pia", "Qori", "Rina", "Sari"]) typed(result, n);
    act(() => result.current.setup.onAddCourt());
    await act(async () => result.current.setup.finish());
    await waitFor(() => expect(readLibrary(localStorage).status).toBe("ok"));

    // the costs are on the phone, in their own key
    expect(storage.getItem(OWN_COSTS_KEY)).toContain(SECRET);
    // and nowhere else: not in any other key on the phone, and not in anything sent to the live link
    for (const [key, value] of storage.items) {
      if (key === OWN_COSTS_KEY || key === HOST_COSTS_KEY) continue;
      expect(value, key).not.toContain(SECRET);
      expect(value, key).not.toContain("paymentNote");
      expect(value, key).not.toContain('"paid"');
    }
    const sent = JSON.stringify([fb.pushes, fb.ownership]);
    expect(sent).not.toContain(SECRET);
    expect(sent).not.toContain("paymentNote");
    expect(sent).not.toContain('"paid"');
    const past = readLibrary(localStorage);
    expect(JSON.stringify(past.status === "ok" ? past.library.sessions : [])).not.toMatch(/SECRET|paymentNote|"paid"/);
  });
});
