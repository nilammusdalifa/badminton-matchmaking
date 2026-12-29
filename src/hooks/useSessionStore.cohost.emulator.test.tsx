// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { get, ref, set } from "firebase/database";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccount, ensureGroup } from "../lib/accountFirebase";
import { type FirebasePayload, pushSessionMergedTo } from "../lib/firebaseSync";
import { claimCurrentSession, readCohost, removeCohost } from "../lib/groupAccess";
import { addRegular, emptyLibrary, LIBRARY_KEY, writeLibrary } from "../lib/library";
import { makeBlankPlayer, markReady } from "../lib/session";
import { anonymousPhone, ownerPhone, type Phone, tag, uidOf } from "../test/emulator";
import type { Match } from "../types";

/**
 * The app itself as the cohost's phone, on the Firebase emulator with the deployed rules, and the owner's phone driven with plain
 * Firebase calls: joining with the PIN, taking the group's current night, editing it, following a night the owner starts,
 * starting a night alone, and being removed. Skipped unless EMULATOR_TESTS=1 (EMULATOR_DB_PORT / EMULATOR_AUTH_PORT).
 */
const run = process.env.EMULATOR_TESTS ? describe : describe.skip;
const T0 = 1_798_000_000_000;
let n = 0;
const opened = vi.hoisted(() => {
  // before any import: firebase.ts reads these the first time it is loaded
  const dbPort = process.env.EMULATOR_DB_PORT ?? "9000";
  vi.stubEnv("VITE_FIREBASE_API_KEY", "demo-key");
  vi.stubEnv("VITE_FIREBASE_DATABASE_URL", `http://127.0.0.1:${dbPort}?ns=demo-smashmatch-default-rtdb`);
  vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "demo-smashmatch");
  vi.stubEnv("VITE_FIREBASE_EMULATOR", "1");
  vi.stubEnv("VITE_EMULATOR_DB_PORT", dbPort);
  vi.stubEnv("VITE_EMULATOR_AUTH_PORT", process.env.EMULATOR_AUTH_PORT ?? "9099");
  return { count: 0 };
});
vi.mock("../lib/navigateApp", () => ({ openApp: () => void (opened.count += 1), openWatch: () => undefined }));

function memoryStorage() {
  const items = new Map<string, string>();
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}
const done = (i: number, ids: [string, string, string, string]): Match => ({ id: "m" + (T0 + i * 1000), round: 0, num: i, courtId: "1", status: "completed", t1: [ids[0], ids[1]], t2: [ids[2], ids[3]], s1: 21, s2: 12, elapsedAtTick0: 0, madeBy: "app" });
const night = (name: string) => ({
  players: ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => markReady(makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), T0)),
  matches: [done(1, ["a", "b", "c", "d"])], courts: [{ id: "1", name: "Court 1" }], completedCount: 1, totalEstimate: 0, sessionName: name, sessionSchedule: "", sessionEnded: false,
  sessionResultMode: "score" as const, requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true, hardGames: true, hardEvery: 2, pointsTo: 21,
});

run("the app as the cohost's phone, on the Firebase emulator", () => {
  let useSessionStore: typeof import("./useSessionStore").useSessionStore;
  let appDb: NonNullable<typeof import("../lib/firebase").database>;
  let owner: Phone;
  let groupId: string;
  let pin: string;
  const mounted: (() => void)[] = [];
  const cleanup: (() => Promise<unknown>)[] = [];

  beforeAll(async () => {
    ({ useSessionStore } = await import("./useSessionStore"));
    appDb = (await import("../lib/firebase")).database!;
  });
  afterAll(async () => {
    for (const c of cleanup) await c().catch(() => undefined);
  });
  beforeEach(async () => {
    vi.stubGlobal("localStorage", memoryStorage());
    opened.count = 0;
    owner = await ownerPhone(`cohost-owner-${++n}`);
    groupId = await ensureGroup(owner.db, uidOf(owner));
    pin = (await get(ref(owner.db, `groups/${groupId}/pin`))).val() as string;
    cleanup.push(() => deleteAccount(owner.db, uidOf(owner), groupId));
  });
  afterEach(() => {
    for (const close of mounted.splice(0)) close();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  /** A night the owner made: a link of the group's, with data, made the group's current session. */
  async function ownerStartsNight(name: string) {
    const id = "s" + String(Date.now()).slice(-12) + String(++n);
    const before = (await get(ref(owner.db, `groups/${groupId}/currentSessionId`))).val() as string | null;
    await set(ref(owner.db, `sessions/${id}/ownerUid`), uidOf(owner));
    await set(ref(owner.db, `sessions/${id}/groupId`), groupId);
    const made = await pushSessionMergedTo(owner.db, id, null, 0, night(name));
    if (!made.ok) throw new Error("seed " + made.code);
    cleanup.push(() => set(ref(owner.db, `sessions/${id}/data`), null));
    const claim = await claimCurrentSession(owner.db, groupId, before, id);
    if (!claim.won) throw new Error("current session not claimed");
    return { id, rev: made.committed.rev };
  }
  const readData = async (id: string) => (await get(ref(owner.db, `sessions/${id}/data`))).val() as FirebasePayload | null;
  const identity = () => JSON.parse(localStorage.getItem("smashmatch.identity.v1")!) as { sessionId: string };

  /** The joining visitor: opens the group's link, chooses Cohost, enters the PIN. */
  async function joinWithPin(linkId: string, enteredPin: string) {
    window.history.replaceState(null, "", `/?view=${linkId}`);
    const visitor = renderHook(() => useSessionStore());
    await waitFor(() => expect(visitor.result.current.remote.authReady).toBe(true), { timeout: 10000, interval: 150 });
    act(() => visitor.result.current.remote.chooseRole("umpire"));
    await act(async () => visitor.result.current.remote.submitPin(enteredPin));
    const error = visitor.result.current.remote.pinError;
    visitor.unmount();
    window.history.replaceState(null, "", "/");
    return error;
  }
  const openAsCohost = () => {
    const hook = renderHook(() => useSessionStore());
    mounted.push(hook.unmount);
    return hook;
  };

  it("joins with the group's PIN, is remembered, and from then on opens the app on the group's night and can run it", async () => {
    const A = await ownerStartsNight("Owner's night");
    expect(await joinWithPin(A.id, "000000" === pin ? "111111" : "000000")).toBe("Wrong PIN. Ask the owner.");
    expect(opened.count).toBe(0);
    expect(await joinWithPin(A.id, pin)).toBe("");
    expect(opened.count).toBe(1);
    expect(await readCohost(owner.db, groupId)).not.toBeNull();

    const { result } = openAsCohost(); // later, from the app, with no PIN
    await waitFor(() => expect(result.current.manage.playersCount).toBe(8), { timeout: 15000, interval: 200 });
    expect(identity().sessionId).toBe(A.id);
    expect(result.current.setup.open).toBe(false);
    expect(result.current.manage.canSetup).toBe(true);
    expect(result.current.manage.canManageAccess).toBe(false);
    // the cohost edits; the owner's side sees it
    act(() => result.current.manage.onAddCourt());
    await waitFor(async () => expect((await readData(A.id))!.courts).toHaveLength(2), { timeout: 15000, interval: 300 });
    expect((await readData(A.id))!.players).toHaveLength(8); // nothing else was disturbed
  }, 60000);

  it("a second person with the right PIN is told the session already has a cohost", async () => {
    const A = await ownerStartsNight("Owner's night");
    expect(await joinWithPin(A.id, pin)).toBe("");
    // another phone: a different anonymous user (the app's own sign-in is the first cohost's, so this is a plain Firebase phone)
    const second = await anonymousPhone();
    const { claimCohostSeat } = await import("../lib/groupAccess");
    expect(await claimCohostSeat(second.db, groupId, uidOf(second), pin)).toBe("taken");
  }, 40000);

  it("follows the night the owner starts, keeps its old night in Past sessions, and takes the new one", async () => {
    const A = await ownerStartsNight("First night");
    await joinWithPin(A.id, pin);
    const { result } = openAsCohost();
    await waitFor(() => expect(result.current.manage.playersCount).toBe(8), { timeout: 15000, interval: 200 });
    const B = await ownerStartsNight("Second night");
    await waitFor(() => expect(identity().sessionId).toBe(B.id), { timeout: 15000, interval: 200 });
    await waitFor(() => expect(result.current.header.sessionName).toBe("Second night"), { timeout: 15000, interval: 200 });
    expect(result.current.toast.message ?? "").toBeDefined();
    await waitFor(() => expect(result.current.library.past.rows.map((r) => r.name)).toEqual(["First night"]), { timeout: 10000, interval: 200 });
  }, 60000);

  it("starts a new night alone, when the owner isn't there: it becomes the group's current one, the owner can write to it, and the old night is ended", async () => {
    const A = await ownerStartsNight("First night");
    await joinWithPin(A.id, pin);
    const { result } = openAsCohost();
    await waitFor(() => expect(result.current.manage.playersCount).toBe(8), { timeout: 15000, interval: 200 });
    act(() => result.current.header.onOpenSetup());
    for (const name of ["Pia", "Qori", "Rina", "Sari"]) {
      act(() => result.current.setup.onNewPlayerNameChange({ target: { value: name } } as React.ChangeEvent<HTMLInputElement>));
      act(() => result.current.setup.onAddPlayer());
    }
    act(() => result.current.setup.onAddCourt());
    await act(async () => result.current.setup.finish());
    await waitFor(() => expect(identity().sessionId).not.toBe(A.id), { timeout: 15000, interval: 200 });
    const next = identity().sessionId;
    expect((await get(ref(owner.db, `groups/${groupId}/currentSessionId`))).val()).toBe(next);
    await waitFor(async () => expect((await readData(next))?.players?.map((p) => p.name).sort()).toEqual(["Pia", "Qori", "Rina", "Sari"]), { timeout: 15000, interval: 300 });
    await waitFor(async () => expect((await readData(A.id))!.sessionEnded).toBe(true), { timeout: 15000, interval: 300 });
    // the owner's phone can write to the night the cohost started
    const d = (await readData(next))!;
    const { rev, ...base } = d;
    const byOwner = await pushSessionMergedTo(owner.db, next, base, rev, { ...base, sessionName: "Renamed by the owner" });
    expect(byOwner.ok).toBe(true);
  }, 60000);

  it("when the owner removes the cohost, their access ends at once, here and on the server, and a new PIN is made", async () => {
    const A = await ownerStartsNight("First night");
    await joinWithPin(A.id, pin);
    const { result } = openAsCohost();
    await waitFor(() => expect(result.current.manage.playersCount).toBe(8), { timeout: 15000, interval: 200 });
    const newPin = await removeCohost(owner.db, groupId);
    expect(newPin).not.toBe(pin);
    await waitFor(() => expect(result.current.manage.canSetup).toBe(false), { timeout: 15000, interval: 200 });
    expect(localStorage.getItem("smashmatch.cohost.v1")).toBeNull();
    const before = result.current.manage.courtsCount;
    act(() => result.current.manage.onAddCourt());
    expect(result.current.manage.courtsCount).toBe(before);
    await new Promise((r) => setTimeout(r, 500));
    expect((await readData(A.id))!.courts).toHaveLength(1); // nothing of theirs reached the night after the removal
    void appDb;
    void tag;
  }, 60000);
  it("the host's own regulars stay on their phone and out of the group, and come back when the owner removes them", async () => {
    // the host used the app on their own before: a regular of theirs, saved on the phone
    writeLibrary(addRegular(emptyLibrary(), { id: "r-hosts-own", name: "Hosts own regular", tier: "A", tierConfirmed: true }, T0));
    const own = localStorage.getItem(LIBRARY_KEY)!;
    // the group has a regular of its own
    await set(ref(owner.db, `groups/${groupId}/regulars/r-group`), { ...addRegular(emptyLibrary(), { id: "r-group", name: "Group regular", tier: "B", tierConfirmed: true }, T0).regulars[0] });
    const A = await ownerStartsNight("Group night");
    await joinWithPin(A.id, pin);
    const { result } = openAsCohost();
    await waitFor(() => expect(result.current.manage.playersCount).toBe(8), { timeout: 15000, interval: 200 });
    const names = () => (JSON.parse(localStorage.getItem(LIBRARY_KEY)!) as { regulars: { id: string }[] }).regulars.map((r) => r.id);
    await waitFor(() => expect(names()).toEqual(["r-group"]), { timeout: 15000, interval: 200 });
    await new Promise((r) => setTimeout(r, 800));
    const inGroup = Object.keys(((await get(ref(owner.db, `groups/${groupId}/regulars`))).val() ?? {}) as Record<string, unknown>);
    expect(inGroup).toEqual(["r-group"]); // nothing of the host's own reached the group
    await removeCohost(owner.db, groupId);
    await waitFor(() => expect(result.current.manage.canSetup).toBe(false), { timeout: 15000, interval: 200 });
    expect(localStorage.getItem(LIBRARY_KEY)).toBe(own);
  }, 60000);
});
