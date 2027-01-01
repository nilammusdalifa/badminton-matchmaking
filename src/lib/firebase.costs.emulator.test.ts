import { get, ref, set } from "firebase/database";
import { afterAll, describe, expect, it } from "vitest";
import { deleteAccount, ensureGroup } from "./accountFirebase";
import type { CostBook, CostChanges, CostDetails, CostPerson } from "./costs";
import { subscribeCosts, writeCostChanges } from "./costsFirebase";
import { claimCohostSeat, removeCohost } from "./groupAccess";
import { anonymousPhone, ownerPhone, type Phone, uidOf } from "../test/emulator";

/**
 * A night's costs in the group's private place, on the Firebase emulator with the rules in this repo: who may read and
 * save them, that an older copy is refused, and that two phones ticking different people keep both ticks. Skipped unless
 * EMULATOR_TESTS=1 (EMULATOR_DB_PORT / EMULATOR_AUTH_PORT).
 */
const run = process.env.EMULATOR_TESTS ? describe : describe.skip;
const denied = /permission.denied/i;
let n = 0;

const det = (nightId: string, o: Partial<CostDetails> = {}): CostDetails => ({
  nightId, mode: "split", court: 300000, shuttle: 85000, other: 0, price: 0, paymentNote: "Bank 123", clearedAt: 0, updatedAt: 10, ...o,
});
const person = (id: string, o: Partial<CostPerson> = {}): CostPerson => ({ id, name: `Name ${id}`, included: true, custom: null, paid: null, updatedAt: 10, ...o });
const changes = (o: Partial<CostChanges> = {}): CostChanges => ({ details: [], people: [], removeNights: [], removePeople: [], ...o });
const withPeople = (nightId: string, people: CostPerson[], d: Partial<CostDetails> = {}) => changes({ details: [det(nightId, d)], people: people.map((p) => ({ nightId, person: p })) });

function read(phone: Phone, groupId: string): Promise<CostBook> {
  return new Promise((resolve, reject) => {
    const stop = subscribeCosts(phone.db, groupId, (book) => (stop(), resolve(book)), (code) => (stop(), reject(new Error(code))));
  });
}

run("costs in the group's private place, on the Firebase emulator", () => {
  const cleanup: { phone: Phone; groupId: string }[] = [];
  afterAll(async () => {
    for (const c of cleanup) await deleteAccount(c.phone.db, uidOf(c.phone), c.groupId).catch(() => undefined);
  });

  async function ownerWithGroup() {
    const owner = await ownerPhone(`costs-own-${++n}`);
    const groupId = await ensureGroup(owner.db, uidOf(owner));
    cleanup.push({ phone: owner, groupId });
    const pin = (await get(ref(owner.db, `groups/${groupId}/pin`))).val() as string;
    return { owner, groupId, pin };
  }
  async function seatedHost(groupId: string, pin: string) {
    const host = await anonymousPhone();
    expect(await claimCohostSeat(host.db, groupId, uidOf(host), pin)).toBe("ok");
    return host;
  }
  const costsPath = (groupId: string, rest = "") => `groups/${groupId}/costs${rest}`;

  it("the owner and the seated host can read and save", async () => {
    const { owner, groupId, pin } = await ownerWithGroup();
    const host = await seatedHost(groupId, pin);
    await writeCostChanges(owner.db, groupId, withPeople("ns1", [person("r1", { paid: 33000 })]));
    await writeCostChanges(host.db, groupId, withPeople("ns2", [person("r2")], { court: 240000 }));
    for (const phone of [owner, host]) {
      const book = await read(phone, groupId);
      expect(book.ns1.people.r1.paid).toBe(33000);
      expect(book.ns1.details).toMatchObject({ court: 300000, paymentNote: "Bank 123" });
      expect(book.ns2.details.court).toBe(240000);
    }
  });

  it("a player, another Google user and a removed host are refused, for the whole node, one night and one person, reading and saving", async () => {
    const { owner, groupId, pin } = await ownerWithGroup();
    const host = await seatedHost(groupId, pin);
    await writeCostChanges(owner.db, groupId, withPeople("ns1", [person("r1")]));
    await writeCostChanges(host.db, groupId, withPeople("ns1", [person("r1", { paid: 1000, updatedAt: 11 })]));
    await removeCohost(owner.db, groupId);
    const player = await anonymousPhone();
    const stranger = await ownerPhone(`costs-other-${++n}`);
    cleanup.push({ phone: stranger, groupId: (await get(ref(stranger.db, `userGroups/${uidOf(stranger)}`))).val() as string });
    for (const who of [player, stranger, host]) {
      for (const path of [costsPath(groupId), costsPath(groupId, "/ns1"), costsPath(groupId, "/ns1/people/r1"), costsPath(groupId, "/ns1/details")]) {
        await expect(get(ref(who.db, path))).rejects.toThrow(denied);
      }
      await expect(set(ref(who.db, costsPath(groupId, "/ns1/people/r1")), { id: "r1", name: "Hacked", included: true, updatedAt: 99 })).rejects.toThrow(denied);
      await expect(set(ref(who.db, costsPath(groupId, "/ns1/details")), { nightId: "ns1", updatedAt: 99 })).rejects.toThrow(denied);
      await expect(set(ref(who.db, costsPath(groupId, "/ns3")), null)).rejects.toThrow(denied);
      await expect(writeCostChanges(who.db, groupId, withPeople("ns1", [person("r1", { updatedAt: 99 })]))).rejects.toThrow(denied);
      await expect(set(ref(who.db, costsPath(groupId)), null)).rejects.toThrow(denied);
    }
    // nothing of it changed
    expect((await read(owner, groupId)).ns1.people.r1).toMatchObject({ name: "Name r1", paid: 1000 });
  });

  it("an older copy is refused, a newer or equal one is taken", async () => {
    const { owner, groupId } = await ownerWithGroup();
    await writeCostChanges(owner.db, groupId, withPeople("ns1", [person("r1", { paid: 33000, updatedAt: 20 })], { updatedAt: 20 }));
    await expect(writeCostChanges(owner.db, groupId, withPeople("ns1", [person("r1", { paid: null, updatedAt: 15 })], { updatedAt: 20 }))).rejects.toThrow(denied);
    await expect(writeCostChanges(owner.db, groupId, changes({ details: [det("ns1", { court: 1, updatedAt: 15 })] }))).rejects.toThrow(denied);
    await writeCostChanges(owner.db, groupId, withPeople("ns1", [person("r1", { paid: 37000, updatedAt: 20 })], { court: 400000, updatedAt: 21 }));
    const book = await read(owner, groupId);
    expect([book.ns1.people.r1.paid, book.ns1.details.court]).toEqual([37000, 400000]);
  });

  it("only what belongs is accepted: no other fields under a night, no person without a name", async () => {
    const { owner, groupId } = await ownerWithGroup();
    await expect(set(ref(owner.db, costsPath(groupId, "/ns1/secret")), "x")).rejects.toThrow(denied);
    await expect(set(ref(owner.db, costsPath(groupId, "/ns1/people/r1")), { id: "r1", updatedAt: 1 })).rejects.toThrow(denied);
    await expect(set(ref(owner.db, costsPath(groupId, "/ns1/details")), { nightId: "ns1" })).rejects.toThrow(denied);
  });

  it("two phones tick different people at once: both paid values are there", async () => {
    const { owner, groupId, pin } = await ownerWithGroup();
    const host = await seatedHost(groupId, pin);
    await writeCostChanges(owner.db, groupId, withPeople("ns1", [person("r1"), person("r2")]));
    await Promise.all([
      writeCostChanges(owner.db, groupId, changes({ people: [{ nightId: "ns1", person: person("r1", { paid: 33000, updatedAt: 20 }) }] })),
      writeCostChanges(host.db, groupId, changes({ people: [{ nightId: "ns1", person: person("r2", { paid: 33000, updatedAt: 21 }) }] })),
    ]);
    for (const phone of [owner, host]) {
      const { ns1 } = await read(phone, groupId);
      expect([ns1.people.r1.paid, ns1.people.r2.paid]).toEqual([33000, 33000]);
    }
  });

  it("a night and a person can be removed", async () => {
    const { owner, groupId } = await ownerWithGroup();
    await writeCostChanges(owner.db, groupId, { ...withPeople("ns1", [person("r1"), person("r2")]), removeNights: [], removePeople: [] });
    await writeCostChanges(owner.db, groupId, withPeople("ns2", [person("r3")]));
    await writeCostChanges(owner.db, groupId, changes({ removePeople: [{ nightId: "ns1", id: "r2" }], removeNights: ["ns2"] }));
    const book = await read(owner, groupId);
    expect(Object.keys(book)).toEqual(["ns1"]);
    expect(Object.keys(book.ns1.people)).toEqual(["r1"]);
  });

  it("sends more than 12 changes across several writes", async () => {
    const { owner, groupId } = await ownerWithGroup();
    const people = Array.from({ length: 30 }, (_, i) => person(`r${i}`, { paid: 1000 + i }));
    await writeCostChanges(owner.db, groupId, withPeople("ns1", people));
    expect(Object.keys((await read(owner, groupId)).ns1.people)).toHaveLength(30);
  });

  it("people and nights with odd ids are kept and read back by their own id", async () => {
    const { owner, groupId } = await ownerWithGroup();
    await writeCostChanges(owner.db, groupId, withPeople("n.s/1", [person("r.1/x")]));
    const book = await read(owner, groupId);
    expect(Object.values(book).map((night) => night.details.nightId)).toEqual(["n.s/1"]);
    expect(Object.values(Object.values(book)[0].people).map((p) => p.id)).toEqual(["r.1/x"]);
  });

  it("deleteAccount removes the costs", async () => {
    const { owner, groupId } = await ownerWithGroup();
    await writeCostChanges(owner.db, groupId, withPeople("ns1", [person("r1")]));
    await deleteAccount(owner.db, uidOf(owner), groupId);
    // the group's owner mark is written again, only to look at what the group has left
    await set(ref(owner.db, `groups/${groupId}/ownerUid`), uidOf(owner));
    expect((await get(ref(owner.db, costsPath(groupId)))).exists()).toBe(false);
  });
});
