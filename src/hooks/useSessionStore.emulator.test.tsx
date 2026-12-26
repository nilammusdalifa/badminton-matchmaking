// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";
import { connectDatabaseEmulator, get, getDatabase, goOffline, goOnline, ref, serverTimestamp, set, update } from "firebase/database";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Match } from "../types";
import type { FirebasePayload } from "../lib/firebaseSync";
import { OUTBOX_KEY, resetMemoryOutbox } from "../lib/sessionSwitch";
import { makeBlankPlayer, markReady } from "../lib/session";

/**
 * The real app code (the store, the sync, the outbox) on the Firebase emulator, with two phones: this one (the owner),
 * and a second sign-in (an umpire's phone on the old link) driven by plain Firebase calls. Skipped unless
 * EMULATOR_TESTS=1, with `npm run emulators` running (Java 21 on the PATH). Every link is made up.
 */
const DB_PORT = Number(process.env.EMULATOR_DB_PORT ?? 9000);
const AUTH_PORT = Number(process.env.EMULATOR_AUTH_PORT ?? 9099);
const run = process.env.EMULATOR_TESTS ? describe : describe.skip;

const tag = Math.random().toString(36).slice(2, 8);
const PIN = "424242";
const T0 = 1_798_000_000_000;
const KEY = "smashmatch.v1";
let n = 0;

function memoryStorage() {
  const items = new Map<string, string>();
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}
const done = (i: number, ids: [string, string, string, string]): Match => ({ id: "m" + (T0 + i * 1000), round: 0, num: i, courtId: "1", status: "completed", t1: [ids[0], ids[1]], t2: [ids[2], ids[3]], s1: 21, s2: 12, elapsedAtTick0: 0, madeBy: "app" });
const night = () => ({
  players: ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => markReady(makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), T0)),
  matches: [done(1, ["a", "b", "c", "d"]), done(2, ["e", "f", "g", "h"])],
  courts: [{ id: "1", name: "Court 1" }], completedCount: 2, totalEstimate: 0, sessionName: "Old night", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score" as const,
  requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true, hardGames: true, hardEvery: 2, pointsTo: 21,
});

run("the app on the Firebase emulator: starting a new session", () => {
  const url = `http://127.0.0.1:${DB_PORT}?ns=demo-smashmatch-default-rtdb`;
  const other = initializeApp({ apiKey: "demo-key", projectId: "demo-smashmatch", databaseURL: url }, "store-umpire-" + tag);
  const otherAuth = getAuth(other);
  const otherDb = getDatabase(other);
  const read = async (id: string) => (await get(ref(otherDb, `sessions/${id}/data`))).val() as FirebasePayload | null;
  const readEnded = async (id: string) => (await get(ref(otherDb, `sessions/${id}/data/sessionEnded`))).val() as boolean | null;

  let useSessionStore: typeof import("./useSessionStore").useSessionStore;
  let appDb: typeof import("../lib/firebase").database;

  beforeAll(async () => {
    vi.stubEnv("VITE_FIREBASE_API_KEY", "demo-key");
    vi.stubEnv("VITE_FIREBASE_DATABASE_URL", url);
    vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "demo-smashmatch");
    vi.stubEnv("VITE_FIREBASE_EMULATOR", "1");
    vi.stubEnv("VITE_EMULATOR_DB_PORT", String(DB_PORT));
    vi.stubEnv("VITE_EMULATOR_AUTH_PORT", String(AUTH_PORT));
    connectAuthEmulator(otherAuth, `http://127.0.0.1:${AUTH_PORT}`, { disableWarnings: true });
    connectDatabaseEmulator(otherDb, "127.0.0.1", DB_PORT);
    await signInAnonymously(otherAuth);
    ({ useSessionStore } = await import("./useSessionStore"));
    ({ database: appDb } = await import("../lib/firebase"));
  });
  afterAll(() => vi.unstubAllEnvs());
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    resetMemoryOutbox();
  });
  afterEach(() => {
    if (appDb) goOnline(appDb);
    vi.unstubAllGlobals();
  });

  /** This phone, with the old night open on its own link, in step with the server. */
  async function openOldNight() {
    const OLD = `store-old-${tag}-${++n}`;
    localStorage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: OLD, sessionPin: PIN }));
    localStorage.setItem(KEY, JSON.stringify({ ...night(), sessionId: OLD }));
    const hook = renderHook(() => useSessionStore());
    await waitFor(async () => expect((await read(OLD))?.matches).toHaveLength(2), { timeout: 8000, interval: 150 });
    return { ...hook, OLD };
  }
  const identity = () => JSON.parse(localStorage.getItem("smashmatch.identity.v1")!) as { sessionId: string; sessionPin: string };
  const typed = (r: { current: ReturnType<typeof useSessionStore> }, name: string) => {
    act(() => r.current.setup.onNewPlayerNameChange({ target: { value: name } } as React.ChangeEvent<HTMLInputElement>));
    act(() => r.current.setup.onAddPlayer());
  };
  const startNew = (r: { current: ReturnType<typeof useSessionStore> }) => {
    act(() => r.current.header.onOpenSetup());
    for (const name of ["Pia", "Qori", "Rina", "Sari"]) typed(r, name);
    act(() => r.current.setup.onAddCourt());
    act(() => r.current.setup.finish());
  };

  it("the old link ends with the old night's final copy, the new link holds only the new night, and the umpire's phone stays on the old link", async () => {
    const { result, OLD } = await openOldNight();
    // the umpire's phone enters the PIN on the old link
    const uid = otherAuth.currentUser!.uid;
    await update(ref(otherDb, `sessions/${OLD}`), { [`attempts/${uid}`]: { count: 1, at: serverTimestamp(), guess: PIN }, tries: { count: 1, at: serverTimestamp() } });
    await set(ref(otherDb, `sessions/${OLD}/editorClaims/${uid}`), PIN);

    startNew(result);
    const NEW = identity().sessionId;
    expect(NEW).not.toBe(OLD);
    await waitFor(async () => expect(await readEnded(OLD)).toBe(true), { timeout: 8000, interval: 150 });
    await waitFor(async () => expect((await read(NEW))?.players?.map((p) => p.name).sort()).toEqual(["Pia", "Qori", "Rina", "Sari"]), { timeout: 8000, interval: 150 });
    const oldNow = (await read(OLD))!;
    expect(oldNow.matches).toHaveLength(2);
    expect(oldNow.players.map((p) => p.name)).not.toContain("Pia");
    expect((await read(NEW))!.matches ?? []).toHaveLength(0);
    await waitFor(() => expect(JSON.parse(localStorage.getItem(OUTBOX_KEY)!).items).toEqual([]), { timeout: 8000, interval: 150 });

    // the umpire's phone scores one more match on the old link
    const { rev, ...base } = oldNow;
    const { pushSessionMergedTo } = await import("../lib/firebaseSync");
    const pushed = await pushSessionMergedTo(otherDb, OLD, base, rev, { ...base, matches: [...base.matches, done(3, ["a", "c", "e", "g"])] });
    expect(pushed.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 600));
    expect((await read(OLD))!.matches).toHaveLength(3);
    expect(result.current.manage.playersCount).toBe(4);
    expect(result.current.matches.matchLogVM).toHaveLength(0);
    expect((await read(NEW))!.matches ?? []).toHaveLength(0);
  }, 40000);

  it("closing the wizard halfway changes nothing: the old night, its old link, and no new link at all", async () => {
    const { result, OLD } = await openOldNight();
    act(() => result.current.header.onOpenSetup());
    typed(result, "Pia");
    typed(result, "Qori");
    await new Promise((r) => setTimeout(r, 800)); // long enough for anything wrong to be sent
    act(() => result.current.setup.close());
    expect(identity().sessionId).toBe(OLD);
    expect(result.current.manage.playersCount).toBe(8);
    await new Promise((r) => setTimeout(r, 500));
    const now = (await read(OLD))!;
    expect(now.sessionEnded).toBeFalsy();
    expect(now.players.map((p) => p.name)).not.toContain("Pia");
    expect(now.matches).toHaveLength(2);
  }, 30000);

  it("a reload with the wizard open comes back to the old night, still on its old link", async () => {
    const first = await openOldNight();
    act(() => first.result.current.header.onOpenSetup());
    typed(first.result, "Pia");
    first.unmount();
    const again = renderHook(() => useSessionStore());
    expect(identity().sessionId).toBe(first.OLD);
    expect(again.result.current.manage.playersCount).toBe(8);
    await new Promise((r) => setTimeout(r, 600));
    expect((await read(first.OLD))!.players.map((p) => p.name)).not.toContain("Pia");
    again.unmount();
  }, 30000);

  it("offline at the switch: the new night starts, the old night's final copy waits and arrives when the phone is back online", async () => {
    const { result, OLD } = await openOldNight();
    goOffline(appDb!);
    startNew(result);
    const NEW = identity().sessionId;
    expect(JSON.parse(localStorage.getItem(OUTBOX_KEY)!).items).toHaveLength(1);
    expect(result.current.manage.playersCount).toBe(4);
    await new Promise((r) => setTimeout(r, 800));
    expect(await readEnded(OLD)).toBeFalsy(); // the old link still shows the night as it was
    goOnline(appDb!);
    act(() => void window.dispatchEvent(new Event("online")));
    await waitFor(async () => expect(await readEnded(OLD)).toBe(true), { timeout: 20000, interval: 300 });
    await waitFor(async () => expect((await read(NEW))?.players?.length).toBe(4), { timeout: 20000, interval: 300 });
    await waitFor(() => expect(JSON.parse(localStorage.getItem(OUTBOX_KEY)!).items).toEqual([]), { timeout: 20000, interval: 300 });
  }, 60000);
});
