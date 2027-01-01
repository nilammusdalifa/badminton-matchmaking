import { describe, expect, it } from "vitest";
import {
  applyRegularMerges,
  blankDetails,
  mergeCostBooks,
  moveNightCosts,
  nightPeople,
  reconcileCosts,
  type CostBook,
  type CostDetails,
  type CostPerson,
} from "./costs";
import type { Regular } from "./library";

const det = (nightId: string, o: Partial<CostDetails> = {}): CostDetails => ({
  nightId,
  mode: "split",
  court: 0,
  shuttle: 0,
  other: 0,
  price: 0,
  paymentNote: "",
  clearedAt: 0,
  updatedAt: 1,
  ...o,
});
const person = (id: string, o: Partial<CostPerson> = {}): CostPerson => ({
  id,
  name: `Name ${id}`,
  included: true,
  custom: null,
  paid: null,
  updatedAt: 1,
  ...o,
});
/** A book with one night and the given people (by id, with changes). */
const night = (id: string, who: Record<string, Partial<CostPerson>>, d: Partial<CostDetails> = {}): CostBook => ({
  [id]: { details: det(id, d), people: Object.fromEntries(Object.entries(who).map(([pid, o]) => [pid, person(pid, o)])) },
});
/** The same book with one person's paid mark set at a time. */
const tick = (book: CostBook, id: string, paid: number, at: number): CostBook => {
  const nightId = Object.keys(book)[0];
  const n = book[nightId];
  return { ...book, [nightId]: { ...n, people: { ...n.people, [id]: { ...n.people[id], paid, updatedAt: at } } } };
};
const regular = (id: string, o: Partial<Regular> = {}): Regular => ({
  id,
  name: `Name ${id}`,
  tier: "B",
  tierConfirmed: true,
  isHost: false,
  inRankings: true,
  lastPlayedAt: null,
  nightsPlayed: 0,
  archived: false,
  createdAt: 0,
  updatedAt: 0,
  deletedAt: null,
  ...o,
});

describe("blankDetails", () => {
  it("starts with nothing on an empty book", () => {
    expect(blankDetails("ns1", {})).toEqual(det("ns1", { updatedAt: 0 }));
  });
  it("copies the way of charging, the price and the payment note from the newest night", () => {
    const book: CostBook = {
      ...night("old", {}, { mode: "split", price: 10000, paymentNote: "Old bank", updatedAt: 5, court: 99000 }),
      ...night("new", {}, { mode: "fixed", price: 35000, paymentNote: "Bank 123", updatedAt: 9, court: 77000 }),
    };
    expect(blankDetails("ns2", book)).toEqual(
      det("ns2", { mode: "fixed", price: 35000, paymentNote: "Bank 123", court: 0, shuttle: 0, other: 0, updatedAt: 0, clearedAt: 0 }),
    );
  });
  it("still gives the payment note after an erase", () => {
    const book = night("ns1", { r1: {} }, { mode: "fixed", price: 35000, paymentNote: "Bank 123", court: 50000, updatedAt: 5 });
    const erased = moveNightCosts(book, "ns1", "nerased", 50);
    expect(blankDetails("ns1", erased)).toMatchObject({ mode: "fixed", price: 35000, paymentNote: "Bank 123", court: 0 });
  });
});

describe("nightPeople", () => {
  const played = (t1: string[], t2: string[], status = "completed") => ({ status, t1, t2 });
  it("includes someone whose only match wasn't counted", () => {
    const { people } = nightPeople({ id: "ns1", players: [{ id: "r1", name: "Ari" }], matches: [played(["r1", "r2"], ["r3", "r4"])] });
    expect(people.find((p) => p.id === "r1")).toMatchObject({ included: true, custom: null, paid: null, updatedAt: 0, name: "Ari" });
  });
  it("leaves out someone who never played, but lets them be added", () => {
    const { people, canAdd } = nightPeople({ id: "ns1", players: [{ id: "r9", name: "Dodi" }], matches: [] });
    expect([people, canAdd]).toEqual([[], [{ id: "r9", name: "Dodi" }]]);
  });
  it("ignores matches that weren't finished", () => {
    const { people } = nightPeople({ id: "ns1", players: [{ id: "r1", name: "Ari" }], matches: [played(["r1"], ["r2"], "playing")] });
    expect(people).toEqual([]);
  });
  it("keeps what was saved, takes names from the night, and keeps saved people who didn't play", () => {
    const saved = night("ns1", { r1: { name: "Old name", paid: 33000, custom: 20000 }, r7: { name: "Gone" } }).ns1;
    const { people } = nightPeople({ id: "ns1", players: [{ id: "r1", name: "Ari" }], matches: [played(["r1"], ["r2"])] }, saved);
    expect(people.find((p) => p.id === "r1")).toMatchObject({ name: "Ari", paid: 33000, custom: 20000 });
    expect(people.map((p) => p.id)).toContain("r7");
  });
  it("adds someone who plays after the costs were saved", () => {
    const saved = night("ns1", { r1: {} }).ns1;
    const { people } = nightPeople(
      { id: "ns1", players: [{ id: "r1", name: "Ari" }, { id: "r2", name: "Budi" }], matches: [played(["r1"], ["r2"])] },
      saved,
    );
    expect(people.map((p) => p.id).sort()).toEqual(["r1", "r2"]);
  });
  it("doesn't bring back someone who was removed", () => {
    const saved = night("ns1", { r1: { included: false } }).ns1;
    const { people, canAdd } = nightPeople({ id: "ns1", players: [{ id: "r1", name: "Ari" }], matches: [played(["r1"], ["r2"])] }, saved);
    expect(people.find((p) => p.id === "r1")?.included).toBe(false);
    expect(canAdd).toEqual([{ id: "r1", name: "Ari" }]);
  });
  it("doesn't offer someone who moved to another regular", () => {
    const saved = night("ns1", { r1: { included: false, moved: true } }).ns1;
    const { canAdd } = nightPeople({ id: "ns1", players: [{ id: "r1", name: "Ari" }], matches: [] }, saved);
    expect(canAdd).toEqual([]);
  });
});

describe("mergeCostBooks", () => {
  it("keeps both ticks when two phones mark different people", () => {
    const base = night("ns1", { r1: {}, r2: {} });
    const mine = tick(base, "r1", 33000, 20), theirs = tick(base, "r2", 33000, 21);
    const ab = mergeCostBooks(mine, theirs), ba = mergeCostBooks(theirs, mine);
    expect(ab).toEqual(ba);
    expect([ab.ns1.people.r1.paid, ab.ns1.people.r2.paid]).toEqual([33000, 33000]);
  });
  it("an old phone can't bring erased costs back", () => {
    const before = tick(night("ns1", { r1: {} }), "r1", 33000, 10);
    const after = moveNightCosts(before, "ns1", "nerased", 50);
    const merged = mergeCostBooks(after, before);
    expect(merged.ns1.people).toEqual({});
    expect(merged.nerased.people.r1.paid).toBe(33000);
  });
  it("a line made in the same moment as the erase belongs to the night that was erased", () => {
    const before = tick(night("ns1", { r1: {} }), "r1", 33000, 50);
    const after = moveNightCosts(before, "ns1", "nerased", 50);
    expect(mergeCostBooks(after, before).ns1.people).toEqual({});
    expect(mergeCostBooks(before, after).ns1.people).toEqual({});
  });
  it("old details made in the same moment as the erase don't win over the erase", () => {
    const before = night("ns1", { r1: {} }, { court: 100000, updatedAt: 50 });
    const after = moveNightCosts(before, "ns1", "nerased", 50);
    expect(mergeCostBooks(after, before).ns1.details.court).toBe(0);
    expect(mergeCostBooks(before, after).ns1.details.court).toBe(0);
  });
  it("an erase is newer than edits that were stamped ahead of the clock in a quick run", () => {
    const before = tick(night("ns1", { r1: {} }, { court: 100000, updatedAt: 100 }), "r1", 33000, 102);
    const after = moveNightCosts(before, "ns1", null, 50); // the clock says 50, the edits say 100 and 102
    expect(after.ns1.details.clearedAt).toBeGreaterThan(102);
    expect(mergeCostBooks(after, before).ns1.details.court).toBe(0);
    expect(mergeCostBooks(before, after).ns1.people).toEqual({});
  });
  it("a line made after the erase stays", () => {
    const after = moveNightCosts(tick(night("ns1", { r1: {} }), "r1", 33000, 40), "ns1", "nerased", 50);
    const again = { ...after, ns1: { ...after.ns1, people: { r2: person("r2", { paid: 1000, updatedAt: 51 }) } } };
    expect(Object.keys(mergeCostBooks(after, again).ns1.people)).toEqual(["r2"]);
  });
  it("takes the newest copy of the same person", () => {
    const a = tick(night("ns1", { r1: {} }), "r1", 10000, 5);
    const b = tick(night("ns1", { r1: {} }), "r1", 20000, 9);
    expect(mergeCostBooks(a, b).ns1.people.r1.paid).toBe(20000);
  });
  it("takes the newest details", () => {
    const a = night("ns1", {}, { court: 100000, updatedAt: 5 });
    const b = night("ns1", {}, { court: 200000, updatedAt: 9 });
    expect(mergeCostBooks(a, b).ns1.details.court).toBe(200000);
  });
  it("both phones choose the same copy when the times are equal", () => {
    const a = night("ns1", { r1: { paid: 1000, updatedAt: 7 } }, { court: 100000, updatedAt: 7 });
    const b = night("ns1", { r1: { paid: 2000, updatedAt: 7 } }, { court: 200000, updatedAt: 7 });
    expect(mergeCostBooks(a, b)).toEqual(mergeCostBooks(b, a));
  });
  it("keeps a night only one phone has", () => {
    const merged = mergeCostBooks(night("ns1", { r1: {} }), night("ns2", { r2: {} }));
    expect(Object.keys(merged).sort()).toEqual(["ns1", "ns2"]);
  });
  it("keeps the larger clearedAt", () => {
    const a = night("ns1", {}, { clearedAt: 30, updatedAt: 30 });
    const b = night("ns1", {}, { clearedAt: 0, updatedAt: 40 });
    expect(mergeCostBooks(a, b).ns1.details.clearedAt).toBe(30);
    expect(mergeCostBooks(b, a).ns1.details.clearedAt).toBe(30);
  });
  it("merging with itself changes nothing", () => {
    const a = tick(night("ns1", { r1: {}, r2: {} }), "r1", 1000, 4);
    expect(mergeCostBooks(a, a)).toEqual(a);
  });
});

describe("moveNightCosts", () => {
  const book = night("ns1", { r1: { paid: 33000 } }, { mode: "fixed", price: 35000, paymentNote: "Bank 123", court: 50000, updatedAt: 5 });
  it("gives the details and people to the new id", () => {
    const moved = moveNightCosts(book, "ns1", "nerased", 50);
    expect(moved.nerased.details).toMatchObject({ nightId: "nerased", court: 50000, paymentNote: "Bank 123" });
    expect(moved.nerased.people.r1.paid).toBe(33000);
  });
  it("leaves the old id empty but keeping how it was charged, and marks it cleared", () => {
    const moved = moveNightCosts(book, "ns1", "nerased", 50);
    expect(moved.ns1.people).toEqual({});
    expect(moved.ns1.details).toMatchObject({ mode: "fixed", price: 35000, paymentNote: "Bank 123", court: 0, shuttle: 0, other: 0, clearedAt: 50, updatedAt: 50 });
  });
  it("with no new id, only clears", () => {
    const moved = moveNightCosts(book, "ns1", null, 50);
    expect(Object.keys(moved)).toEqual(["ns1"]);
    expect(moved.ns1.people).toEqual({});
    expect(moved.ns1.details).toMatchObject({ court: 0, clearedAt: 50, updatedAt: 50, paymentNote: "Bank 123" });
  });
  it("does nothing when moving a night onto itself", () => {
    expect(moveNightCosts(book, "ns1", "ns1", 50)).toBe(book);
  });
  it("a night this phone has no costs for is still marked cleared, so another phone's old costs can't land in the next night", () => {
    const moved = moveNightCosts({}, "ns1", "nerased", 50);
    expect(moved.ns1.people).toEqual({});
    expect(moved.ns1.details).toMatchObject({ nightId: "ns1", court: 0, clearedAt: 50, updatedAt: 50 });
    expect(moved.nerased).toBeUndefined();
    // the host's phone comes back with last night's costs and a tick, stamped before the clear
    const late = night("ns1", { r1: { paid: 33000, updatedAt: 40 } }, { court: 300000, updatedAt: 40 });
    const joined = mergeCostBooks(moved, late);
    expect(joined.ns1.people).toEqual({});
    expect(joined.ns1.details.court).toBe(0);
  });
  it("doesn't change the book it was given", () => {
    const copy = JSON.parse(JSON.stringify(book));
    moveNightCosts(book, "ns1", "nerased", 50);
    expect(book).toEqual(copy);
  });
});

describe("applyRegularMerges", () => {
  it("joins two merged regulars once, however often it runs", () => {
    const book = tick(tick(night("ns1", { r1: {}, r2: {} }), "r1", 33000, 5), "r2", 33000, 6);
    const once = applyRegularMerges(book, [regular("r1"), regular("r2", { mergedInto: "r1" })], 50);
    expect(once.ns1.people.r1.paid).toBe(66000);
    expect(once.ns1.people.r2).toMatchObject({ moved: true, paid: null });
    expect(applyRegularMerges(once, [regular("r1"), regular("r2", { mergedInto: "r1" })], 60)).toBe(once);
  });
  it("is included if either was, has its own amount or else the other's", () => {
    const book = night("ns1", { r1: { included: false, custom: null }, r2: { included: true, custom: 20000 } });
    const merged = applyRegularMerges(book, [regular("r1"), regular("r2", { mergedInto: "r1" })], 50);
    expect(merged.ns1.people.r1).toMatchObject({ included: true, custom: 20000, paid: null });
    const own = night("ns1", { r1: { custom: 0 }, r2: { custom: 20000 } });
    expect(applyRegularMerges(own, [regular("r1"), regular("r2", { mergedInto: "r1" })], 50).ns1.people.r1.custom).toBe(0);
  });
  it("follows a chain of merges to the end", () => {
    const book = night("ns1", { r1: { paid: 1000 }, r2: { paid: 2000 }, r3: { paid: 4000 } });
    const regs = [regular("r1"), regular("r2", { mergedInto: "r1" }), regular("r3", { mergedInto: "r2" })];
    const merged = applyRegularMerges(book, regs, 50);
    expect(merged.ns1.people.r1.paid).toBe(7000);
    expect([merged.ns1.people.r2.moved, merged.ns1.people.r3.moved]).toEqual([true, true]);
  });
  it("creates the kept person when they weren't on the night", () => {
    const book = night("ns1", { r2: { paid: 2000 } });
    const merged = applyRegularMerges(book, [regular("r1", { name: "Ari" }), regular("r2", { mergedInto: "r1" })], 50);
    expect(merged.ns1.people.r1).toMatchObject({ name: "Ari", included: true, paid: 2000 });
  });
  it("stops on a loop instead of running for ever", () => {
    const book = night("ns1", { r1: { paid: 1000 }, r2: { paid: 2000 } });
    const regs = [regular("r1", { mergedInto: "r2" }), regular("r2", { mergedInto: "r1" })];
    expect(applyRegularMerges(book, regs, 50)).toBe(book);
  });
  it("gives back the same object when there is nothing to do", () => {
    const book = night("ns1", { r1: { paid: 1000 } });
    expect(applyRegularMerges(book, [regular("r1")], 50)).toBe(book);
  });
});

describe("reconcileCosts", () => {
  it("merges the phone and the account, and says what the account is missing", () => {
    const local = tick(night("ns1", { r1: {}, r2: {} }), "r1", 33000, 20);
    const remote = tick(night("ns1", { r1: {}, r2: {} }), "r2", 33000, 21);
    const { book, changes } = reconcileCosts(local, remote, []);
    expect([book.ns1.people.r1.paid, book.ns1.people.r2.paid]).toEqual([33000, 33000]);
    expect(changes.people).toEqual([{ nightId: "ns1", person: book.ns1.people.r1 }]);
    expect(changes.details).toEqual([]);
  });
  it("sends a night the account doesn't have", () => {
    const local = night("ns1", { r1: {} });
    const { changes } = reconcileCosts(local, {}, []);
    expect(changes.details.map((d) => d.nightId)).toEqual(["ns1"]);
    expect(changes.people.map((p) => p.person.id)).toEqual(["r1"]);
  });
  it("removes people the account still has but a clear has dropped", () => {
    const before = tick(night("ns1", { r1: {} }), "r1", 33000, 10);
    const after = moveNightCosts(before, "ns1", "nerased", 50);
    const { book, changes } = reconcileCosts(after, before, []);
    expect(book.ns1.people).toEqual({});
    expect(changes.removePeople).toEqual([{ nightId: "ns1", id: "r1" }]);
    expect(changes.people.map((p) => p.nightId)).toEqual(["nerased"]);
  });
  it("drops nights and removes them from the account", () => {
    const local = { ...night("ns1", { r1: {} }), ...night("ns2", { r2: {} }) };
    const { book, changes } = reconcileCosts(local, local, ["ns2", "nope"]);
    expect(Object.keys(book)).toEqual(["ns1"]);
    expect(changes.removeNights).toEqual(["ns2"]);
  });
  it("run again on its own result returns no changes", () => {
    const local = tick(night("ns1", { r1: {}, r2: {} }), "r1", 33000, 20);
    const remote = tick(night("ns1", { r1: {}, r2: {} }), "r2", 33000, 21);
    const first = reconcileCosts(local, remote, []);
    const again = reconcileCosts(first.book, first.book, []);
    expect(again.changes).toEqual({ details: [], people: [], removeNights: [], removePeople: [] });
    expect(again.book).toEqual(first.book);
  });
});
