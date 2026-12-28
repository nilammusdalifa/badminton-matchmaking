import { describe, expect, it } from "vitest";
import type { Court, Player, QueueItem } from "../types";
import { copy } from "./copy";
import { liveReasons, makeBlankPlayer, markReady, planQueue } from "./session";

const withWait = (id: string, name: string, skipped: number): Player => ({ ...markReady(makeBlankPlayer(id, name, "B", "ready"), 1000), skipped });

describe("the 'has waited' line counts the wait as it is now", () => {
  const players = [withWait("p1", "Maya", 3), withWait("p2", "Budi", 0)];

  it("replaces the count that was planned with the one on the board", () => {
    const stale = [copy.reason.hasWaited("Maya", 2), "Other reason"];
    expect(liveReasons(stale, "p1", players)).toEqual([copy.reason.hasWaited("Maya", 3), "Other reason"]);
  });

  it("says first in line when nobody has waited", () => {
    expect(liveReasons([copy.reason.hasWaited("Budi", 2)], "p2", players)).toEqual([copy.reason.firstInLine("Budi")]);
  });

  it("leaves reasons alone when no player was named, or the player has left", () => {
    expect(liveReasons(["Set by the host"], undefined, players)).toEqual(["Set by the host"]);
    expect(liveReasons([copy.reason.hasWaited("Zed", 2)], "gone", players)).toEqual([copy.reason.hasWaited("Zed", 2)]);
  });
});

describe("a planned match remembers whose wait its first reason is about", () => {
  const courts: Court[] = [{ id: "1", name: "Court 1" }];
  it("names a player in the match, and the first reason is about that player", () => {
    const players = ["Ana", "Budi", "Citra", "Dewi", "Eka", "Fajar"].map((n, i) => withWait("p" + i, n, i));
    const plan: QueueItem[] = planQueue({ players, matches: [], courts, requestedPairs: [], existing: [], now: new Date(2026, 11, 25, 19, 30), enabled: true });
    expect(plan.length).toBeGreaterThan(0);
    const item = plan[0];
    expect(item.waitLead).toBeDefined();
    expect([...item.team1, ...item.team2]).toContain(item.waitLead);
    const lead = players.find((p) => p.id === item.waitLead)!;
    expect(item.reasons[0]).toBe(lead.skipped === 0 ? copy.reason.firstInLine(lead.name) : copy.reason.hasWaited(lead.name, lead.skipped));
  });
});
