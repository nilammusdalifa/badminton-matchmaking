import { describe, expect, it } from "vitest";
import { calculateCosts, type CostDetails, type CostPerson } from "./costs";
import { formatRp, parseRp } from "./locale";

const details = (o: Partial<CostDetails>): CostDetails => ({
  nightId: "ns1",
  mode: "split",
  court: 0,
  shuttle: 0,
  other: 0,
  price: 0,
  paymentNote: "",
  clearedAt: 0,
  updatedAt: 0,
  ...o,
});
const split = (o: Partial<CostDetails>) => details({ mode: "split", ...o });
const fixed = (price: number) => details({ mode: "fixed", price });

/** n made-up people (Player 1, Player 2, …); `over` changes some of them by position. */
const people = (n: number, over: Record<number, Partial<CostPerson>> = {}): CostPerson[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `r${i + 1}`,
    name: `Player ${i + 1}`,
    included: true,
    custom: null,
    paid: null,
    updatedAt: 0,
    ...over[i],
  }));

describe("calculateCosts", () => {
  it("splits and rounds up to the next 1.000", () => {
    const r = calculateCosts(split({ court: 300000, shuttle: 85000 }), people(12));
    expect([r.total, r.each, r.collected, r.extra]).toEqual([385000, 33000, 396000, 11000]);
  });
  it("takes own amounts off first; Free is an own amount of 0", () => {
    const r = calculateCosts(split({ court: 300000, shuttle: 85000 }), people(12, { 0: { custom: 20000 }, 1: { custom: 0 } }));
    expect([r.each, r.collected, r.extra, r.payerCount]).toEqual([37000, 390000, 5000, 11]);
  });
  it("adds no rounding when it divides evenly", () => {
    const r = calculateCosts(split({ court: 240000 }), people(12));
    expect([r.each, r.extra]).toEqual([20000, 0]);
  });
  it("charges the same price each", () => {
    const r = calculateCosts(fixed(35000), people(12, { 0: { custom: 0 }, 1: { custom: 20000 } }));
    expect([r.total, r.collected, r.extra, r.each]).toEqual([370000, 370000, 0, 35000]);
  });
  it("says so when own amounts are more than the total", () => {
    const r = calculateCosts(split({ court: 50000 }), people(4, { 0: { custom: 60000 } }));
    expect([r.problem, r.each]).toEqual(["custom-over-total", 0]);
    expect(r.rows.map((x) => x.owes)).toEqual([60000, 0, 0, 0]);
    expect(r.extra).toBeGreaterThanOrEqual(0);
  });
  it("says so when nobody is left to share the rest", () => {
    expect(calculateCosts(split({ court: 50000 }), people(1, { 0: { custom: 20000 } })).problem).toBe("nobody-to-split");
  });
  it("keeps someone paid when the amount goes up, and shows what is left", () => {
    const r = calculateCosts(fixed(37000), people(2, { 0: { paid: 33000 } }));
    expect(r.rows[0]).toMatchObject({ owes: 37000, paid: 33000, left: 4000 });
    expect([r.paidCount, r.payerCount, r.left]).toEqual([1, 2, 41000]);
  });
  it("leaves out people who aren't included", () => {
    const r = calculateCosts(fixed(10000), people(3, { 1: { included: false } }));
    expect(r.rows.map((x) => x.id)).toEqual(["r1", "r3"]);
  });
  it("leaves out people who moved to another regular", () => {
    const r = calculateCosts(fixed(10000), people(3, { 1: { moved: true, included: false } }));
    expect(r.rows.map((x) => x.id)).toEqual(["r1", "r3"]);
  });
  it("doesn't count Free people in the progress", () => {
    const r = calculateCosts(fixed(10000), people(3, { 0: { custom: 0 }, 1: { paid: 10000 } }));
    expect([r.paidCount, r.payerCount]).toEqual([1, 2]);
  });
  it("never shows a negative amount left", () => {
    const r = calculateCosts(fixed(10000), people(1, { 0: { paid: 15000 } }));
    expect([r.rows[0].left, r.left]).toEqual([0, 0]);
  });
  it("nobody included gives no rows and no error", () => {
    const r = calculateCosts(split({}), []);
    expect(r.rows).toEqual([]);
    expect(r.problem).toBeNull();
  });
});

describe("rupiah text", () => {
  it.each(["150.000", "Rp150,000", "150 000", "Rp 150.000"])("reads %s as 150000", (t) => expect(parseRp(t)).toBe(150000));
  it("reads nothing as 0", () => expect([parseRp(""), parseRp("Rp"), parseRp("abc")]).toEqual([0, 0, 0]));
  it("stops at Rp 100.000.000", () => expect([parseRp("999999999999"), parseRp("9".repeat(400))]).toEqual([100_000_000, 100_000_000]));
  it("writes rupiah", () => expect([formatRp(0), formatRp(150000), formatRp(1250000)]).toEqual(["Rp 0", "Rp 150.000", "Rp 1.250.000"]));
  it("uses a normal space, not a non-breaking one", () => expect(formatRp(1000)).toBe("Rp 1.000"));
});
