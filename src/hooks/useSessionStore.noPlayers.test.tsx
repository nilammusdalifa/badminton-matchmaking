// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeBlankPlayer } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

// QA TC-71: a night with nobody added.
function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}
const night = (n: number, status: "ready" | "expected" = "expected") => ({
  players: Array.from({ length: n }, (_, i) => makeBlankPlayer("p" + i, "P" + i, "B", status)),
  matches: [], courts: [{ id: "1", name: "Court 1" }], completedCount: 0, totalEstimate: 0, sessionName: "Tonight", sessionSchedule: "", sessionEnded: false,
  sessionResultMode: "score" as const, pointsTo: 21, requestedPairs: [], history: [], photoReminderShown: false, queue: [], planAhead: true,
});

describe("a night with no players (TC-71)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());
  const open = (n: number, status?: "ready" | "expected") => {
    localStorage.setItem("smashmatch.v1", JSON.stringify(night(n, status)));
    return renderHook(() => useSessionStore()).result;
  };

  it("'Add players' goes to Manage and asks for the Players screen with the add form open", () => {
    const r = open(0);
    expect(r.current.tabs.active).toBe("session");
    act(() => r.current.session.onAddPlayers());
    expect(r.current.tabs.active).toBe("manage");
    expect(r.current.manage.intent).toBe("addPlayers");
    act(() => r.current.manage.onIntentHandled());
    expect(r.current.manage.intent).toBeNull();
  });

  it("'Assign players manually' is hidden with fewer than 4 players, and back at 4 (even if none are checked in)", () => {
    for (const n of [0, 1, 3]) expect(open(n).current.session.courtsVM[0].canAssign, `${n} players`).toBe(false);
    for (const n of [4, 8]) expect(open(n, "expected").current.session.courtsVM[0].canAssign, `${n} players, not checked in`).toBe(true);
    expect(open(4, "ready").current.session.courtsVM[0].canAssign).toBe(true);
  });
});

describe("tapping the Manage tab again (TC-73)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
    localStorage.setItem("smashmatch.v1", JSON.stringify(night(4, "ready")));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("on another tab it just switches; on Manage itself it asks Manage to go back to its list", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.tabs.onTabTap("manage"));
    expect(result.current.tabs.active).toBe("manage");
    expect(result.current.manage.intent).toBeNull();
    act(() => result.current.tabs.onTabTap("manage"));
    expect(result.current.manage.intent).toBe("menu");
    act(() => result.current.manage.onIntentHandled());
    act(() => result.current.tabs.onTabTap("matches"));
    expect(result.current.tabs.active).toBe("matches");
    expect(result.current.manage.intent).toBeNull();
  });
});
