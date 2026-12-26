import { get, goOffline, goOnline, ref, remove, set, update } from "firebase/database";
import { afterAll, describe, expect, it } from "vitest";
import { deleteAccount, ensureGroup, readAccount, writeAccountItems } from "./accountFirebase";
import { type FirebasePayload, pushSessionMergedTo } from "./firebaseSync";
import { changeGroupPin, claimCohostSeat, claimCurrentSession, readCohost, readSessionGroup, removeCohost } from "./groupAccess";
import { addRegular, emptyLibrary } from "./library";
import type { PersistedState } from "./persistence";
import { makeBlankPlayer, markReady } from "./session";
import { anonymousPhone, ownerPhone, type Phone, tag, uidOf } from "../test/emulator";
import type { Match } from "../types";

/**
 * The cohost, on the Firebase emulator, with the deployed rules: who can read and write the group, who can take the seat, and
 * the owner and the cohost running nights together. Skipped unless EMULATOR_TESTS=1 (EMULATOR_DB_PORT / EMULATOR_AUTH_PORT).
 */
const run = process.env.EMULATOR_TESTS ? describe : describe.skip;
const T0 = 1_798_000_000_000;
const denied = /permission.denied/i;
let n = 0;

const roster = () => ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => markReady(makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), T0));
const night = (name: string, over: Partial<PersistedState> = {}): PersistedState => ({
  players: roster(), matches: [], courts: [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }], completedCount: 0, totalEstimate: 0, sessionName: name, sessionSchedule: "",
  sessionEnded: false, sessionResultMode: "score", requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true, ...over,
});
const started = (i: number, courtId: string, four: string[], extra: Partial<Match> = {}): Match => ({ id: "m" + (T0 + i * 60000), round: 0, num: i, courtId, status: "in_progress", t1: [four[0], four[1]], t2: [four[2], four[3]], s1: 0, s2: 0, elapsedAtTick0: 0, madeBy: "app", ...extra });

run("the cohost, on the Firebase emulator", () => {
  const cleanup: { phone: Phone; groupId: string }[] = [];
  const links: { phone: Phone; id: string }[] = [];
  afterAll(async () => {
    for (const l of links) await remove(ref(l.phone.db, `sessions/${l.id}/data`)).catch(() => undefined);
    for (const c of cleanup) await deleteAccount(c.phone.db, uidOf(c.phone), c.groupId).catch(() => undefined);
  });

  /** An owner with a group, its PIN, and a live link of the group's with a night on it. */
  async function setup() {
    const sub = `own-${++n}`;
    const owner = await ownerPhone(sub);
    const groupId = await ensureGroup(owner.db, uidOf(owner));
    cleanup.push({ phone: owner, groupId });
    const pin = (await get(ref(owner.db, `groups/${groupId}/pin`))).val() as string;
    const link = `cohost-${tag}-${n}`.replace(/[^a-z0-9-]/gi, "");
    const sessionId = "s" + String(Date.now()).slice(-12) + n;
    void link;
    // the live link: made by the owner's phone and marked as the group's
    await set(ref(owner.db, `sessions/${sessionId}/ownerUid`), uidOf(owner));
    await set(ref(owner.db, `sessions/${sessionId}/groupId`), groupId);
    links.push({ phone: owner, id: sessionId });
    await set(ref(owner.db, `groups/${groupId}/currentSessionId`), sessionId);
    const first = await pushSessionMergedTo(owner.db, sessionId, null, 0, night("Tonight"));
    if (!first.ok) throw new Error("seed " + first.code);
    return { owner, groupId, pin, sessionId, rev: first.committed.rev };
  }
  const takeSeat = async (groupId: string, pin: string) => {
    const phone = await anonymousPhone();
    const result = await claimCohostSeat(phone.db, groupId, uidOf(phone), pin);
    return { phone, result };
  };

  describe("who can read and write the group", () => {
    it("the group has a 6-digit PIN that only the owner can read", async () => {
      const { owner, groupId, pin } = await setup();
      expect(pin).toMatch(/^\d{6}$/);
      const player = await anonymousPhone();
      await expect(get(ref(player.db, `groups/${groupId}/pin`))).rejects.toThrow(denied);
      await expect(get(ref(player.db, `groups/${groupId}`))).rejects.toThrow(denied);
      await expect(get(ref(owner.db, `groups/${groupId}`))).rejects.toThrow(denied); // not even as a whole: each part says who reads it
    });

    it("a player with the live link can see which group made it and whether it has a cohost, and nothing else", async () => {
      const { groupId, sessionId } = await setup();
      const player = await anonymousPhone();
      expect(await readSessionGroup(player.db, sessionId)).toBe(groupId);
      expect(await readCohost(player.db, groupId)).toBeNull();
      for (const part of ["regulars", "sessions", "currentSessionId", "pin"]) await expect(get(ref(player.db, `groups/${groupId}/${part}`))).rejects.toThrow(denied);
      await expect(writeAccountItems(player.db, groupId, { regulars: addRegular(emptyLibrary(), { id: "r1", name: "X", tier: "A", tierConfirmed: true }, T0).regulars, sessions: [] })).rejects.toThrow(denied);
      await expect(set(ref(player.db, `groups/${groupId}/currentSessionId`), "s123456789")).rejects.toThrow(denied);
      await expect(set(ref(player.db, `groups/${groupId}/cohostUid`), uidOf(player))).rejects.toThrow(denied); // not without a PIN
    });

    it("a wrong PIN doesn't take the seat, and five wrong tries lock the phone out, even for the right PIN", async () => {
      const { groupId, pin } = await setup();
      const phone = await anonymousPhone();
      const wrong = pin === "000000" ? "111111" : "000000";
      for (let i = 0; i < 5; i++) expect(await claimCohostSeat(phone.db, groupId, uidOf(phone), wrong)).toBe("wrong-pin");
      expect(await readCohost(phone.db, groupId)).toBeNull();
      expect(await claimCohostSeat(phone.db, groupId, uidOf(phone), pin)).toBe("locked");
      expect(await readCohost(phone.db, groupId)).toBeNull();
    });

    it("the right PIN takes the seat; the cohost can then read and write the group's data, but not the PIN, the owner or the seat", async () => {
      const { owner, groupId, pin } = await setup();
      const { phone: cohost, result } = await takeSeat(groupId, pin);
      expect(result).toBe("ok");
      expect(await readCohost(owner.db, groupId)).toBe(uidOf(cohost));
      const regular = addRegular(emptyLibrary(), { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, T0).regulars;
      await writeAccountItems(cohost.db, groupId, { regulars: regular, sessions: [] });
      expect((await readAccount(cohost.db, groupId)).exists).toBe(true);
      expect(Object.keys((await get(ref(cohost.db, `groups/${groupId}/regulars`))).val())).toEqual(["r1"]);
      expect((await get(ref(cohost.db, `groups/${groupId}/currentSessionId`))).exists()).toBe(true);
      await expect(get(ref(cohost.db, `groups/${groupId}/pin`))).rejects.toThrow(denied);
      await expect(set(ref(cohost.db, `groups/${groupId}/pin`), "123456")).rejects.toThrow(denied);
      await expect(set(ref(cohost.db, `groups/${groupId}/ownerUid`), uidOf(cohost))).rejects.toThrow(denied);
      await expect(remove(ref(cohost.db, `groups/${groupId}/cohostUid`))).rejects.toThrow(denied);
      await expect(remove(ref(cohost.db, `groups/${groupId}`))).rejects.toThrow(denied);
    });

    it("once the seat is taken, a second person with the RIGHT PIN is refused, and can't read or write anything", async () => {
      const { owner, groupId, pin } = await setup();
      const first = await takeSeat(groupId, pin);
      expect(first.result).toBe("ok");
      const second = await takeSeat(groupId, pin);
      expect(second.result).toBe("taken");
      expect(await readCohost(owner.db, groupId)).toBe(uidOf(first.phone));
      await expect(get(ref(second.phone.db, `groups/${groupId}/regulars`))).rejects.toThrow(denied);
      await expect(set(ref(second.phone.db, `groups/${groupId}/currentSessionId`), "s123456789")).rejects.toThrow(denied);
      // not even by writing the seat directly, with a counted try that has the right guess
      await update(ref(second.phone.db, `groups/${groupId}/claim`), { [`attempts/${uidOf(second.phone)}`]: { count: 1, at: { ".sv": "timestamp" }, guess: pin }, tries: { count: 1, at: { ".sv": "timestamp" } } }).catch(() => undefined);
      await expect(set(ref(second.phone.db, `groups/${groupId}/cohostUid`), uidOf(second.phone))).rejects.toThrow(denied);
      expect(await readCohost(owner.db, groupId)).toBe(uidOf(first.phone));
    });

    it("the cohost's phone knows it already has the seat (no PIN needed again)", async () => {
      const { groupId, pin } = await setup();
      const { phone } = await takeSeat(groupId, pin);
      expect(await claimCohostSeat(phone.db, groupId, uidOf(phone), "000000")).toBe("ok");
    });

    it("removing the cohost ends their access at once, makes a new PIN, and the old PIN opens nothing", async () => {
      const { owner, groupId, pin, sessionId, rev } = await setup();
      const { phone: cohost } = await takeSeat(groupId, pin);
      // the cohost can run the night
      const mine = { ...night("Tonight"), matches: [started(1, "1", ["a", "b", "c", "d"])] };
      const saved = await pushSessionMergedTo(cohost.db, sessionId, night("Tonight"), rev, mine);
      expect(saved.ok).toBe(true);
      const newPin = await removeCohost(owner.db, groupId);
      expect(newPin).toMatch(/^\d{6}$/);
      expect(newPin).not.toBe(pin);
      expect(await readCohost(owner.db, groupId)).toBeNull();
      expect((await get(ref(owner.db, `groups/${groupId}/pin`))).val()).toBe(newPin);
      // the removed cohost: no group data, no writing the night, no new match
      await expect(get(ref(cohost.db, `groups/${groupId}/regulars`))).rejects.toThrow(denied);
      await expect(writeAccountItems(cohost.db, groupId, { regulars: addRegular(emptyLibrary(), { id: "rx", name: "Late", tier: "A", tierConfirmed: true }, T0).regulars, sessions: [] })).rejects.toThrow(denied);
      const after = await pushSessionMergedTo(cohost.db, sessionId, mine, 2, { ...mine, matches: [...mine.matches, started(2, "2", ["e", "f", "g", "h"])] });
      expect(after.ok).toBe(false);
      // what they had saved is still there
      expect(((await get(ref(owner.db, `sessions/${sessionId}/data/matches`))).val() as unknown[]).length).toBe(1);
      // the old PIN no longer opens the seat; the new one does, for whoever comes first (a new phone after a cleared browser, say)
      const again = await anonymousPhone();
      expect(await claimCohostSeat(again.db, groupId, uidOf(again), pin)).toBe("wrong-pin");
      expect(await claimCohostSeat(cohost.db, groupId, uidOf(cohost), pin)).toBe("wrong-pin");
      expect(await claimCohostSeat(again.db, groupId, uidOf(again), newPin)).toBe("ok");
    });

    it("only the owner can change the PIN or empty the seat", async () => {
      const { owner, groupId, pin } = await setup();
      const { phone: cohost } = await takeSeat(groupId, pin);
      await expect(removeCohost(cohost.db, groupId)).rejects.toThrow(denied);
      await expect(changeGroupPin(cohost.db, groupId)).rejects.toThrow(denied);
      const next = await changeGroupPin(owner.db, groupId);
      expect(next).not.toBe(pin);
      expect(await readCohost(owner.db, groupId)).toBe(uidOf(cohost)); // the seat is untouched
    });

    it("a second Google user is no member of someone else's group", async () => {
      const { groupId } = await setup();
      const other = await ownerPhone(`stranger-${n}`);
      await expect(get(ref(other.db, `groups/${groupId}/regulars`))).rejects.toThrow(denied);
      await expect(get(ref(other.db, `groups/${groupId}/pin`))).rejects.toThrow(denied);
      await expect(set(ref(other.db, `groups/${groupId}/currentSessionId`), "s123456789")).rejects.toThrow(denied);
    });
  });

  describe("the owner and the cohost running nights together", () => {
    it("both score at the same time: both matches are kept", async () => {
      const { owner, groupId, pin, sessionId, rev } = await setup();
      const { phone: cohost } = await takeSeat(groupId, pin);
      const base = night("Tonight");
      const mineA = { ...base, matches: [started(1, "1", ["a", "b", "c", "d"])] };
      const mineB = { ...base, matches: [started(2, "2", ["e", "f", "g", "h"])] };
      const [ra, rb] = await Promise.all([pushSessionMergedTo(owner.db, sessionId, base, rev, mineA), pushSessionMergedTo(cohost.db, sessionId, base, rev, mineB)]);
      expect(ra.ok && rb.ok).toBe(true);
      const now = (await get(ref(owner.db, `sessions/${sessionId}/data`))).val() as FirebasePayload;
      expect(now.matches.map((m) => m.courtId).sort()).toEqual(["1", "2"]);
      expect(new Set(now.matches.map((m) => m.num)).size).toBe(2);
    });

    it("the owner can write to a night the cohost started, and the cohost to the owner's, but a stranger and a player can't", async () => {
      const { owner, groupId, pin } = await setup();
      const { phone: cohost } = await takeSeat(groupId, pin);
      // the cohost starts a new night: a link of their own, marked as the group's
      const next = "s" + String(Date.now()).slice(-12) + "9" + n;
      const claim = await claimCurrentSession(cohost.db, groupId, (await get(ref(cohost.db, `groups/${groupId}/currentSessionId`))).val(), next);
      expect(claim.won).toBe(true);
      await set(ref(cohost.db, `sessions/${next}/ownerUid`), uidOf(cohost));
      await set(ref(cohost.db, `sessions/${next}/groupId`), groupId);
      links.push({ phone: cohost, id: next });
      const made = await pushSessionMergedTo(cohost.db, next, null, 0, night("The cohost's night"));
      if (!made.ok) throw new Error(made.code);
      const byOwner = await pushSessionMergedTo(owner.db, next, night("The cohost's night"), made.committed.rev, { ...night("The cohost's night"), matches: [started(1, "1", ["a", "b", "c", "d"])] });
      expect(byOwner.ok).toBe(true);
      const player = await anonymousPhone();
      const stranger = await ownerPhone(`stranger-w-${n}`);
      for (const who of [player, stranger]) {
        const refused = await pushSessionMergedTo(who.db, next, night("x"), 5, night("Hijacked"));
        expect(refused.ok).toBe(false);
      }
      expect(((await get(ref(owner.db, `sessions/${next}/data/sessionName`))).val())).toBe("The cohost's night");
    });

    it("both start a new session at the same moment: exactly one is made current, and the other is told which", async () => {
      const { owner, groupId, pin, sessionId } = await setup();
      const { phone: cohost } = await takeSeat(groupId, pin);
      const a = "s" + String(Date.now()).slice(-12) + "1" + n;
      const b = "s" + String(Date.now()).slice(-12) + "2" + n;
      const [ra, rb] = await Promise.all([claimCurrentSession(owner.db, groupId, sessionId, a), claimCurrentSession(cohost.db, groupId, sessionId, b)]);
      expect([ra.won, rb.won].filter(Boolean)).toHaveLength(1);
      const winner = ra.won ? a : b;
      expect((await get(ref(owner.db, `groups/${groupId}/currentSessionId`))).val()).toBe(winner);
      expect(ra.current).toBe(winner);
      expect(rb.current).toBe(winner);
    });

    it("the cohost starts a new night when the owner isn't there: the group follows, and the old night is untouched", async () => {
      const { owner, groupId, pin, sessionId, rev } = await setup();
      const { phone: cohost } = await takeSeat(groupId, pin);
      const next = "s" + String(Date.now()).slice(-12) + "7" + n;
      expect((await claimCurrentSession(cohost.db, groupId, sessionId, next)).won).toBe(true);
      expect((await get(ref(owner.db, `groups/${groupId}/currentSessionId`))).val()).toBe(next);
      // a late start from a phone that still thinks the old night is current changes nothing
      expect((await claimCurrentSession(owner.db, groupId, sessionId, "s" + String(Date.now()).slice(-12) + "8" + n)).won).toBe(false);
      expect((await get(ref(owner.db, `groups/${groupId}/currentSessionId`))).val()).toBe(next);
      const old = (await get(ref(owner.db, `sessions/${sessionId}/data`))).val() as FirebasePayload;
      expect(old.rev).toBe(rev);
    });

    it("one phone is offline, edits, and comes back: its edits merge with what the other did meanwhile", async () => {
      const { owner, groupId, pin, sessionId, rev } = await setup();
      const { phone: cohost } = await takeSeat(groupId, pin);
      const base = night("Tonight");
      goOffline(cohost.db);
      const offline = { ...base, matches: [started(2, "2", ["e", "f", "g", "h"])] };
      // the owner scores meanwhile
      const mineA = { ...base, matches: [started(1, "1", ["a", "b", "c", "d"])] };
      const ra = await pushSessionMergedTo(owner.db, sessionId, base, rev, mineA);
      expect(ra.ok).toBe(true);
      goOnline(cohost.db);
      const rb = await pushSessionMergedTo(cohost.db, sessionId, base, rev, offline);
      expect(rb.ok).toBe(true);
      const now = (await get(ref(owner.db, `sessions/${sessionId}/data`))).val() as FirebasePayload;
      expect(now.matches.map((m) => m.courtId).sort()).toEqual(["1", "2"]);
    }, 30000);

    it("sessions from before groups, with no group on them, work as they did: only their own PIN and owner", async () => {
      const owner = await ownerPhone(`legacy-${++n}`);
      const id = `legacy-${tag}-${n}`;
      await set(ref(owner.db, `sessions/${id}/pin`), "424242");
      await set(ref(owner.db, `sessions/${id}/ownerUid`), uidOf(owner));
      links.push({ phone: owner, id });
      const first = await pushSessionMergedTo(owner.db, id, null, 0, night("Old link"));
      expect(first.ok).toBe(true);
      const player = await anonymousPhone();
      expect((await pushSessionMergedTo(player.db, id, night("Old link"), 1, night("Hijacked"))).ok).toBe(false);
      expect(await readSessionGroup(player.db, id)).toBeNull();
    });
  });
});
