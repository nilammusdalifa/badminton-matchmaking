import { describe, expect, it } from "vitest";
import { memoryStorage } from "../test/memoryStorage";
import type { CostBook, CostDetails, CostPerson } from "./costs";
import { clearCosts, HOST_COSTS_KEY, OWN_COSTS_KEY, parseCostBook, readCosts, writeCosts } from "./costsStorage";

const det = (nightId: string, o: Partial<CostDetails> = {}): CostDetails => ({
  nightId, mode: "split", court: 0, shuttle: 0, other: 0, price: 0, paymentNote: "", clearedAt: 0, updatedAt: 1, ...o,
});
const person = (id: string, o: Partial<CostPerson> = {}): CostPerson => ({ id, name: `Name ${id}`, included: true, custom: null, paid: null, updatedAt: 1, ...o });
const night = (id: string, who: Record<string, Partial<CostPerson>>): CostBook => ({
  [id]: { details: det(id), people: Object.fromEntries(Object.entries(who).map(([pid, o]) => [pid, person(pid, o)])) },
});
const save = (s: ReturnType<typeof memoryStorage>, key: string, book: CostBook) => s.setItem(key, JSON.stringify({ version: 1, nights: book }));

describe("the keys", () => {
  it("are the ones the design names", () => {
    expect([OWN_COSTS_KEY, HOST_COSTS_KEY]).toEqual(["smashmatch.costs.v1", "smashmatch.costs.host.v1"]);
  });
});

describe("readCosts", () => {
  it("opens empty and writable when nothing was saved", () => {
    expect(readCosts(OWN_COSTS_KEY, memoryStorage())).toEqual({ book: {}, writable: true });
  });
  it("reads back what writeCosts saved", () => {
    const s = memoryStorage();
    const book = night("ns1", { r1: { paid: 33000, custom: 0 } });
    expect(writeCosts(OWN_COSTS_KEY, book, [], s)).toBe(true);
    expect(readCosts(OWN_COSTS_KEY, s)).toEqual({ book, writable: true });
  });
  it("a broken save is left alone and the book opens empty", () => {
    const s = memoryStorage();
    s.setItem(OWN_COSTS_KEY, "{not json");
    expect(readCosts(OWN_COSTS_KEY, s)).toEqual({ book: {}, writable: false });
    expect(writeCosts(OWN_COSTS_KEY, night("ns1", { r1: {} }), [], s)).toBe(false);
    expect(s.getItem(OWN_COSTS_KEY)).toBe("{not json");
  });
  it("a save from a newer version is left alone", () => {
    const s = memoryStorage();
    const text = JSON.stringify({ version: 2, nights: night("ns1", { r1: {} }), extra: "from the future" });
    s.setItem(OWN_COSTS_KEY, text);
    expect(readCosts(OWN_COSTS_KEY, s)).toEqual({ book: {}, writable: false });
    expect(writeCosts(OWN_COSTS_KEY, night("ns2", { r2: {} }), [], s)).toBe(false);
    expect(s.getItem(OWN_COSTS_KEY)).toBe(text);
  });
  it("never throws when the storage does", () => {
    const broken = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); }, removeItem: () => { throw new Error("no"); } };
    expect(readCosts(OWN_COSTS_KEY, broken)).toEqual({ book: {}, writable: false });
    expect(writeCosts(OWN_COSTS_KEY, night("ns1", { r1: {} }), [], broken)).toBe(false);
    expect(() => clearCosts(OWN_COSTS_KEY, broken)).not.toThrow();
  });
});

describe("writeCosts", () => {
  it("another tab's tick is kept", () => {
    const s = memoryStorage();
    save(s, OWN_COSTS_KEY, night("ns1", { r1: { paid: 33000, updatedAt: 20 }, r2: {} }));
    // this tab never heard of r1's tick and marks r2
    const mine = night("ns1", { r1: {}, r2: { paid: 33000, updatedAt: 21 } });
    expect(writeCosts(OWN_COSTS_KEY, mine, [], s)).toBe(true);
    const { book } = readCosts(OWN_COSTS_KEY, s);
    expect([book.ns1.people.r1.paid, book.ns1.people.r2.paid]).toEqual([33000, 33000]);
  });
  it("a dropped night doesn't come back from disk", () => {
    const s = memoryStorage();
    save(s, OWN_COSTS_KEY, { ...night("ns1", { r1: {} }), ...night("ns2", { r2: {} }) });
    expect(writeCosts(OWN_COSTS_KEY, night("ns1", { r1: {} }), ["ns2"], s)).toBe(true);
    expect(Object.keys(readCosts(OWN_COSTS_KEY, s).book)).toEqual(["ns1"]);
  });
  it("gives false and leaves the old text when the phone can't save", () => {
    const s = memoryStorage();
    save(s, OWN_COSTS_KEY, night("ns1", { r1: {} }));
    const before = s.getItem(OWN_COSTS_KEY);
    const full = { getItem: s.getItem, removeItem: s.removeItem, setItem: () => { throw new Error("quota"); } };
    expect(writeCosts(OWN_COSTS_KEY, night("ns2", { r2: {} }), [], full)).toBe(false);
    expect(s.getItem(OWN_COSTS_KEY)).toBe(before);
  });
  it("writes only the key it was given", () => {
    const s = memoryStorage();
    writeCosts(HOST_COSTS_KEY, night("ns1", { r1: {} }), [], s);
    expect(s.getItem(OWN_COSTS_KEY)).toBeNull();
    expect(s.getItem(HOST_COSTS_KEY)).not.toBeNull();
  });
});

describe("clearCosts", () => {
  it("removes the key and leaves the other", () => {
    const s = memoryStorage();
    writeCosts(OWN_COSTS_KEY, night("ns1", { r1: {} }), [], s);
    writeCosts(HOST_COSTS_KEY, night("ns2", { r2: {} }), [], s);
    clearCosts(HOST_COSTS_KEY, s);
    expect(s.getItem(HOST_COSTS_KEY)).toBeNull();
    expect(s.getItem(OWN_COSTS_KEY)).not.toBeNull();
  });
});

describe("parseCostBook", () => {
  it("reads a missing own amount or paid as null", () => {
    const book = parseCostBook({ ns1: { details: { nightId: "ns1", updatedAt: 5 }, people: { r1: { id: "r1", name: "Ari", included: true, updatedAt: 5 } } } });
    expect(book.ns1.people.r1).toEqual({ id: "r1", name: "Ari", included: true, custom: null, paid: null, updatedAt: 5 });
    expect(book.ns1.details).toMatchObject({ mode: "split", court: 0, price: 0, paymentNote: "", clearedAt: 0, updatedAt: 5 });
  });
  it("keeps 0 as Free and moved people as moved", () => {
    const book = parseCostBook({ ns1: { details: { nightId: "ns1", updatedAt: 5 }, people: { r1: { id: "r1", name: "Ari", included: false, custom: 0, moved: true, updatedAt: 5 } } } });
    expect(book.ns1.people.r1).toMatchObject({ custom: 0, moved: true });
  });
  it("leaves out what doesn't look right", () => {
    const book = parseCostBook({
      ns1: { details: { nightId: "ns1", updatedAt: 5, court: "lots" }, people: { ok: { id: "ok", name: "Ari", included: true, updatedAt: 5 }, noName: { id: "x", included: true, updatedAt: 5 }, junk: 7 } },
      junk: "text",
      also: null,
    });
    expect(Object.keys(book)).toEqual(["ns1"]);
    expect(Object.keys(book.ns1.people)).toEqual(["ok"]);
    expect(book.ns1.details.court).toBe(0);
  });
  it("gives an empty book for anything that isn't one", () => {
    expect([parseCostBook(null), parseCostBook("x"), parseCostBook([1])]).toEqual([{}, {}, {}]);
  });
  it("gives a night with people but no details blank details that lose to any real copy", () => {
    const book = parseCostBook({ ns1: { people: { r1: { id: "r1", name: "Ari", included: true, updatedAt: 5 } } } });
    expect(book.ns1.details).toMatchObject({ nightId: "ns1", updatedAt: 0, court: 0 });
  });
});
