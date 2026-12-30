// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeLibrary, type PastSession } from "../lib/library";
import { KEY, fresh, lib, memoryStorage, playNight, rankingsNow, scoresOnPast, startNewSession } from "./playNight.testutil";
import { useSessionStore } from "./useSessionStore";

// QA TC-74, through the real path: players that start with no stats, real matches played and scored in the store, then
// the night put away (New session, Erase results). Nothing here is a night made by hand with scores filled in.
describe("a night played in the app keeps its scores (TC-74)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
    localStorage.setItem(KEY, JSON.stringify(fresh()));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("New session: every score in the old night is the score Rankings showed", async () => {
    const { result } = renderHook(() => useSessionStore());
    playNight(result);
    const shown = rankingsNow(result);
    expect(Object.keys(shown).length).toBeGreaterThanOrEqual(6);
    await startNewSession(result);
    const night = lib()!.sessions[0];
    expect(night.kind).toBe("full");
    expect(scoresOnPast(result, night.id)).toEqual(shown);
    expect(result.current.library.past.detail(night.id)!.canShareRankings).toBe(true);
    // the saved night itself carries them, so they survive a reload and a backup
    expect(Object.fromEntries(night.players.filter((p) => p.score !== undefined).map((p) => [p.name, p.score]))).toEqual(shown);
  });

  it("Erase results: the copy kept in Past sessions has the scores Rankings showed", async () => {
    const { result } = renderHook(() => useSessionStore());
    playNight(result);
    const shown = rankingsNow(result);
    act(() => result.current.manage.onResetSession());
    act(() => result.current.confirm.onConfirm());
    const night = lib()!.sessions[0];
    expect(night.savedFrom).toBe("erase");
    expect(scoresOnPast(result, night.id)).toEqual(shown);
    expect(result.current.library.past.detail(night.id)!.canShareRankings).toBe(true);
  });

  it("the picture of that night lists everyone, in Rankings order, with the same scores", async () => {
    const { result } = renderHook(() => useSessionStore());
    playNight(result);
    act(() => result.current.rankings.onShareRankings());
    const tonight = result.current.shareRankings.top.map((t) => [t.name, t.score]);
    act(() => result.current.shareRankings.close());
    await startNewSession(result);
    act(() => result.current.library.past.onShareRankings(lib()!.sessions[0].id));
    expect(result.current.shareRankings.open).toBe(true);
    expect(result.current.shareRankings.top.map((t) => [t.name, t.score])).toEqual(tonight);
  });

  describe("a full night saved earlier without scores", () => {
    /** The night as the app saved it before this fix: the same night, with no scores kept. */
    const olderNight = async () => {
      const hook = renderHook(() => useSessionStore());
      playNight(hook.result);
      const shown = rankingsNow(hook.result);
      act(() => hook.result.current.rankings.onShareRankings());
      const picture = hook.result.current.shareRankings.top.map((t) => ({ name: t.name, rank: t.rank }));
      act(() => hook.result.current.shareRankings.close());
      await startNewSession(hook.result);
      const l = lib()!;
      const stripped: PastSession[] = l.sessions.map((n) => ({ ...n, players: n.players.map((p) => { const q = { ...p }; delete q.score; return q; }) }));
      writeLibrary({ ...l, sessions: stripped });
      hook.unmount();
      return { shown, picture, id: l.sessions[0].id };
    };

    it("gets its scores worked out from its saved matches, the same as Rankings showed", async () => {
      const { shown, id } = await olderNight();
      const { result } = renderHook(() => useSessionStore());
      expect(scoresOnPast(result, id)).toEqual(shown);
    });

    it("can share its rankings, in the same order", async () => {
      const { shown, picture, id } = await olderNight();
      const { result } = renderHook(() => useSessionStore());
      expect(result.current.library.past.detail(id)!.canShareRankings).toBe(true);
      act(() => result.current.library.past.onShareRankings(id));
      expect(result.current.shareRankings.open).toBe(true);
      expect(result.current.shareRankings.top.map((t) => ({ name: t.name, rank: t.rank }))).toEqual(picture);
      for (const t of result.current.shareRankings.top) expect(t.score).toBe(shown[t.name]);
    });

    it("a summary-only night still shows no score and can't be shared", async () => {
      const { id } = await olderNight();
      const l = lib()!;
      const summary: PastSession = { ...l.sessions[0], kind: "summary", matches: [], summary: { completedCount: 6, playersCount: 8, courtsCount: 1, topRankings: [{ rank: 1, name: "Player0", wins: 3, losses: 0 }] } };
      writeLibrary({ ...l, sessions: [summary] });
      const { result } = renderHook(() => useSessionStore());
      expect(result.current.library.past.detail(id)!.rankings.every((x) => x.score === null)).toBe(true);
      expect(result.current.library.past.detail(id)!.canShareRankings).toBe(false);
    });
  });
});

