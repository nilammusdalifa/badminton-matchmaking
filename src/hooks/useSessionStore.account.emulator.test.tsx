// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { initializeApp } from "firebase/app";
import { GoogleAuthProvider, connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";
import { connectDatabaseEmulator, getDatabase, goOffline, goOnline, ref, set } from "firebase/database";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccount, findGroup, readAccount, signInToExisting, startGoogleSignIn, writeAccountItems, ensureGroup, isGoogleUser } from "../lib/accountFirebase";
import { parseRemoteLibrary } from "../lib/accountSync";
import { addPastSession, addRegular, emptyLibrary, writeLibrary, type PastSession } from "../lib/library";
import { makeBlankPlayer, markReady } from "../lib/session";

/**
 * The real app code (store, account sync, library) on the Firebase emulator, signed in as an owner with Google, and a second
 * "phone" of the same owner driven with plain Firebase calls. Skipped unless EMULATOR_TESTS=1; EMULATOR_DB_PORT and
 * EMULATOR_AUTH_PORT point it at emulators running the deployed rules (default 9000 and 9099).
 */
const run = process.env.EMULATOR_TESTS ? describe : describe.skip;
const DB_PORT = Number(process.env.EMULATOR_DB_PORT ?? 9000);
const AUTH_PORT = Number(process.env.EMULATOR_AUTH_PORT ?? 9099);
const tag = Math.random().toString(36).slice(2, 8);
const KEY = "smashmatch.v1";
const T0 = 1_798_000_000_000;
const cred = () => GoogleAuthProvider.credential(JSON.stringify({ sub: `app-owner-${tag}`, email: `app-owner-${tag}@example.com`, email_verified: true }));

function memoryStorage() {
  const items = new Map<string, string>();
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}
const night = (id: string, name: string): PastSession => ({
  id, sessionId: "s-" + id, name, schedule: "", startedAt: T0, endedAt: T0 + 1000, resultMode: "score", pointsTo: 21, courts: [],
  players: [{ id: "a", name: "Andi", tier: "A", confirmed: true, host: false }],
  matches: [{ id: "m1", num: 1, courtId: "1", status: "completed", t1: ["a", "b"], t2: ["c", "d"], s1: 21, s2: 10, startedAt: T0, endedAt: null, pointsTo: 21, resultMode: "score", madeBy: "app" }],
  kind: "full", savedFrom: "new", updatedAt: T0, deletedAt: null,
});

run("the owner's account in the app, on the Firebase emulator", () => {
  const url = `http://127.0.0.1:${DB_PORT}?ns=demo-smashmatch-default-rtdb`;
  const other = initializeApp({ apiKey: "demo-key", projectId: "demo-smashmatch", databaseURL: url }, "acct-store-other-" + tag);
  const otherAuth = getAuth(other);
  const otherDb = getDatabase(other);

  let useSessionStore: typeof import("./useSessionStore").useSessionStore;
  let appAuth: NonNullable<typeof import("../lib/firebase").auth>;
  let appDb: NonNullable<typeof import("../lib/firebase").database>;
  let n = 0;
  const mounted: (() => void)[] = [];

  /** The app's own sign-in, as this owner's Google account: linked the first time, signed in to after that. */
  const ensureOwner = async () => {
    if (isGoogleUser(appAuth.currentUser)) return;
    if (!appAuth.currentUser) await signInAnonymously(appAuth);
    const first = await startGoogleSignIn(appAuth, cred());
    if (first.status === "already-used") expect(await signInToExisting(appAuth, cred())).toBe(true);
  };
  const account = async () => {
    const gid = await findGroup(otherDb, otherAuth.currentUser!.uid);
    if (!gid) return null;
    const a = await readAccount(otherDb, gid);
    return { gid, ...parseRemoteLibrary(a.regulars, a.sessions) };
  };
  const identity = () => JSON.parse(localStorage.getItem("smashmatch.identity.v1")!) as { sessionId: string };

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
    const fb = await import("../lib/firebase");
    appAuth = fb.auth!;
    appDb = fb.database!;
    await ensureOwner();
    await startGoogleSignIn(otherAuth, cred()).then(async (r) => r.status === "already-used" && (await signInToExisting(otherAuth, cred())));
  });
  afterAll(async () => {
    const gid = await findGroup(appDb, appAuth.currentUser!.uid).catch(() => null);
    if (gid) await deleteAccount(appDb, appAuth.currentUser!.uid, gid).catch(() => undefined);
    vi.unstubAllEnvs();
  });
  beforeEach(async () => {
    goOnline(appDb);
    await ensureOwner();
    // a clean account for each test
    const gid = await findGroup(appDb, appAuth.currentUser!.uid);
    if (gid) await deleteAccount(appDb, appAuth.currentUser!.uid, gid);
    vi.stubGlobal("localStorage", memoryStorage());
  });
  afterEach(() => {
    // each test's app is closed before the next one starts, or it would go on reacting to the account being cleared
    for (const close of mounted.splice(0)) close();
    goOnline(appDb);
    vi.unstubAllGlobals();
  });

  /** The app open on a night with some regulars and past sessions already on this phone. */
  function open(setup: (l: ReturnType<typeof emptyLibrary>) => ReturnType<typeof emptyLibrary>) {
    const link = `acct-app-${tag}-${++n}`;
    localStorage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: link, sessionPin: "424242" }));
    localStorage.setItem(KEY, JSON.stringify({ sessionId: link, players: ["a", "b", "c", "d"].map((id) => markReady(makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), T0)), matches: [], courts: [{ id: "1", name: "Court 1" }], completedCount: 0, totalEstimate: 0, sessionName: "Tonight", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score", requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true }));
    writeLibrary(setup(emptyLibrary()), { storage: localStorage });
    const hook = renderHook(() => useSessionStore());
    mounted.push(hook.unmount);
    return { link, ...hook };
  }
  const status = (r: { current: ReturnType<typeof useSessionStore> }) => r.current.library.account.status;
  const names = (r: { current: ReturnType<typeof useSessionStore> }) => r.current.library.regulars.rows.map((x) => x.name).sort();

  it("signed in: makes the group, sends the regulars and past sessions, and says Saved to your account", async () => {
    const { result, link } = open((l) => addPastSession(addRegular(addRegular(l, { id: "r-andi", name: "Andi", tier: "A", tierConfirmed: true }, T0), { id: "r-budi", name: "Budi", tier: "B", tierConfirmed: true }, T0), night("n1", "Last week")));
    await waitFor(() => expect(status(result)).toBe("saved"), { timeout: 10000, interval: 150 });
    expect(result.current.library.account.signedIn).toBe(true);
    const acct = await account();
    expect(acct!.regulars.map((r) => r.name).sort()).toEqual(["Andi", "Budi"]);
    expect(acct!.sessions.map((s) => s.name)).toEqual(["Last week"]);
    // the live link carries the group (written once, by its owner): a second try is refused
    await waitFor(async () => await expect(set(ref(otherDb, `sessions/${link}/groupId`), "gsomethingelse1")).rejects.toThrow(/permission.denied/i), { timeout: 10000, interval: 300 });
  }, 40000);

  it("the owner's other phone already has data: both are merged, the same person under two ids is one, and the phone shows the result", async () => {
    // the other phone's data is in the account first (its Andi was entered earlier than this phone's)
    const gid = await ensureGroup(otherDb, otherAuth.currentUser!.uid);
    const theirs = addRegular(addRegular(emptyLibrary(), { id: "other-andi", name: "Andi", tier: "A", tierConfirmed: true }, T0 - 1000), { id: "other-citra", name: "Citra", tier: "C", tierConfirmed: false }, T0);
    await writeAccountItems(otherDb, gid, { regulars: theirs.regulars, sessions: [night("n-other", "Played elsewhere")] });
    const { result } = open((l) => addRegular(addRegular(l, { id: "app-andi", name: " andi", tier: "B", tierConfirmed: false }, T0 + 500), { id: "app-budi", name: "Budi", tier: "B", tierConfirmed: true }, T0));
    await waitFor(() => expect(names(result)).toEqual(["Andi", "Budi", "Citra"]), { timeout: 10000, interval: 150 });
    await waitFor(() => expect(status(result)).toBe("saved"), { timeout: 10000, interval: 150 });
    const acct = await account();
    expect(acct!.regulars.filter((r) => r.deletedAt === null).map((r) => r.id).sort()).toEqual(["app-budi", "other-andi", "other-citra"]);
    expect(acct!.sessions.map((s) => s.id)).toEqual(["n-other"]);
    expect(result.current.library.past.rows.map((r) => r.name)).toEqual(["Played elsewhere"]);
  }, 40000);

  it("works offline: a change made without internet shows Waiting for internet, and reaches the account when back online", async () => {
    const { result } = open((l) => addRegular(l, { id: "r-andi", name: "Andi", tier: "A", tierConfirmed: true }, T0));
    await waitFor(() => expect(status(result)).toBe("saved"), { timeout: 10000, interval: 150 });
    goOffline(appDb);
    await waitFor(() => expect(status(result)).toBe("waiting"), { timeout: 10000, interval: 150 });
    act(() => result.current.manage.onNewPlayerNameChange({ target: { value: "Dewi" } } as React.ChangeEvent<HTMLInputElement>));
    act(() => result.current.manage.onAddPlayer());
    expect(names(result)).toEqual(["Andi", "Dewi"]); // the phone has it at once
    expect(JSON.parse(localStorage.getItem("smashmatch.library.v1")!).regulars).toHaveLength(2);
    goOnline(appDb);
    await waitFor(() => expect(status(result)).toBe("saved"), { timeout: 15000, interval: 200 });
    await waitFor(async () => expect((await account())!.regulars.map((r) => r.name).sort()).toEqual(["Andi", "Dewi"]), { timeout: 10000, interval: 200 });
  }, 60000);

  it("a regular deleted on this phone is deleted in the account and stays in Recently deleted", async () => {
    const { result } = open((l) => addRegular(addRegular(l, { id: "r-andi", name: "Andi", tier: "A", tierConfirmed: true }, T0), { id: "r-budi", name: "Budi", tier: "B", tierConfirmed: true }, T0));
    await waitFor(() => expect(status(result)).toBe("saved"), { timeout: 10000, interval: 150 });
    act(() => result.current.library.regulars.onDelete("r-budi"));
    expect(result.current.library.deleted.regulars.map((r) => r.name)).toEqual(["Budi"]);
    await waitFor(async () => expect((await account())!.regulars.find((r) => r.id === "r-budi")?.deletedAt).not.toBeNull(), { timeout: 10000, interval: 200 });
    act(() => void result.current.library.deleted.onRestore("regular", "r-budi"));
    await waitFor(async () => expect((await account())!.regulars.find((r) => r.id === "r-budi")?.deletedAt).toBeNull(), { timeout: 10000, interval: 200 });
  }, 40000);

  it("delete all saved data: the account is emptied and gone, this phone's copy too, and it stays that way until asked", async () => {
    const { result } = open((l) => addRegular(l, { id: "r-andi", name: "Andi", tier: "A", tierConfirmed: true }, T0));
    await waitFor(() => expect(status(result)).toBe("saved"), { timeout: 10000, interval: 150 });
    const gid = (await account())!.gid;
    await act(async () => result.current.library.account.onDeleteAll());
    expect((await readAccount(otherDb, gid)).exists).toBe(false);
    expect(await findGroup(otherDb, otherAuth.currentUser!.uid)).toBeNull();
    expect(names(result)).toEqual([]);
    expect(result.current.library.account.detached).toBe(true);
    await new Promise((r) => setTimeout(r, 800));
    expect(await findGroup(otherDb, otherAuth.currentUser!.uid)).toBeNull(); // nothing started saving again by itself
  }, 40000);

  it("signing out keeps the data on this phone and moves tonight to a new link, because the old one belongs to the account", async () => {
    const { result, link } = open((l) => addRegular(l, { id: "r-andi", name: "Andi", tier: "A", tierConfirmed: true }, T0));
    await waitFor(() => expect(status(result)).toBe("saved"), { timeout: 10000, interval: 150 });
    await act(async () => result.current.library.account.onSignOut(true));
    await waitFor(() => expect(status(result)).toBe("local"), { timeout: 10000, interval: 150 });
    expect(names(result)).toEqual(["Andi"]);
    expect(identity().sessionId).not.toBe(link);
    expect(result.current.library.newLink?.url).toContain(identity().sessionId);
    expect(result.current.manage.playersCount).toBe(4); // tonight is still here
  }, 40000);
});
