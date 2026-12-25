// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionTab } from "../components/tabs/SessionTab";
import { copy } from "../lib/copy";
import { makeBlankPlayer } from "../lib/session";
import { renderText } from "../test/renderText";
import { useSessionStore } from "./useSessionStore";

const KEY = "smashmatch.v1";
const NAMES = ["Ana", "Budi", "Citra", "Dewi", "Eko", "Fajar", "Gita", "Hadi"];
const saved = () => ({
  players: NAMES.map((n, i) => makeBlankPlayer("p" + i, n, "B", "ready")),
  matches: [],
  courts: [
    { id: "1", name: "Court 1" },
    { id: "2", name: "Court 2" },
  ],
  completedCount: 0,
  totalEstimate: 0,
  sessionName: "Up next",
  sessionSchedule: "",
  sessionEnded: false,
  sessionResultMode: "score",
  requestedPairs: [],
  history: [],
  photoReminderShown: false,
  queue: [],
  planAhead: true,
});

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}

type R = { current: ReturnType<typeof useSessionStore> };
const court = (r: R, name: string) => r.current.session.courtsVM.find((c) => c.name === name)!;
/** The four names on a court's suggestion, in order. */
const suggested = (r: R, name: string) => {
  const s = court(r, name).suggestion!;
  return [...s.team1Label.split(" & "), ...s.team2Label.split(" & ")];
};
const tag = (r: R, name: string) => r.current.session.waitingVM.find((w) => w.name === name)?.queueTag;
/** What a viewer reads on the Session tab, picked as `name`. */
const viewerText = (r: R, name: string) =>
  renderText(<SessionTab {...r.current.session} readOnly hideTier rankings={[]} youId={"p" + NAMES.indexOf(name)} onSetYou={() => {}} />);

describe("everyone agrees on which match is up next", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem(KEY, JSON.stringify(saved()));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("Court 1 playing, Court 2 open: Court 2's match is next, the queue's preview is the one after", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => court(result, "Court 1").suggestion!.onStart());
    expect(court(result, "Court 1").state).toBe("playing");

    const four = suggested(result, "Court 2");
    for (const name of four) expect(tag(result, name)).toBe(copy.session.upNext);

    // the queue shows the match after Court 2's, never as "Up next" (with 8 players it is the mix
    // that follows when Court 1 waits for Court 2, so it may include some of Court 2's four)
    const after = result.current.session.queueVM[0];
    expect(after).toBeDefined();
    expect(after.next).toBe(false);
    const text = viewerText(result, four[0]);
    expect(text).toContain(`${copy.session.upNext} · ${copy.session.mayChange} ${court(result, "Court 2").suggestion!.team1Label}`);
    expect(text).toContain(`${copy.session.then} · ${copy.session.mayChange} ${after.team1Label} ${copy.matches.vs} ${after.team2Label}`);
    expect(text).not.toContain(`${copy.session.upNext} · ${copy.session.mayChange} ${after.team1Label}`);
    expect(text).toContain(copy.session.youInNext);
  });

  it("both courts open: Court 2's four are in the next match too, not the match after", () => {
    const { result } = renderHook(() => useSessionStore());
    for (const c of ["Court 1", "Court 2"]) {
      const four = suggested(result, c);
      for (const name of four) expect(tag(result, name)).toBe(copy.session.upNext);
      const text = viewerText(result, four[0]);
      expect(text).toContain(copy.session.youInNext);
      expect(text).toContain(copy.session.inNextMatch);
      expect(text).not.toContain(copy.session.inMatchAfter);
    }
  });
});
