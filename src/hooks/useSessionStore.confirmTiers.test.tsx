// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Match, Player } from "../types";
import { addRegular, emptyLibrary, readLibrary, writeLibrary } from "../lib/library";
import { makeBlankPlayer, mostlyNew } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

// Phase 3: before match 1 the umpire confirms the tiers that are only a guess, one tap each.
const KEY = "smashmatch.v1";
const T0 = 1_798_000_000_000;

const guess = (id: string, name: string, level: Player["level"], extra: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, name, level, "ready"), tierUnconfirmed: true, ...extra });
const sure = (id: string, name: string, level: Player["level"], extra: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, name, level, "ready"), ...extra });
const finished = (n: number, ids: [string, string, string, string]): Match => ({ id: "m" + (T0 + n * 1000), round: 0, num: n, courtId: "1", status: "completed", t1: [ids[0], ids[1]], t2: [ids[2], ids[3]], s1: 21, s2: 15, elapsedAtTick0: 0 });

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}
function save(players: Player[], matches: Match[] = []) {
  localStorage.setItem(
    KEY,
    JSON.stringify({ players, matches, courts: [{ id: "1", name: "Court 1" }], completedCount: matches.length, totalEstimate: 0, sessionName: "N", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score", requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true }),
  );
}
type R = { current: ReturnType<typeof useSessionStore> };
const ids = (r: R) => r.current.session.confirmTiers.map((c) => c.id);
const level = (r: R, id: string) => r.current.manage.managePlayersVM.find((p) => p.id === id)!;

describe("Confirm tiers", () => {
  beforeEach(() => vi.stubGlobal("localStorage", memoryStorage()));
  afterEach(() => vi.unstubAllGlobals());

  const roster = () => [
    guess("g1", "Gita", "B"),
    guess("g2", "Hana", "C"),
    sure("s1", "Andi", "A"),
    sure("s2", "Budi", "B"),
    sure("s3", "Citra", "C"),
    sure("s4", "Dewi", "C"),
    guess("g3", "Indra", "B", { status: "expected" }),
    guess("g4", "Joko", "B", { status: "left" }),
    guess("g5", "Kiki", "B", { status: "paused", pauseReason: "rest" }),
  ];

  it("lists the checked-in players whose tier is a guess, not those who are confirmed, not here yet, or gone", () => {
    save(roster());
    const { result } = renderHook(() => useSessionStore());
    expect(ids(result).sort()).toEqual(["g1", "g2", "g5"]);
    expect(result.current.session.confirmTiers[0]).toMatchObject({ name: expect.any(String), level: expect.stringMatching(/^[ABCD]$/) });
  });

  it("confirms with one tap on the tier already listed", () => {
    save(roster());
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.session.confirmTiers.find((c) => c.id === "g1")!.onSet("B"));
    expect(ids(result)).not.toContain("g1");
    expect(level(result, "g1").tierText).toBe("B");
  });

  it("changes and confirms when another tier is tapped", () => {
    save(roster());
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.session.confirmTiers.find((c) => c.id === "g2")!.onSet("D"));
    expect(level(result, "g2").tierText).toBe("D");
    expect(ids(result)).not.toContain("g2");
  });

  it("Confirm all as listed confirms everyone shown, and the card is then empty", () => {
    save(roster());
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.session.onConfirmListed());
    expect(ids(result)).toEqual([]);
    expect(level(result, "g1").tierText).toBe("B");
    expect(level(result, "g2").tierText).toBe("C");
    expect(level(result, "g5").tierText).toBe("B");
    // players not here yet keep their guess
    expect(level(result, "g3").tierText).toBe("B?");
  });

  it("never stops a match from starting", () => {
    save(roster());
    const { result } = renderHook(() => useSessionStore());
    expect(ids(result).length).toBeGreaterThan(0);
    act(() => result.current.session.courtsVM[0].suggestion!.onStart());
    expect(result.current.session.courtsVM[0].suggestion).toBeNull();
  });

  it("shows a late arrival after match 1, until they are confirmed or finish their first match", () => {
    save([sure("s1", "Andi", "A"), sure("s2", "Budi", "B"), sure("s3", "Citra", "C"), sure("s4", "Dewi", "C"), guess("g1", "Gita", "B")], [finished(1, ["s1", "s2", "s3", "s4"])]);
    const { result } = renderHook(() => useSessionStore());
    expect(ids(result)).toEqual(["g1"]);
  });

  it("hands a player over to the tier check card once their first match is finished, and never shows them in both", () => {
    save([guess("g1", "Gita", "B"), sure("s2", "Budi", "B"), sure("s3", "Citra", "C"), sure("s4", "Dewi", "C"), guess("g2", "Hana", "C")], [finished(1, ["g1", "s2", "s3", "s4"])]);
    const { result } = renderHook(() => useSessionStore());
    expect(ids(result)).toEqual(["g2"]);
    expect(result.current.session.tierChecks.map((c) => c.id)).toEqual(["g1"]);
    const both = ids(result).filter((id) => result.current.session.tierChecks.some((c) => c.id === id));
    expect(both).toEqual([]);
  });

  it("the list opens from Review, keeps messages off its buttons, and closes by itself when the last tier is confirmed", () => {
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
    save([guess("g1", "Gita", "B"), guess("g2", "Hana", "C"), sure("s1", "Andi", "A"), sure("s2", "Budi", "B")]);
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.session.tiersReviewOpen).toBe(false);
    act(() => result.current.session.onReviewTiers());
    expect(result.current.session.tiersReviewOpen).toBe(true);
    expect(result.current.toast.aboveSheet).toBe(true);
    act(() => result.current.session.confirmTiers.find((c) => c.id === "g1")!.onSet("B"));
    expect(result.current.session.tiersReviewOpen).toBe(true);
    act(() => result.current.session.confirmTiers.find((c) => c.id === "g2")!.onSet("C"));
    expect(ids(result)).toEqual([]);
    expect(result.current.session.tiersReviewOpen).toBe(false);
    expect(result.current.toast.aboveSheet).toBe(false);
  });

  it("the list can be closed without confirming anyone", () => {
    save(roster());
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.session.onReviewTiers());
    act(() => result.current.session.onCloseTiersReview());
    expect(result.current.session.tiersReviewOpen).toBe(false);
    expect(ids(result).sort()).toEqual(["g1", "g2", "g5"]);
  });

  it("is empty for someone only watching a link", () => {
    save(roster());
    window.history.replaceState(null, "", "/?view=s-someone");
    try {
      const { result } = renderHook(() => useSessionStore());
      expect(ids(result)).toEqual([]);
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("the regular is confirmed too", () => {
    let l = addRegular(emptyLibrary(), { id: "g1", name: "Gita", tier: "B", tierConfirmed: false }, T0);
    l = addRegular(l, { id: "g2", name: "Hana", tier: "C", tierConfirmed: false }, T0);
    writeLibrary(l, { storage: localStorage });
    save(roster());
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.session.confirmTiers.find((c) => c.id === "g1")!.onSet("A"));
    const saved = readLibrary(localStorage);
    expect(saved.status === "ok" && saved.library.regulars.find((r) => r.id === "g1")).toMatchObject({ tier: "A", tierConfirmed: true });
  });
});

describe("Confirm tiers: what a guess counts for (TC-59)", () => {
  beforeEach(() => vi.stubGlobal("localStorage", memoryStorage()));
  afterEach(() => vi.unstubAllGlobals());
  const group = (guessed: number, sureOnes: number) => [
    ...Array.from({ length: guessed }, (_, i) => guess("g" + i, "Guess " + i, "B")),
    ...Array.from({ length: sureOnes }, (_, i) => sure("s" + i, "Sure " + i, "B")),
  ];

  it("says guesses count in full when half the group or more is new, with the same answer the matchmaking uses", () => {
    for (const [guessed, sureOnes] of [[4, 4], [5, 3], [8, 0]] as const) {
      save(group(guessed, sureOnes));
      const { result, unmount } = renderHook(() => useSessionStore());
      expect(mostlyNew(group(guessed, sureOnes))).toBe(true);
      expect(result.current.session.guessesCountInFull).toBe(true);
      unmount();
    }
  });

  it("says a guess counts as half when fewer than half are new", () => {
    for (const [guessed, sureOnes] of [[1, 7], [3, 5]] as const) {
      save(group(guessed, sureOnes));
      const { result, unmount } = renderHook(() => useSessionStore());
      expect(mostlyNew(group(guessed, sureOnes))).toBe(false);
      expect(result.current.session.guessesCountInFull).toBe(false);
      unmount();
    }
  });

  it("changes as soon as the group does: confirming enough tiers turns full into half", () => {
    save(group(4, 4));
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.session.guessesCountInFull).toBe(true);
    act(() => result.current.session.confirmTiers.find((c) => c.id === "g0")!.onSet("B"));
    expect(result.current.session.guessesCountInFull).toBe(false);
  });
});
