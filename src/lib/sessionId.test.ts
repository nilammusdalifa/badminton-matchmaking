import { afterEach, describe, expect, it, vi } from "vitest";
import { newSessionId, SESSION_ID_DIGITS } from "./sessionId";

afterEach(() => vi.restoreAllMocks());

describe("newSessionId", () => {
  it("is an s and 20 digits: it still passes the database's rule for a link, /^s[0-9]{6,20}$/", () => {
    expect(SESSION_ID_DIGITS).toBe(20);
    for (let i = 0; i < 50; i++) expect(newSessionId()).toMatch(/^s[0-9]{20}$/);
  });

  it("does not repeat, and does not look like a clock time", () => {
    const ids = new Set(Array.from({ length: 500 }, () => newSessionId()));
    expect(ids.size).toBe(500);
    // the old ids were "s" and Date.now(): thirteen digits that started with the same ones all year
    const prefixes = new Set([...ids].map((id) => id.slice(1, 5)));
    expect(prefixes.size).toBeGreaterThan(100);
  });

  it("takes its digits from the secure random source, never Math.random", () => {
    const math = vi.spyOn(Math, "random");
    const secure = vi.spyOn(crypto, "getRandomValues");
    newSessionId();
    expect(secure).toHaveBeenCalled();
    expect(math).not.toHaveBeenCalled();
  });

  it("turns every digit with the same chance: random bytes that would favour low digits are thrown away", () => {
    // 250..255 would make 0-5 likelier than 6-9; they must be skipped, so these give the digits 1,2,3,... in order
    const bytes = [255, 251, 250, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];
    vi.spyOn(crypto, "getRandomValues").mockImplementation(((a: Uint8Array) => {
      a.set(bytes.slice(0, a.length));
      return a;
    }) as typeof crypto.getRandomValues);
    expect(newSessionId().slice(1, 11)).toBe("1234567890");
  });
});
