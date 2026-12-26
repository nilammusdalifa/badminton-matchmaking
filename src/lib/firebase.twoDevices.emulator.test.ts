import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";
import { connectDatabaseEmulator, get, getDatabase, ref, remove, set } from "firebase/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Match } from "../types";
import { type FirebasePayload, pushSessionMergedTo } from "./firebaseSync";
import type { PersistedState } from "./persistence";
import { applyMatchStart, makeBlankPlayer, markReady, setTier, takeRequests } from "./session";

/**
 * Two devices against the real Firebase emulators (audit 2026-12-25): both save through the same merged transaction
 * the app uses. Skipped unless EMULATOR_TESTS=1, with `npm run emulators` running (Java 21 on the PATH). Uses a
 * made-up session id and removes it afterwards. One sign-in (one uid) stands in for both devices: the merge and
 * the revision check are what is exercised here, not who is allowed to write.
 */
const DB_PORT = Number(process.env.EMULATOR_DB_PORT ?? 9000);
const AUTH_PORT = Number(process.env.EMULATOR_AUTH_PORT ?? 9099);
const run = process.env.EMULATOR_TESTS ? describe : describe.skip;
const SESSION = "audit-two-devices-" + Math.random().toString(36).slice(2, 8);
const T0 = 1_798_000_000_000;

const roster = () => ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"].map((id) => ({ ...markReady(makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), T0) }));
const doc = (over: Partial<PersistedState> = {}): PersistedState => ({
  players: roster(),
  matches: [],
  courts: [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }],
  completedCount: 0,
  totalEstimate: 0,
  sessionName: "Two devices",
  sessionSchedule: "",
  sessionEnded: false,
  sessionResultMode: "score",
  requestedPairs: [],
  history: [],
  photoReminderShown: false,
  queue: [],
  planAhead: true,
  pointsTo: 30,
  ...over,
});
const started = (n: number, courtId: string, four: string[], extra: Partial<Match> = {}): Match => ({
  id: "m" + (T0 + n * 60000),
  round: 0,
  num: n,
  courtId,
  status: "in_progress",
  t1: [four[0], four[1]],
  t2: [four[2], four[3]],
  s1: 0,
  s2: 0,
  elapsedAtTick0: 0,
  madeBy: "app",
  pointsTo: 30,
  ...extra,
});

run("two devices on the Firebase emulator", () => {
  const app = initializeApp({ apiKey: "demo-key", projectId: "demo-smashmatch", databaseURL: `http://127.0.0.1:${DB_PORT}?ns=demo-smashmatch-default-rtdb` }, "two-devices");
  const auth = getAuth(app);
  const db = getDatabase(app);
  const server = async () => (await get(ref(db, `sessions/${SESSION}/data`))).val() as FirebasePayload;

  /** A device: the copy it last knew the server held (`base`, `baseRev`), and its own copy now. */
  async function seed(state: PersistedState) {
    const first = await pushSessionMergedTo(db, SESSION, null, 0, state);
    if (!first.ok) throw new Error("seed failed: " + first.code);
    return { base: state, baseRev: first.committed.rev };
  }

  beforeAll(async () => {
    connectAuthEmulator(auth, `http://127.0.0.1:${AUTH_PORT}`, { disableWarnings: true });
    connectDatabaseEmulator(db, "127.0.0.1", DB_PORT);
    await signInAnonymously(auth);
    const uid = auth.currentUser!.uid;
    // the session's owner is this sign-in, with a made-up PIN
    await set(ref(db, `sessions/${SESSION}/pin`), "424242");
    await set(ref(db, `sessions/${SESSION}/ownerUid`), uid);
  });
  afterAll(async () => {
    await remove(ref(db, `sessions/${SESSION}`)).catch(() => undefined);
  });

  it("both devices start a match at once: both matches are kept, and each keeps its own fields", async () => {
    const { base, baseRev } = await seed(doc());
    const mineA = { ...base, matches: [started(1, "1", ["a", "b", "c", "d"], { madeBy: "app", requests: [["a", "b"]] })], requestedPairs: [] as [string, string][] };
    const mineB = { ...base, matches: [started(2, "2", ["e", "f", "g", "h"], { madeBy: "shuffled" })] };
    const [ra, rb] = await Promise.all([pushSessionMergedTo(db, SESSION, base, baseRev, mineA), pushSessionMergedTo(db, SESSION, base, baseRev, mineB)]);
    expect(ra.ok && rb.ok).toBe(true);
    const now = await server();
    expect(now.matches.map((m) => m.courtId).sort()).toEqual(["1", "2"]);
    expect(now.matches.find((m) => m.courtId === "1")).toMatchObject({ madeBy: "app", pointsTo: 30, requests: [["a", "b"]] });
    expect(now.matches.find((m) => m.courtId === "2")).toMatchObject({ madeBy: "shuffled", pointsTo: 30 });
    expect(new Set(now.matches.map((m) => m.num)).size).toBe(2);
    expect(now.pointsTo).toBe(30);
  });

  it("one device deletes a match while the other scores it: the score is kept", async () => {
    const live = started(1, "1", ["a", "b", "c", "d"]);
    const { base, baseRev } = await seed(doc({ matches: [live] }));
    const deleter = { ...base, matches: [] as Match[] };
    const scorer = { ...base, completedCount: 1, matches: [{ ...live, status: "completed" as const, s1: 30, s2: 22 }] };
    await Promise.all([pushSessionMergedTo(db, SESSION, base, baseRev, deleter), pushSessionMergedTo(db, SESSION, base, baseRev, scorer)]);
    const now = await server();
    expect(now.matches).toHaveLength(1);
    expect(now.matches[0]).toMatchObject({ status: "completed", s1: 30, s2: 22 });
  });

  it("a device goes offline, edits, and comes back: its edits merge with everything saved meanwhile", async () => {
    const { base, baseRev } = await seed(doc());
    // offline device A: starts a match using a partner request, changes a tier, skips a player
    const requested = { ...base, requestedPairs: [["a", "b"]] as [string, string][] };
    const { used } = takeRequests(requested.requestedPairs, ["a", "b"], ["c", "d"]);
    const offline: PersistedState = {
      ...requested,
      requestedPairs: [],
      players: setTier(applyMatchStart(base.players, [], ["a", "b", "c", "d"], false, "m" + (T0 + 60000)), "e", "A", [started(1, "1", ["a", "b", "c", "d"])], T0 + 70000),
      matches: [started(1, "1", ["a", "b", "c", "d"], { requests: used })],
    };
    // online device B saves twice meanwhile: a partner request, then a player rests
    const b1 = await pushSessionMergedTo(db, SESSION, base, baseRev, { ...base, requestedPairs: [["i", "j"]] });
    if (!b1.ok) throw new Error(b1.code);
    const b1State = { ...base, requestedPairs: [["i", "j"]] as [string, string][] };
    const b2 = await pushSessionMergedTo(db, SESSION, b1State, b1.committed.rev, { ...b1State, players: b1State.players.map((p) => (p.id === "k" ? { ...p, status: "paused" as const, pauseReason: "rest" as const } : p)) });
    expect(b2.ok).toBe(true);
    // device A reconnects and saves with the old base
    const back = await pushSessionMergedTo(db, SESSION, base, baseRev, offline);
    expect(back.ok).toBe(true);
    const now = await server();
    expect(now.matches).toHaveLength(1);
    expect(now.matches[0].requests).toEqual([["a", "b"]]);
    expect(now.requestedPairs).toEqual([["i", "j"]]);
    expect(now.players.find((p) => p.id === "k")!.status).toBe("paused");
    expect(now.players.find((p) => p.id === "e")).toMatchObject({ level: "A", tierSetAt: T0 + 70000 });
    expect(now.players.find((p) => p.id === "a")!.consecutiveGames).toBe(1);
  });

  it("both devices start a match on the same court: the later one is dropped and reported, nothing is lost", async () => {
    const { base, baseRev } = await seed(doc());
    const one = { ...base, matches: [started(1, "1", ["a", "b", "c", "d"])] };
    const two = { ...base, matches: [started(2, "1", ["e", "f", "g", "h"])] };
    const first = await pushSessionMergedTo(db, SESSION, base, baseRev, one);
    const second = await pushSessionMergedTo(db, SESSION, base, baseRev, two);
    expect(first.ok && second.ok).toBe(true);
    const now = await server();
    expect(now.matches).toHaveLength(1);
    if (second.ok) expect(second.dropped).toHaveLength(1);
  });
});
