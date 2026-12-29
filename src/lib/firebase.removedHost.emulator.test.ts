import { get, ref, remove, serverTimestamp, set, update } from "firebase/database";
import { afterAll, describe, expect, it } from "vitest";
import { deleteAccount, ensureGroup, startGoogleSignIn } from "./accountFirebase";
import { pushSessionMergedTo } from "./firebaseSync";
import { claimCohostSeat, removeCohost } from "./groupAccess";
import type { PersistedState } from "./persistence";
import { makeBlankPlayer, markReady } from "./session";
import { anonymousPhone, googleCredential, ownerPhone, type Phone, tag, uidOf } from "../test/emulator";

/**
 * A host who was removed, and the nights they started (TC-56), on the Firebase emulator with the rules in this repo. Before this
 * a night's own `ownerUid`, PIN and claims stayed enough to write it for ever, so a host who started a night could still change
 * or delete it after the owner removed them. Skipped unless EMULATOR_TESTS=1 (EMULATOR_DB_PORT / EMULATOR_AUTH_PORT).
 */
const run = process.env.EMULATOR_TESTS ? describe : describe.skip;
const T0 = 1_798_000_000_000;
const denied = /permission.denied/i;
let n = 0;

const roster = () => ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => markReady(makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), T0));
const night = (name: string, over: Partial<PersistedState> = {}): PersistedState => ({
  players: roster(), matches: [], courts: [{ id: "1", name: "Court 1" }], completedCount: 0, totalEstimate: 0, sessionName: name, sessionSchedule: "",
  sessionEnded: false, sessionResultMode: "score", requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true, ...over,
});
const score = { s1: 21, s2: 15, by: "umpire" };
const withScore = () => ({ ...score, at: serverTimestamp() });

run("a removed host and the nights they started, on the Firebase emulator", () => {
  const cleanup: { phone: Phone; groupId: string }[] = [];
  const links: { phone: Phone; id: string }[] = [];
  afterAll(async () => {
    for (const l of links) await remove(ref(l.phone.db, `sessions/${l.id}/data`)).catch(() => undefined);
    for (const c of cleanup) await deleteAccount(c.phone.db, uidOf(c.phone), c.groupId).catch(() => undefined);
  });

  const newId = () => "s" + String(Date.now()).slice(-12) + ++n;
  async function ownerWithGroup() {
    const owner = await ownerPhone(`rm-own-${++n}`);
    const groupId = await ensureGroup(owner.db, uidOf(owner));
    cleanup.push({ phone: owner, groupId });
    const pin = (await get(ref(owner.db, `groups/${groupId}/pin`))).val() as string;
    return { owner, groupId, pin };
  }
  /** The steps of the app that starts a night, in its order: ownerUid, then groupId, then the first save. */
  async function startNight(phone: Phone, groupId: string, name: string) {
    const id = newId();
    await set(ref(phone.db, `sessions/${id}/ownerUid`), uidOf(phone));
    await set(ref(phone.db, `sessions/${id}/groupId`), groupId);
    links.push({ phone, id });
    const first = await pushSessionMergedTo(phone.db, id, null, 0, night(name));
    if (!first.ok) throw new Error("first save " + first.code);
    return { id, rev: first.committed.rev };
  }
  /** What a phone does to claim a night's own PIN (the old way): the try is counted, then the claim is made. */
  async function claimNightPin(phone: Phone, id: string, pin: string) {
    const uid = uidOf(phone);
    await update(ref(phone.db, `sessions/${id}`), { [`attempts/${uid}`]: { count: 1, at: serverTimestamp(), guess: pin }, tries: { count: 1, at: serverTimestamp() } });
    await set(ref(phone.db, `sessions/${id}/editorClaims/${uid}`), pin);
  }

  it("the host runs a night they started, then is removed: they can no longer write, delete, score, set a PIN or claim one, and the owner still can", async () => {
    const { owner, groupId, pin } = await ownerWithGroup();
    const host = await anonymousPhone();
    expect(await claimCohostSeat(host.db, groupId, uidOf(host), pin)).toBe("ok");
    const { id, rev } = await startNight(host, groupId, "The host's night");
    // while they are the host they can do all of it, including a PIN of the night's own and a claim of it
    expect((await pushSessionMergedTo(host.db, id, night("The host's night"), rev, night("The host's night", { completedCount: 1 }))).ok).toBe(true);
    await set(ref(host.db, `sessions/${id}/live/m1`), withScore());
    await set(ref(host.db, `sessions/${id}/pin`), "123456");
    await claimNightPin(host, id, "123456");

    await removeCohost(owner.db, groupId);

    // the removed host: nothing of that night can be written, however they try
    const refused = await pushSessionMergedTo(host.db, id, night("x"), rev + 1, night("Taken over"));
    expect(refused.ok).toBe(false);
    await expect(set(ref(host.db, `sessions/${id}/data/sessionName`), "Taken over")).rejects.toThrow(denied);
    await expect(remove(ref(host.db, `sessions/${id}/data`))).rejects.toThrow(denied);
    await expect(set(ref(host.db, `sessions/${id}/live/m2`), withScore())).rejects.toThrow(denied);
    await expect(set(ref(host.db, `sessions/${id}/live/m1`), withScore())).rejects.toThrow(denied);
    await expect(remove(ref(host.db, `sessions/${id}/live/m1`))).rejects.toThrow(denied);
    await expect(set(ref(host.db, `sessions/${id}/pin`), "654321")).rejects.toThrow(denied);
    // the claim they made while they were the host, and one made now, open nothing
    await expect(set(ref(host.db, `sessions/${id}/data/sessionName`), "Taken over")).rejects.toThrow(denied);
    await claimNightPin(host, id, "123456").catch(() => undefined);
    await expect(set(ref(host.db, `sessions/${id}/data/sessionName`), "Taken over")).rejects.toThrow(denied);
    await expect(set(ref(host.db, `sessions/${id}/live/m3`), withScore())).rejects.toThrow(denied);
    expect((await get(ref(owner.db, `sessions/${id}/data/sessionName`))).val()).toBe("The host's night");

    // the owner runs it: saves, scores, sets a PIN
    const byOwner = await pushSessionMergedTo(owner.db, id, night("The host's night"), rev + 1, night("The host's night", { completedCount: 2 }));
    expect(byOwner.ok).toBe(true);
    await set(ref(owner.db, `sessions/${id}/live/m2`), withScore());
    await set(ref(owner.db, `sessions/${id}/pin`), "222222");
  });

  it("a night the host made with no group on it keeps working the old way (its owner and its own PIN), even after they are removed", async () => {
    const { owner, groupId, pin } = await ownerWithGroup();
    const host = await anonymousPhone();
    await claimCohostSeat(host.db, groupId, uidOf(host), pin);
    const id = newId();
    // a night of their own with no group on it: its owner and its PIN, as before
    await set(ref(host.db, `sessions/${id}/pin`), "424242");
    await set(ref(host.db, `sessions/${id}/ownerUid`), uidOf(host));
    links.push({ phone: host, id });
    const first = await pushSessionMergedTo(host.db, id, null, 0, night("Own night"));
    if (!first.ok) throw new Error(first.code);
    await removeCohost(owner.db, groupId);
    expect((await pushSessionMergedTo(host.db, id, night("Own night"), first.committed.rev, night("Own night", { completedCount: 1 }))).ok).toBe(true);
    await set(ref(host.db, `sessions/${id}/live/m1`), withScore());
  });

  it("starting a night: owner, then group, then the first save, works for the owner and for the host, and the first save may come before the group mark", async () => {
    const { owner, groupId, pin } = await ownerWithGroup();
    const host = await anonymousPhone();
    await claimCohostSeat(host.db, groupId, uidOf(host), pin);
    for (const phone of [owner, host]) {
      const { id, rev } = await startNight(phone, groupId, "A night");
      expect((await pushSessionMergedTo(phone.db, id, night("A night"), rev, night("A night", { completedCount: 3 }))).ok).toBe(true);
    }
    // the first save lands before the group mark does (both are sent without waiting for each other)
    const id = newId();
    await set(ref(host.db, `sessions/${id}/ownerUid`), uidOf(host));
    links.push({ phone: host, id });
    const first = await pushSessionMergedTo(host.db, id, null, 0, night("Early save"));
    expect(first.ok).toBe(true);
    await set(ref(host.db, `sessions/${id}/groupId`), groupId);
    if (first.ok) expect((await pushSessionMergedTo(host.db, id, night("Early save"), first.committed.rev, night("Early save", { completedCount: 1 }))).ok).toBe(true);
  });

  it("the owner deletes all saved data while a night is running: the owner can still run that night, and a stranger still can't", async () => {
    const { owner, groupId } = await ownerWithGroup();
    const { id, rev } = await startNight(owner, groupId, "Running night");
    await deleteAccount(owner.db, uidOf(owner), groupId);
    expect((await pushSessionMergedTo(owner.db, id, night("Running night"), rev, night("Running night", { completedCount: 1 }))).ok).toBe(true);
    await set(ref(owner.db, `sessions/${id}/live/m1`), withScore());
    const stranger = await anonymousPhone();
    expect((await pushSessionMergedTo(stranger.db, id, night("x"), rev + 1, night("Hijacked"))).ok).toBe(false);
  });

  it("a night started before the owner signed in, with a host for tonight on its own PIN: once the night is marked as the account's, only the account's owner and host run it", async () => {
    const phone = await anonymousPhone();
    const id = newId();
    await set(ref(phone.db, `sessions/${id}/pin`), "424242");
    await set(ref(phone.db, `sessions/${id}/ownerUid`), uidOf(phone));
    links.push({ phone, id });
    const first = await pushSessionMergedTo(phone.db, id, null, 0, night("Before sign-in"));
    if (!first.ok) throw new Error(first.code);
    const helper = await anonymousPhone(); // "Host for tonight": tonight's PIN, no account
    await claimNightPin(helper, id, "424242");
    const before = await pushSessionMergedTo(helper.db, id, night("Before sign-in"), first.committed.rev, night("Before sign-in", { completedCount: 1 }));
    expect(before.ok).toBe(true);
    // the organizer signs in (the same user, now with Google) and the night is marked as the account's
    expect((await startGoogleSignIn(phone.auth, googleCredential(`mid-${++n}`))).status).not.toBe("already-used");
    const groupId = await ensureGroup(phone.db, uidOf(phone));
    cleanup.push({ phone, groupId });
    await set(ref(phone.db, `sessions/${id}/groupId`), groupId);
    // now the host for tonight can't write it any more; the organizer, who is the account's owner, can
    const rev = before.ok ? before.committed.rev : 0;
    expect((await pushSessionMergedTo(helper.db, id, night("Before sign-in"), rev, night("Before sign-in", { completedCount: 2 }))).ok).toBe(false);
    expect((await pushSessionMergedTo(phone.db, id, night("Before sign-in"), rev, night("Before sign-in", { completedCount: 2 }))).ok).toBe(true);
  });
});
