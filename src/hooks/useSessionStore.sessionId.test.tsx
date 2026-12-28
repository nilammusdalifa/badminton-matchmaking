// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionStore } from "./useSessionStore";

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}

describe("a phone's first live link", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is an s and 20 random digits, not a time", () => {
    renderHook(() => useSessionStore());
    const id = JSON.parse(localStorage.getItem("smashmatch.identity.v1")!).sessionId as string;
    expect(id).toMatch(/^s[0-9]{20}$/);
  });

  it("keeps a link made before this change: an older id is left as it is", () => {
    localStorage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: "s1798000000000", sessionPin: "123456" }));
    renderHook(() => useSessionStore());
    expect(JSON.parse(localStorage.getItem("smashmatch.identity.v1")!).sessionId).toBe("s1798000000000");
  });
});
