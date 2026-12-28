// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FirebasePayload } from "../lib/firebaseSync";
import { addPastSession, addRegular, archiveRegular, emptyLibrary, writeLibrary, type PastSession } from "../lib/library";
import { OUTBOX_KEY } from "../lib/sessionSwitch";
import { makeBlankPlayer, markReady } from "../lib/session";

// What goes to Firebase under sessions/{id}/data is the night itself and nothing about the phone's library: not a
// regular, not a past session, not the PIN, not an email. Every save and every final copy of this flow is collected and read.
const fb = vi.hoisted(() => ({ listeners: {} as Record<string, ((p: unknown) => void) | undefined>, sent: [] as { id: string; json: string }[], owned: [] as string[] }));
vi.mock("../lib/firebase", () => ({ firebaseConfigured: true, auth: { currentUser: { uid: "host-uid" } }, database: {}, ensureAnonymousAuth: () => Promise.resolve("host-uid") }));
vi.mock("../lib/firebaseSync", async (orig) => {
  const real = await orig<typeof import("../lib/firebaseSync")>();
  return {
    ...real,
    pushSessionOwnership: (id: string, pin: string) => void fb.owned.push(`${id}/${pin}`),
    // live sharing's connection is not under test here: the phone counts as connected
    subscribeToConnection: () => () => {},
    subscribeToRemoteSession: (id: string, cb: (p: unknown) => void) => {
      fb.listeners[id] = cb;
      return () => {};
    },
    pushSessionMerged: vi.fn(async (id: string, _base: unknown, baseRev: number, mine: object) => {
      fb.sent.push({ id, json: JSON.stringify(mine) });
      return { ok: true, committed: { ...mine, rev: baseRev + 1 }, dropped: [] };
    }),
    confirmSessionEnded: async () => true,
  };
});

const { useSessionStore } = await import("./useSessionStore");

const KEY = "smashmatch.v1";
const T0 = 1_798_000_000_000;
const PIN = "918273";
const SECRET_NIGHT = "SECRET-PAST-NIGHT-NAME";
const SECRET_PERSON = "SECRET-ARCHIVED-PERSON";
const ALLOWED = new Set(["players", "matches", "courts", "completedCount", "totalEstimate", "sessionName", "sessionSchedule", "sessionEnded", "sessionResultMode", "requestedPairs", "photoReminderShown", "queue", "planAhead", "hardGames", "hardEvery", "pointsTo", "rev"]);

function memoryStorage() {
  const items = new Map<string, string>();
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}
const typed = (r: { current: ReturnType<typeof useSessionStore> }, name: string) => {
  act(() => r.current.setup.onNewPlayerNameChange({ target: { value: name } } as React.ChangeEvent<HTMLInputElement>));
  act(() => r.current.setup.onAddPlayer());
};

let tonight: object = {};
describe("what is sent to Firebase", () => {
  beforeEach(() => {
    fb.listeners = {};
    fb.sent = [];
    fb.owned = [];
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: "s-old", sessionPin: PIN }));
    const night: PastSession = {
      id: "n0", sessionId: "s-ancient", name: SECRET_NIGHT, schedule: "", startedAt: T0, endedAt: T0 + 1000, resultMode: "score", pointsTo: 21, courts: [],
      players: [{ id: "r-x", name: "Xavier", tier: "B", confirmed: true, host: false }], matches: [], kind: "full", savedFrom: "new", updatedAt: T0, deletedAt: null,
    };
    let lib = addRegular(emptyLibrary(), { id: "r-x", name: SECRET_PERSON, tier: "B", tierConfirmed: true }, T0);
    lib = archiveRegular(lib, "r-x", true, T0 + 1);
    lib = addRegular(lib, { id: "r-y", name: "Yuni", tier: "A", tierConfirmed: true }, T0);
    writeLibrary(addPastSession(lib, night), { storage: localStorage });
    const players = ["a", "b", "c", "d"].map((id) => markReady(makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), T0));
    const done = { id: "m" + (T0 + 1000), round: 0, num: 1, courtId: "1", status: "completed", t1: ["a", "b"], t2: ["c", "d"], s1: 21, s2: 10, elapsedAtTick0: 0 };
    tonight = { players, matches: [done], courts: [{ id: "1", name: "Court 1" }], completedCount: 1, totalEstimate: 0, sessionName: "Tonight", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score", requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true };
    localStorage.setItem(KEY, JSON.stringify({ ...tonight, history: [{ id: "h1", name: "HISTORY-ENTRY-NAME", schedule: "", endedAt: new Date(T0).toISOString(), completedCount: 3, playersCount: 4, courtsCount: 1, topRankings: [] }] }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("never carries regulars, past sessions, old history, the PIN or an email, and only the fields of a night", async () => {
    const { result } = renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.listeners["s-old"]).toBeDefined());
    // the server holds the same night, with an old history list still on it
    act(() => fb.listeners["s-old"]!({ ...tonight, history: [{ id: "h2", name: "SERVER-HISTORY" }], rev: 1 } as unknown as FirebasePayload));
    // a night: pick a regular, add a new player, erase the results, then start a new session
    act(() => result.current.library.picker.onPickManage("r-y"));
    act(() => result.current.manage.onNewPlayerNameChange({ target: { value: "Zoe" } } as React.ChangeEvent<HTMLInputElement>));
    act(() => result.current.manage.onAddPlayer());
    act(() => result.current.manage.onResetSession());
    act(() => result.current.confirm.onConfirm());
    act(() => result.current.header.onOpenSetup());
    typed(result, "Pia");
    typed(result, "Qori");
    act(() => result.current.setup.onAddCourt());
    act(() => result.current.setup.finish());
    const next = JSON.parse(localStorage.getItem("smashmatch.identity.v1")!).sessionId as string;
    await waitFor(() => expect(fb.listeners[next]).toBeDefined());
    act(() => fb.listeners[next]!(null));
    await waitFor(() => expect(fb.sent.some((s) => s.id === next)).toBe(true));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(OUTBOX_KEY)!).items).toEqual([]));

    expect(fb.sent.length).toBeGreaterThan(2);
    const everything = fb.sent.map((s) => s.json).join("\n");
    for (const secret of [SECRET_NIGHT, SECRET_PERSON, "HISTORY-ENTRY-NAME", "SERVER-HISTORY", PIN, "smashmatch.library", "nightsPlayed", "tierConfirmed", "savedFrom", "linkMoved", "lastPlayedAt", "deletedAt"]) {
      expect(everything).not.toContain(secret);
    }
    expect(everything).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/); // no email
    for (const { json } of fb.sent) for (const key of Object.keys(JSON.parse(json))) expect(ALLOWED.has(key), `unexpected field in the shared night: ${key}`).toBe(true);
    // the PIN goes only to its own place, next to the owner, never inside the night
    expect(fb.owned.some((o) => o.endsWith("/" + PIN))).toBe(true);
    // and what the library holds is still there, on the phone
    expect(JSON.parse(localStorage.getItem("smashmatch.library.v1")!).sessions.length).toBeGreaterThanOrEqual(2);
  });
});
