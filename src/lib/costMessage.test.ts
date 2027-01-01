import { describe, expect, it } from "vitest";
import { buildCostMessage } from "./costMessage";
import type { CostResult, CostRow } from "./costs";

const row = (id: string, name: string, owes: number, paid: number | null = null, custom: number | null = null): CostRow => ({ id, name, custom, owes, paid, left: Math.max(0, owes - (paid ?? 0)) });
const result = (rows: CostRow[], total = 385000): CostResult => ({
  total,
  each: 33000,
  collected: rows.reduce((s, r) => s + r.owes, 0),
  extra: 0,
  rows,
  paidCount: rows.filter((r) => r.owes > 0 && r.paid !== null).length,
  payerCount: rows.filter((r) => r.owes > 0).length,
  left: rows.reduce((s, r) => s + r.left, 0),
  problem: null,
});
const base = { name: "Rabu Go Badmin", dateLabel: "Wed, 30 Dec 2026" };

describe("buildCostMessage", () => {
  it("writes the whole message", () => {
    const r = result([row("1", "Ari", 33000, 33000), row("2", "Ayu", 33000), row("3", "Dewi", 0, null, 0)]);
    expect(buildCostMessage({ ...base, result: r, paymentNote: "Bank 123" })).toBe(
      ["*Rabu Go Badmin* · Wed, 30 Dec 2026", "Total: Rp 385.000", "", "1. Ari: Rp 33.000 (paid)", "2. Ayu: Rp 33.000", "3. Dewi: free", "", "Still to pay: Ayu", "", "Pay to:", "Bank 123"].join("\n"),
    );
  });

  it("leaves out both endings when everyone has paid and there is no payment note", () => {
    const r = result([row("1", "Ari", 33000, 33000), row("2", "Ayu", 33000, 33000)], 66000);
    expect(buildCostMessage({ ...base, result: r, paymentNote: "" })).toBe(["*Rabu Go Badmin* · Wed, 30 Dec 2026", "Total: Rp 66.000", "", "1. Ari: Rp 33.000 (paid)", "2. Ayu: Rp 33.000 (paid)"].join("\n"));
  });

  it("someone who paid but owes more says what is left, and stays in 'Still to pay'", () => {
    const r = result([row("1", "Ari", 37000, 33000), row("2", "Ayu", 37000, 37000)], 74000);
    const text = buildCostMessage({ ...base, result: r, paymentNote: "" });
    expect(text).toContain("1. Ari: Rp 37.000 (paid Rp 33.000, Rp 4.000 left)");
    expect(text).toContain("2. Ayu: Rp 37.000 (paid)");
    expect(text).toContain("Still to pay: Ari");
  });

  it("someone who paid too much says so, also when they were set to free after paying", () => {
    const r = result([row("1", "Ari", 34000, 50000), row("2", "Ayu", 0, 30000, 0), row("3", "Dewi", 34000, 34000)], 68000);
    const text = buildCostMessage({ ...base, result: r, paymentNote: "" });
    expect(text).toContain("1. Ari: Rp 34.000 (paid Rp 50.000, Rp 16.000 too much)");
    expect(text).toContain("2. Ayu: free (paid Rp 30.000, Rp 30.000 too much)");
    expect(text).toContain("3. Dewi: Rp 34.000 (paid)");
    expect(text).not.toContain("Still to pay");
  });

  it("lists several people still to pay with commas, and keeps the note's own lines", () => {
    const r = result([row("1", "Ari", 33000), row("2", "Ayu", 33000), row("3", "Budi", 33000, 33000)], 99000);
    const text = buildCostMessage({ ...base, result: r, paymentNote: "  BCA 123\nan. Host  " });
    expect(text).toContain("Still to pay: Ari, Ayu");
    expect(text.endsWith("Pay to:\nBCA 123\nan. Host")).toBe(true);
  });

  it("a night with no name starts with the date", () => {
    const r = result([row("1", "Ari", 33000)], 33000);
    expect(buildCostMessage({ name: "", dateLabel: "Wed, 30 Dec 2026", result: r, paymentNote: "" }).split("\n")[0]).toBe("Wed, 30 Dec 2026");
  });
});
