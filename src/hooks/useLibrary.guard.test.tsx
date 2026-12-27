// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStorage } from "../test/memoryStorage";
import { useLibrary } from "./useLibrary";

vi.mock("../lib/libraryImport", () => ({
  migrateSavedState: () => {
    throw new Error("unexpected shape");
  },
}));

describe("opening when the first-run import fails for a reason nobody foresaw", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem("smashmatch.v1", JSON.stringify({ players: [], matches: [] }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("still opens, with an empty library, and writes nothing over what the phone holds", () => {
    const { result } = renderHook(() => useLibrary(true));
    expect(result.current.library.regulars).toEqual([]);
    expect(result.current.problem).not.toBeNull();
    expect(localStorage.getItem("smashmatch.library.v1")).toBeNull();
    expect(localStorage.getItem("smashmatch.v1")).not.toBeNull();
  });
});
