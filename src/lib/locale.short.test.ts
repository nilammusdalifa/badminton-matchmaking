import { describe, expect, it } from "vitest";
import { formatDateShort } from "./locale";

describe("formatDateShort", () => {
  const now = Date.UTC(2026, 11, 30, 12);
  it("is day and month for this year", () => {
    expect(formatDateShort(Date.UTC(2026, 11, 23, 12), now)).toBe("23 Dec");
  });
  it("adds the year for another year", () => {
    expect(formatDateShort(Date.UTC(2025, 2, 4, 12), now)).toBe("4 Mar 2025");
  });
});
