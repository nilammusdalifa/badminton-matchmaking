import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";
import { connectDatabaseEmulator, get, getDatabase, goOffline, goOnline, onValue, ref, remove, serverTimestamp, set, update, type Database } from "firebase/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Match } from "../types";
import { confirmSessionEndedOn, type FirebasePayload, pushSessionMergedTo } from "./firebaseSync";
import type { PersistedState } from "./persistence";
import { makeBlankPlayer, markReady } from "./session";
import { enqueueOutbox, finalCopy, flushOutbox, readOutbox, resetMemoryOutbox, withPushTimeout, type OutboxItem } from "./sessionSwitch";

/**
 * Starting a new session on the Firebase emulator, with two phones (two sign-ins): the owner's, and an umpire's that
 * stays on the old link. Skipped unless EMULATOR_TESTS=1, with `npm run emulators` running (Java 21 on the PATH).
 * Every session id is made up and removed afterwards. Rules are the deployed ones (`database.rules.json`).
 *
 * What it proves about the id switch: the old link ends up with the old night's final copy, the new link holds only
 * the new night, an edit from a phone still on the old link lands on the old link only, and a final copy that
 * couldn't be sent (offline) is kept and delivered later.
 */
const DB_PORT = Number(process.env.EMULATOR_DB_PORT ?? 9000);
const AUTH_PORT = Number(process.env.EMULATOR_AUTH_PORT ?? 9099);
const run = process.env.EMULATOR_TESTS ? describe : describe.skip;
const tag = Math.random().toString(36).slice(2, 8);
const OLD = "switch-old-" + tag;
const NEW = "switch-new-" + tag;
const OLD2 = "switch-old2-" + tag;
const NEW2 = "switch-new2-" + tag;
const PIN = "424242";
const last = <T,>(a: T[]) => a[a.length - 1];
const T0 = 1_798_000_000_000;

const roster = (ids: string[]) => ids.map((id) => markReady(makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), T0));
const done = (n: number, ids: [string, string, string, string]): Match => ({ id: "m" + (T0 + n * 60000), round: 0, num: n, courtId: "1", status: "completed", t1: [ids[0], ids[1]], t2: [ids[2], ids[3]], s1: 21, s2: 14, elapsedAtTick0: 0 });
const night = (name: string, ids: string[], matches: Match[]): PersistedState => ({
  players: roster(ids), matches, courts: [{ id: "1", name: "Court 1" }], completedCount: matches.length, totalEstimate: 0, sessionName: name,
  sessionSchedule: "", sessionEnded: false, sessionResultMode: "score", requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true,
});

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}

run("starting a new session, on the Firebase emulator", () => {
  const url = `http://127.0.0.1:${DB_PORT}?ns=demo-smashmatch-default-rtdb`;
  const appA = initializeApp({ apiKey: "demo-key", projectId: "demo-smashmatch", databaseURL: url }, "switch-owner-" + tag);
  const appB = initializeApp({ apiKey: "demo-key", projectId: "demo-smashmatch", databaseURL: url }, "switch-umpire-" + tag);
  const authA = getAuth(appA);
  const authB = getAuth(appB);
  const dbA = getDatabase(appA);
  const dbB = getDatabase(appB);
  const server = async (db: Database, id: string) => (await get(ref(db, `sessions/${id}/data`))).val() as FirebasePayload | null;

  /** The owner's phone stamps a link as theirs, as the app does when a session starts. */
  async function stampOwner(id: string) {
    await set(ref(dbA, `sessions/${id}/pin`), PIN);
    await set(ref(dbA, `sessions/${id}/ownerUid`), authA.currentUser!.uid);
  }
  /** The umpire's phone enters the PIN, as `claimUmpireAccess` does: the try is counted, then the claim is made. */
  async function umpireClaims(id: string) {
    const uid = authB.currentUser!.uid;
    await update(ref(dbB, `sessions/${id}`), { [`attempts/${uid}`]: { count: 1, at: serverTimestamp(), guess: PIN }, tries: { count: 1, at: serverTimestamp() } });
    await set(ref(dbB, `sessions/${id}/editorClaims/${uid}`), PIN);
  }
  /** What the app does for each waiting copy: save it, and count it sent only when the server says the night is ended. */
  const sendOld = (db: Database) => async (item: OutboxItem) => {
    const sent = await withPushTimeout(pushSessionMergedTo(db, item.sessionId, item.base, item.baseRev, item.final), 1500);
    return { ok: sent.ok && (await confirmSessionEndedOn(db, item.sessionId)) === true };
  };

  beforeAll(async () => {
    connectAuthEmulator(authA, `http://127.0.0.1:${AUTH_PORT}`, { disableWarnings: true });
    connectAuthEmulator(authB, `http://127.0.0.1:${AUTH_PORT}`, { disableWarnings: true });
    connectDatabaseEmulator(dbA, "127.0.0.1", DB_PORT);
    connectDatabaseEmulator(dbB, "127.0.0.1", DB_PORT);
    await signInAnonymously(authA);
    await signInAnonymously(authB);
  });
  afterAll(async () => {
    goOnline(dbA);
    // the owner may clear a night's data; the link's pin and owner stay (the rules don't let anyone delete those)
    for (const id of [OLD, NEW, OLD2, NEW2, OLD + "-off"]) await remove(ref(dbA, `sessions/${id}/data`)).catch(() => undefined);
  });

  it("the old link ends with the old night's final copy, the new link holds only the new night, and neither has the other's players", async () => {
    resetMemoryOutbox();
    const storage = memoryStorage();
    await stampOwner(OLD);
    const oldNight = night("Old night", ["a", "b", "c", "d", "e", "f", "g", "h"], [done(1, ["a", "b", "c", "d"]), done(2, ["e", "f", "g", "h"])]);
    const seeded = await pushSessionMergedTo(dbA, OLD, null, 0, oldNight);
    if (!seeded.ok) throw new Error("seed " + seeded.code);

    // the switch: queue the final copy for the old link (built on what the server held), then start the new link
    enqueueOutbox({ sessionId: OLD, base: oldNight, baseRev: seeded.committed.rev, final: finalCopy(oldNight), queuedAt: T0 }, storage);
    const sent = await flushOutbox(sendOld(dbA), storage);
    expect(sent).toEqual({ sent: 1, kept: 0 });

    await stampOwner(NEW);
    const newNight = night("New night", ["p", "q", "r", "s"], []);
    const fresh = await pushSessionMergedTo(dbA, NEW, null, 0, newNight);
    expect(fresh.ok).toBe(true);

    const oldNow = await server(dbB, OLD); // a viewer reads both links
    const newNow = await server(dbB, NEW);
    expect(oldNow).toMatchObject({ sessionName: "Old night", sessionEnded: true });
    expect(oldNow!.matches).toHaveLength(2);
    expect(oldNow!.players.map((p) => p.id).sort()).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
    expect(newNow).toMatchObject({ sessionName: "New night", sessionEnded: false });
    expect(newNow!.players.map((p) => p.id).sort()).toEqual(["p", "q", "r", "s"]);
    expect(newNow!.matches ?? []).toHaveLength(0);
    expect(readOutbox(storage)).toEqual([]);
  });

  it("an umpire's phone still on the old link sees the final copy, and what it edits there lands on the old link only", async () => {
    resetMemoryOutbox();
    const storage = memoryStorage();
    await stampOwner(OLD2);
    await umpireClaims(OLD2);
    const oldNight = night("Old night 2", ["a", "b", "c", "d", "e", "f", "g", "h"], [done(1, ["a", "b", "c", "d"])]);
    const seeded = await pushSessionMergedTo(dbA, OLD2, null, 0, oldNight);
    if (!seeded.ok) throw new Error("seed " + seeded.code);
    // the umpire's phone is subscribed to the old link
    const seen: FirebasePayload[] = [];
    const stop = onValue(ref(dbB, `sessions/${OLD2}/data`), (s) => void (s.exists() && seen.push(s.val())));

    enqueueOutbox({ sessionId: OLD2, base: oldNight, baseRev: seeded.committed.rev, final: finalCopy(oldNight), queuedAt: T0 }, storage);
    await flushOutbox(sendOld(dbA), storage);
    await stampOwner(NEW2);
    await pushSessionMergedTo(dbA, NEW2, null, 0, night("New night 2", ["p", "q", "r", "s"], []));
    await new Promise((r) => setTimeout(r, 300));
    expect(last(seen)).toMatchObject({ sessionEnded: true });

    // the umpire scores one more match on the old link, built on the copy they saw
    const theirBase = last(seen)!;
    const { rev, ...baseState } = theirBase;
    const more = { ...baseState, matches: [...baseState.matches, done(2, ["e", "f", "g", "h"])], completedCount: 2 };
    const pushed = await pushSessionMergedTo(dbB, OLD2, baseState, rev, more);
    expect(pushed.ok).toBe(true);
    stop();
    expect((await server(dbA, OLD2))!.matches).toHaveLength(2);
    const newNow = await server(dbA, NEW2);
    expect(newNow!.matches ?? []).toHaveLength(0);
    expect(newNow!.players.map((p) => p.id).sort()).toEqual(["p", "q", "r", "s"]);
  });

  it("offline at the switch: the final copy is kept, the new link still starts, and the old one is delivered when back online", async () => {
    resetMemoryOutbox();
    const storage = memoryStorage();
    const id = OLD + "-off";
    await stampOwner(id);
    const oldNight = night("Offline night", ["a", "b", "c", "d"], [done(1, ["a", "b", "c", "d"])]);
    const seeded = await pushSessionMergedTo(dbA, id, null, 0, oldNight);
    if (!seeded.ok) throw new Error("seed " + seeded.code);

    goOffline(dbA);
    enqueueOutbox({ sessionId: id, base: oldNight, baseRev: seeded.committed.rev, final: finalCopy(oldNight), queuedAt: T0 }, storage);
    const first = await flushOutbox(sendOld(dbA), storage);
    expect(first).toEqual({ sent: 0, kept: 1 });
    expect(readOutbox(storage)).toHaveLength(1);
    expect((await server(dbB, id))!.sessionEnded).toBe(false); // the old link is still the night as it was

    goOnline(dbA);
    // back online, the app tries again on `online` and every 30 seconds; a copy only stops waiting once the server says
    // the night is ended, so the first try right after reconnecting may still find the earlier attempt on its way
    let delivered = 0;
    for (let attempt = 0; attempt < 8 && delivered === 0; attempt++) {
      delivered = (await flushOutbox(sendOld(dbA), storage)).sent;
      if (delivered === 0) await new Promise((r) => setTimeout(r, 250));
    }
    expect(delivered).toBe(1);
    expect((await server(dbB, id))!.sessionEnded).toBe(true);
    expect(readOutbox(storage)).toEqual([]);
  });
});
