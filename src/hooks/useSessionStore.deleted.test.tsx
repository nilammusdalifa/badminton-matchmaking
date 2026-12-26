// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../lib/copy";
import { addPastSession, addRegular, deletePastSession, deleteRegular, emptyLibrary, readLibrary, writeLibrary, type PastSession } from "../lib/library";
import { useSessionStore } from "./useSessionStore";

// Recently deleted: what was deleted stays for 30 days and can be brought back; after that it is gone.
const NOW = Date.UTC(2026, 11, 27, 12, 0, 0);
const DAY = 86_400_000;
const night = (id: string, name: string): PastSession => ({
  id, sessionId: "s-" + id, name, schedule: "", startedAt: NOW - 8 * DAY, endedAt: NOW - 8 * DAY + 1000, resultMode: "score", pointsTo: 21, courts: [],
  players: [{ id: "r1", name: "Andi", tier: "A", confirmed: true, host: false }], matches: [], kind: "full", savedFrom: "new", updatedAt: NOW - 8 * DAY, deletedAt: null,
});
function memoryStorage() {
  const items = new Map<string, string>();
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}
const lib = () => {
  const r = readLibrary(localStorage);
  if (r.status !== "ok") throw new Error("no library");
  return r.library;
};

describe("Recently deleted", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    vi.stubGlobal("localStorage", memoryStorage());
    let l = emptyLibrary();
    l = addRegular(l, { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW - 60 * DAY);
    l = addRegular(l, { id: "r2", name: "Budi", tier: "B", tierConfirmed: true }, NOW - 60 * DAY);
    l = addRegular(l, { id: "r3", name: "Citra", tier: "C", tierConfirmed: true }, NOW - 60 * DAY);
    l = deleteRegular(l, "r2", NOW - 3 * DAY); // inside its 30 days
    l = deleteRegular(l, "r3", NOW - 31 * DAY); // past them
    l = deletePastSession(addPastSession(addPastSession(l, night("n1", "Deleted night")), night("n2", "Old deleted night")), "n1", NOW - 10 * DAY);
    l = deletePastSession(l, "n2", NOW - 45 * DAY);
    writeLibrary(l, { storage: localStorage });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("lists what was deleted in the last 30 days, with the days left, and nothing older", () => {
    const { result } = renderHook(() => useSessionStore());
    const d = result.current.library.deleted;
    expect(d.count).toBe(2);
    expect(d.regulars.map((r) => [r.name, r.daysLeft])).toEqual([["Budi", 27]]);
    expect(d.sessions.map((n) => [n.name, n.daysLeft])).toEqual([["Deleted night", 20]]);
  });

  it("removes what is older than that from the phone for good", () => {
    renderHook(() => useSessionStore());
    expect(lib().regulars.map((r) => r.id).sort()).toEqual(["r1", "r2"]);
    expect(lib().sessions.map((s) => s.id)).toEqual(["n1"]);
  });

  it("brings a regular back, as the newest change, and a night too", () => {
    const { result } = renderHook(() => useSessionStore());
    let out = "";
    act(() => {
      out = result.current.library.deleted.onRestore("regular", "r2");
    });
    expect(out).toBe("ok");
    expect(result.current.library.regulars.rows.map((r) => r.name)).toContain("Budi");
    expect(lib().regulars.find((r) => r.id === "r2")).toMatchObject({ deletedAt: null, updatedAt: NOW });
    expect(result.current.toast.message).toBe(copy.deleted.restored("Budi"));
    act(() => void result.current.library.deleted.onRestore("session", "n1"));
    expect(result.current.library.past.rows.map((r) => r.name)).toEqual(["Deleted night"]);
    expect(result.current.library.deleted.count).toBe(0);
  });

  it("won't bring someone back under a name another regular took since", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.manage.onNewPlayerNameChange({ target: { value: "budi" } } as React.ChangeEvent<HTMLInputElement>));
    act(() => result.current.manage.onAddPlayer());
    let out = "";
    act(() => {
      out = result.current.library.deleted.onRestore("regular", "r2");
    });
    expect(out).toBe("name-taken");
  });

  it("a deleted regular who is deleted from the Regulars screen appears there", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.library.regulars.onDelete("r1"));
    expect(result.current.library.deleted.regulars.map((r) => r.name)).toEqual(["Andi", "Budi"]);
  });
});
