import { type AuthCredential, GoogleAuthProvider, connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";
import { initializeApp } from "firebase/app";
import { connectDatabaseEmulator, get, getDatabase, goOffline, goOnline, ref, remove, set, type Database } from "firebase/database";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteAccount, ensureGroup, findGroup, isGoogleUser, readAccount, signInToExisting, stampSessionGroup, startGoogleSignIn, writeAccountItems } from "./accountFirebase";
import { parseRemoteLibrary, reconcile } from "./accountSync";
import { addPastSession, addRegular, deleteRegular, emptyLibrary, updateRegular, type Library, type PastSession } from "./library";

/**
 * The owner's account on the Firebase emulator: who may read and write the private group, and two phones of one owner
 * syncing it (first sign-in with data on both, offline edits, deletes). Skipped unless EMULATOR_TESTS=1 with the
 * emulators running on the deployed rules; EMULATOR_DB_PORT / EMULATOR_AUTH_PORT change the ports (9000 / 9099).
 */
const run = process.env.EMULATOR_TESTS ? describe : describe.skip;
const DB_PORT = Number(process.env.EMULATOR_DB_PORT ?? 9000);
const AUTH_PORT = Number(process.env.EMULATOR_AUTH_PORT ?? 9099);
const tag = Math.random().toString(36).slice(2, 8);
const NOW = Date.now();

const google = (sub: string): AuthCredential => GoogleAuthProvider.credential(JSON.stringify({ sub: `${sub}-${tag}`, email: `${sub}-${tag}@example.com`, email_verified: true }));

let counter = 0;
function newPhone() {
  const app = initializeApp({ apiKey: "demo-key", projectId: "demo-smashmatch", databaseURL: `http://127.0.0.1:${DB_PORT}?ns=demo-smashmatch-default-rtdb` }, `acct-${tag}-${++counter}`);
  const auth = getAuth(app);
  const db = getDatabase(app);
  connectAuthEmulator(auth, `http://127.0.0.1:${AUTH_PORT}`, { disableWarnings: true });
  connectDatabaseEmulator(db, "127.0.0.1", DB_PORT);
  return { auth, db };
}
type Phone = ReturnType<typeof newPhone>;
const uidOf = (p: Phone) => p.auth.currentUser!.uid;

async function anonymous(): Promise<Phone> {
  const p = newPhone();
  await signInAnonymously(p.auth);
  return p;
}
/** A phone signed in with Google as `sub`: the first phone for that account links it, a later one signs in to it. */
async function owner(sub: string): Promise<Phone> {
  const p = await anonymous();
  const first = await startGoogleSignIn(p.auth, google(sub));
  if (first.status === "already-used") expect(await signInToExisting(p.auth, google(sub))).toBe(true);
  else expect(first.status).toBe("linked");
  expect(isGoogleUser(p.auth.currentUser)).toBe(true);
  return p;
}

const night = (id: string, name = "Night"): PastSession => ({
  id, sessionId: "s-" + id, name, schedule: "", startedAt: NOW, endedAt: NOW + 1000, resultMode: "score", pointsTo: 21, courts: [],
  players: [{ id: "a", name: "Andi", tier: "A", confirmed: true, host: false }],
  matches: [{ id: "m1", num: 1, courtId: "1", status: "completed", t1: ["a", "b"], t2: ["c", "d"], s1: 21, s2: 10, startedAt: NOW, endedAt: null, pointsTo: 21, resultMode: "score", madeBy: "app" }],
  kind: "full", savedFrom: "new", updatedAt: NOW, deletedAt: null,
});
const reg = (l: Library, id: string, name: string, at = NOW, tier: "A" | "B" | "C" | "D" = "B") => addRegular(l, { id, name, tier, tierConfirmed: true }, at);

/** One round of what the app does: read the account, merge it into this phone's library, send what it lacks. */
async function syncRound(p: Phone, groupId: string, local: Library, now: number): Promise<Library> {
  const account = await readAccount(p.db, groupId);
  const out = reconcile(local, parseRemoteLibrary(account.regulars, account.sessions), now);
  await writeAccountItems(p.db, groupId, out.upload, out.remove);
  return out.library;
}
const alive = (l: Library) => l.regulars.filter((r) => r.deletedAt === null);
const accountView = async (p: Phone, groupId: string) => {
  const a = await readAccount(p.db, groupId);
  const parsed = parseRemoteLibrary(a.regulars, a.sessions);
  return { regulars: parsed.regulars, sessions: parsed.sessions };
};

run("the owner's account, on the Firebase emulator", () => {
  const created: { db: Database; uid: string; groupId: string }[] = [];
  const makeGroup = async (p: Phone) => {
    const groupId = await ensureGroup(p.db, uidOf(p));
    created.push({ db: p.db, uid: uidOf(p), groupId });
    return groupId;
  };
  beforeAll(() => undefined);
  afterAll(async () => {
    for (const c of created) await deleteAccount(c.db, c.uid, c.groupId).catch(() => undefined);
  });

  describe("who can read and write the group", () => {
    it("a phone that is only anonymous can't make a group or a pointer to one", async () => {
      const anon = await anonymous();
      await expect(set(ref(anon.db, `groups/gtest${tag}anon/ownerUid`), uidOf(anon))).rejects.toThrow(/permission.denied/i);
      await expect(set(ref(anon.db, `userGroups/${uidOf(anon)}`), `gtest${tag}anon`)).rejects.toThrow(/permission.denied/i);
    });

    it("an owner signed in with Google makes one, and its own pointer is private to it", async () => {
      const o = await owner("own1");
      const gid = await makeGroup(o);
      expect(gid).toMatch(/^g[a-z0-9]{6,40}$/);
      expect(await findGroup(o.db, uidOf(o))).toBe(gid);
      const stranger = await owner("stranger1");
      await expect(get(ref(stranger.db, `userGroups/${uidOf(o)}`))).rejects.toThrow(/permission.denied/i);
    });

    it("linking Google keeps the same user, so a live link already started stays the owner's", async () => {
      const p = await anonymous();
      const before = uidOf(p);
      const link = `acct-link-${tag}`;
      await set(ref(p.db, `sessions/${link}/pin`), "424242");
      await set(ref(p.db, `sessions/${link}/ownerUid`), before);
      expect((await startGoogleSignIn(p.auth, google("keep1"))).status).toBe("linked");
      expect(uidOf(p)).toBe(before);
      // and it can still write that link, and now stamp it as made by its group
      await set(ref(p.db, `sessions/${link}/data`), { rev: 1, players: [], matches: [], courts: [], sessionName: "x" });
      const gid = await makeGroup(p);
      await set(ref(p.db, `sessions/${link}/groupId`), gid); // stamping it as made by its group is allowed (once)
      await remove(ref(p.db, `sessions/${link}/data`)).catch(() => undefined);
    });

    it("nobody else can read the group: not a player with the link, not another Google user, not a signed-out phone", async () => {
      const o = await owner("own2");
      const gid = await makeGroup(o);
      await writeAccountItems(o.db, gid, { regulars: reg(emptyLibrary(), "r1", "Andi").regulars, sessions: [] });
      for (const who of [await anonymous(), await owner("other2")]) {
        await expect(get(ref(who.db, `groups/${gid}`))).rejects.toThrow(/permission.denied/i);
        await expect(get(ref(who.db, `groups/${gid}/regulars`))).rejects.toThrow(/permission.denied/i);
      }
    });

    it("nobody else can write to it or delete it", async () => {
      const o = await owner("own3");
      const gid = await makeGroup(o);
      const other = await owner("other3");
      const item = reg(emptyLibrary(), "r9", "Mallory").regulars[0];
      await expect(writeAccountItems(other.db, gid, { regulars: [item], sessions: [] })).rejects.toThrow(/permission.denied/i);
      await expect(remove(ref(other.db, `groups/${gid}`))).rejects.toThrow(/permission.denied/i);
      await expect(set(ref(other.db, `groups/${gid}/ownerUid`), uidOf(other))).rejects.toThrow(/permission.denied/i);
      const anon = await anonymous();
      await expect(writeAccountItems(anon.db, gid, { regulars: [item], sessions: [] })).rejects.toThrow(/permission.denied/i);
    });

    it("the owner can't hand the group to someone else, or make a group for another user", async () => {
      const o = await owner("own4");
      const gid = await makeGroup(o);
      const other = await owner("other4");
      await expect(set(ref(o.db, `groups/${gid}/ownerUid`), uidOf(other))).rejects.toThrow(/permission.denied/i);
      await expect(set(ref(o.db, `groups/gtest${tag}forother/ownerUid`), uidOf(other))).rejects.toThrow(/permission.denied/i);
    });

    it("an older copy never overwrites a newer one, a newer one does, and an item can be taken out", async () => {
      const o = await owner("own5");
      const gid = await makeGroup(o);
      const newer = updateRegular(reg(emptyLibrary(), "r1", "Andi", NOW + 100), "r1", { name: "Andi W" }, NOW + 200);
      await writeAccountItems(o.db, gid, { regulars: newer.regulars, sessions: [] });
      const stale = reg(emptyLibrary(), "r1", "Andi old", NOW + 50);
      await expect(writeAccountItems(o.db, gid, { regulars: stale.regulars, sessions: [] })).rejects.toThrow(/permission.denied/i);
      expect((await accountView(o, gid)).regulars[0].name).toBe("Andi W");
      const newest = updateRegular(newer, "r1", { name: "Andi Z" }, NOW + 300);
      await writeAccountItems(o.db, gid, { regulars: newest.regulars, sessions: [] });
      expect((await accountView(o, gid)).regulars[0].name).toBe("Andi Z");
      await writeAccountItems(o.db, gid, { regulars: [], sessions: [] }, { regulars: ["r1"], sessions: [] });
      expect((await accountView(o, gid)).regulars).toEqual([]);
    });

    it("a live link can be stamped with its group once, by its owner only", async () => {
      const o = await owner("own6");
      const gid = await makeGroup(o);
      const link = `acct-stamp-${tag}`;
      await set(ref(o.db, `sessions/${link}/pin`), "424242");
      await set(ref(o.db, `sessions/${link}/ownerUid`), uidOf(o));
      const other = await anonymous();
      await expect(set(ref(other.db, `sessions/${link}/groupId`), gid)).rejects.toThrow(/permission.denied/i);
      await set(ref(o.db, `sessions/${link}/groupId`), gid);
      await expect(set(ref(o.db, `sessions/${link}/groupId`), "gsomethingelse1")).rejects.toThrow(/permission.denied/i); // written once
      await stampSessionGroup(o.db, link, gid); // asking again is harmless: it never throws
      // anyone signed in can see which group made a link (that is how the PIN screen knows whose PIN to ask for), but not change it
      expect((await get(ref(other.db, `sessions/${link}/groupId`))).val()).toBe(gid);
      await expect(set(ref(other.db, `sessions/${link}/groupId`), "gsomethingelse2")).rejects.toThrow(/permission.denied/i);
    });

    it("deleting all saved data removes the group and the pointer", async () => {
      const o = await owner("own7");
      const gid = await makeGroup(o);
      await writeAccountItems(o.db, gid, { regulars: reg(emptyLibrary(), "r1", "Andi").regulars, sessions: [] });
      await deleteAccount(o.db, uidOf(o), gid);
      expect(await findGroup(o.db, uidOf(o))).toBeNull();
      expect((await readAccount(o.db, gid)).exists).toBe(false);
    });
  });

  describe("one owner, two phones", () => {
    it("both phones of one Google account are the same user, and end up with the same group, even when they start together", async () => {
      const a = await owner("duo1");
      const b = await owner("duo1");
      expect(uidOf(a)).toBe(uidOf(b));
      const [ga, gb] = await Promise.all([ensureGroup(a.db, uidOf(a)), ensureGroup(b.db, uidOf(b))]);
      created.push({ db: a.db, uid: uidOf(a), groupId: ga });
      expect(ga).toBe(gb);
    });

    it("two calls at once from one phone, and a call after the other phone made the group, all give the group the account really has", async () => {
      const a = await owner("duo1b");
      const b = await owner("duo1b");
      const [first, second] = await Promise.all([ensureGroup(a.db, uidOf(a)), ensureGroup(a.db, uidOf(a))]);
      created.push({ db: a.db, uid: uidOf(a), groupId: first });
      expect(second).toBe(first);
      await deleteAccount(a.db, uidOf(a), first); // this phone now remembers "no group"
      const fromB = await ensureGroup(b.db, uidOf(b));
      created.push({ db: b.db, uid: uidOf(b), groupId: fromB });
      expect(await ensureGroup(a.db, uidOf(a))).toBe(fromB);
      expect(await findGroup(a.db, uidOf(a))).toBe(fromB);
    });

    it("first sign-in with data on both phones: both are merged, with nothing lost and nobody twice", async () => {
      const a = await owner("duo2");
      const b = await owner("duo2");
      const gid = await makeGroup(a);
      // phone A has Andi and one night; phone B has the same Andi under another id, Citra, and another night
      let libA = addPastSession(reg(emptyLibrary(), "ra-andi", "Andi", NOW - 100), night("na", "Night A"));
      let libB = addPastSession(reg(reg(emptyLibrary(), "rb-andi", " andi ", NOW - 50), "rb-citra", "Citra", NOW), night("nb", "Night B"));
      for (let round = 0; round < 3; round++) {
        libA = await syncRound(a, gid, libA, NOW + 1000 + round);
        libB = await syncRound(b, gid, libB, NOW + 2000 + round);
      }
      const acct = await accountView(a, gid);
      for (const l of [libA, libB, { ...emptyLibrary(), ...acct }]) {
        expect(alive(l).map((r) => r.name.trim().toLowerCase()).sort()).toEqual(["andi", "citra"]);
        expect(l.sessions.map((s) => s.id).sort()).toEqual(["na", "nb"]);
      }
      expect(alive(libA).map((r) => r.id).sort()).toEqual(alive(libB).map((r) => r.id).sort());
      expect(alive(libA).some((r) => r.id === "ra-andi")).toBe(true); // the one entered first stays
    });

    it("offline edits on one phone merge with what the other did meanwhile, and a delete stays deleted", async () => {
      const a = await owner("duo3");
      const b = await owner("duo3");
      const gid = await makeGroup(a);
      let libA = reg(reg(reg(emptyLibrary(), "r1", "Andi", NOW), "r2", "Budi", NOW), "r3", "Citra", NOW);
      libA = await syncRound(a, gid, libA, NOW + 10);
      let libB = await syncRound(b, gid, emptyLibrary(), NOW + 11);
      expect(alive(libB)).toHaveLength(3);

      goOffline(b.db);
      libB = updateRegular(libB, "r1", { tier: "A" }, NOW + 100); // B, offline: Andi's tier
      libB = addPastSession(libB, night("nb-off", "Played offline"));
      // A meanwhile: renames Budi, deletes Citra
      libA = updateRegular(libA, "r2", { name: "Budi S" }, NOW + 120);
      libA = deleteRegular(libA, "r3", NOW + 130);
      libA = await syncRound(a, gid, libA, NOW + 140);
      goOnline(b.db);

      libB = await syncRound(b, gid, libB, NOW + 200);
      libA = await syncRound(a, gid, libA, NOW + 210);
      for (const l of [libA, libB]) {
        const byId = Object.fromEntries(l.regulars.map((r) => [r.id, r]));
        expect(byId.r1.tier).toBe("A");
        expect(byId.r2.name).toBe("Budi S");
        expect(byId.r3.deletedAt).toBe(NOW + 130); // B's old copy of Citra didn't bring her back
        expect(l.sessions.map((s) => s.id)).toEqual(["nb-off"]);
      }
      const acct = await accountView(a, gid);
      expect(acct.regulars.find((r) => r.id === "r3")?.deletedAt).toBe(NOW + 130);
      expect(acct.sessions.map((s) => s.id)).toEqual(["nb-off"]);
    }, 30000);
  });
});
