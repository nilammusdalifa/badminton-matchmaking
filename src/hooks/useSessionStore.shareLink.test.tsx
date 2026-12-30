// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../lib/copy";
import { makeBlankPlayer } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

// QA TC-72: the live link buttons open the share menu, and fall back to copying.
function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}
const night = () => ({
  players: ["a", "b", "c", "d"].map((id) => makeBlankPlayer(id, "P" + id, "B", "ready")), matches: [], courts: [{ id: "1", name: "Court 1" }], completedCount: 0, totalEstimate: 0,
  sessionName: "Tonight", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score" as const, pointsTo: 21, requestedPairs: [], history: [], photoReminderShown: false, queue: [], planAhead: true,
});

describe("sharing the live link (TC-72)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
    localStorage.setItem("smashmatch.v1", JSON.stringify(night()));
  });
  afterEach(() => vi.unstubAllGlobals());
  const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

  it("Manage: opens the share menu with the live link, no toast", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn();
    vi.stubGlobal("navigator", { ...navigator, share, clipboard: { writeText } });
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.manage.onCopyShareLink());
    await flush();
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: result.current.manage.shareUrl }));
    expect(writeText).not.toHaveBeenCalled();
    expect(result.current.toast.message).toBeFalsy();
  });

  it("Manage: closing the share menu shows no error", async () => {
    vi.stubGlobal("navigator", { ...navigator, share: vi.fn().mockRejectedValue(new DOMException("x", "AbortError")), clipboard: { writeText: vi.fn() } });
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.manage.onCopyShareLink());
    await flush();
    expect(result.current.toast.message).toBeFalsy();
  });

  it("Manage: with no share menu it copies, as before, and says so", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, share: undefined, clipboard: { writeText } });
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.manage.onCopyShareLink());
    await flush();
    expect(writeText).toHaveBeenCalledWith(result.current.manage.shareUrl);
    expect(result.current.toast.message).toBe(copy.toast.linkCopied);
  });

  it("the labels say Share", () => {
    expect(copy.manage.copyLink).toBe("Share live link");
    expect(copy.newLink.copy).toBe("Share link");
    expect(copy.past.copyLink).toBe("Share link");
  });
});
