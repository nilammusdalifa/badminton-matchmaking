import { describe, expect, it } from "vitest";
import { copy } from "./copy";
import type { PersistedState } from "./persistence";
import { isOverTarget, makeBlankPlayer, pointsToOf } from "./session";
import { mergeSessions } from "./syncMerge";

// Finding 3 (audit 2026-12-25, QA TC-24): games to 21 or to 30.
describe("games to 21 or 30", () => {
  it("21 points: win by 2, cap 30 (as before)", () => {
    expect(isOverTarget(21, 19)).toBe(true);
    expect(isOverTarget(21, 20)).toBe(false);
    expect(isOverTarget(29, 28)).toBe(false);
    expect(isOverTarget(30, 29)).toBe(true);
    expect(isOverTarget(21, 15, 21)).toBe(true);
  });

  it("30 points: first to 30 wins", () => {
    expect(isOverTarget(21, 15, 30)).toBe(false);
    expect(isOverTarget(29, 28, 30)).toBe(false);
    expect(isOverTarget(30, 29, 30)).toBe(true);
    expect(isOverTarget(22, 30, 30)).toBe(true);
  });

  it("anything but 30 reads as 21, so old sessions and matches keep the old rule", () => {
    expect(pointsToOf(undefined)).toBe(21);
    expect(pointsToOf(30)).toBe(30);
    expect(pointsToOf(21)).toBe(21);
    expect(pointsToOf(25)).toBe(21);
  });

  it("the rules text follows the choice", () => {
    expect(copy.manage.rulesScore(21)).toContain("21");
    expect(copy.manage.rulesScore(30)).toContain("30");
    expect(copy.setup.ruleScore(30)).not.toContain("win by 2");
    expect(copy.setup.reviewScore(30)).toContain("30");
  });

  it("two devices at once: one switches to 30 points while the other turns off Hard matches, and both stay", () => {
    const base = { players: [makeBlankPlayer("a", "A", "B", "ready")], matches: [], courts: [], completedCount: 0, totalEstimate: 0, sessionName: "N", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score", requestedPairs: [], history: [], photoReminderShown: false, queue: [], planAhead: true, hardGames: true } as PersistedState;
    const merged = mergeSessions(base, { ...base, pointsTo: 30 }, { ...base, hardGames: false }).merged;
    expect(merged.pointsTo).toBe(30);
    expect(merged.hardGames).toBe(false);
    // a session saved before the setting merges without inventing one
    expect("pointsTo" in mergeSessions(base, base, { ...base, sessionName: "M" }).merged).toBe(false);
  });
});
