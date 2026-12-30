// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KEY, fresh, lib, memoryStorage, play, playNight, startNewSession } from "./playNight.testutil";
import { useSessionStore } from "./useSessionStore";

// QA TC-78: someone with no counted match (a match finished with "Don't count result", then they left) is not on the picture.
describe("someone with no counted match is left out of the picture (TC-78)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
    localStorage.setItem(KEY, JSON.stringify(fresh()));
  });
  afterEach(() => vi.unstubAllGlobals());

  /** One match is finished with "Don't count result"; one of its players leaves; the night goes on. */
  function nightWithUncounted() {
    const hook = renderHook(() => useSessionStore());
    play(hook.result, 10, 5, "early");
    const uncounted = hook.result.current.rankings.rankingsVM.filter((x) => x.matchesPlayed > 0 && x.played === 0).map((x) => x.name);
    expect(uncounted.length).toBe(4);
    const leaver = hook.result.current.manage.managePlayersVM.find((p) => p.name === uncounted[0])!;
    act(() => leaver.actions.find((a) => a.label === "Leave")!.onClick());
    playNight(hook.result, 5);
    return { hook, leaver: uncounted[0] };
  }

  it("tonight's picture leaves them out", () => {
    const { hook, leaver } = nightWithUncounted();
    const row = hook.result.current.rankings.rankingsVM.find((x) => x.name === leaver)!;
    expect(row.played).toBe(0);
    expect(row.matchesPlayed).toBeGreaterThan(0);
    act(() => hook.result.current.rankings.onShareRankings());
    const names = hook.result.current.shareRankings.top.map((t) => t.name);
    expect(names).not.toContain(leaver);
    expect(names.length).toBeGreaterThanOrEqual(6);
    expect(hook.result.current.shareRankings.top.map((t) => t.rank)).toEqual(names.map((_, i) => i + 1));
  });

  it("the past night's picture leaves them out too, and Share rankings is still offered", async () => {
    const { hook, leaver } = nightWithUncounted();
    act(() => hook.result.current.rankings.onShareRankings());
    const tonight = hook.result.current.shareRankings.top.map((t) => t.name);
    act(() => hook.result.current.shareRankings.close());
    await startNewSession(hook.result);
    const id = lib()!.sessions[0].id;
    expect(hook.result.current.library.past.detail(id)!.canShareRankings).toBe(true);
    act(() => hook.result.current.library.past.onShareRankings(id));
    const names = hook.result.current.shareRankings.top.map((t) => t.name);
    expect(names).not.toContain(leaver);
    expect(names).toEqual(tonight);
  });
});
