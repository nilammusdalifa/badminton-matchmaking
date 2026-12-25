import { describe, expect, it } from "vitest";
import type { Player, SkillLevel } from "../types";
import { buildSuggestion, makeBlankPlayer, requestStatus } from "./session";

// Finding 7 (audit 2026-12-25, QA TC-18/19/20): a partner request may go ahead of the normal order,
// but never causes a third match in a row while enough rested players are free, and never passes
// someone who must play. A request that can't be used yet is kept, with the reason.
const p = (id: string, level: SkillLevel = "B", over: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id.toUpperCase(), level, "ready"), ...over });
const pair: [string, string] = ["dodi", "dina"];
const together = (four: Player[], a: string, b: string) => {
  const s = buildSuggestion(four, [], [pair], [], 0);
  return s ? [s.team1, s.team2].some((t) => t.map((x) => x.id).sort().join() === [a, b].sort().join()) : false;
};

describe("a partner request", () => {
  it("is used in the next match when nothing stands in its way", () => {
    const players = [p("dodi"), p("dina"), ...["a", "b", "c", "d", "e", "f"].map((id) => p(id))];
    expect(requestStatus(pair, players, [])).toBeNull();
    expect(together(players, "dodi", "dina")).toBe(true);
  });

  it("waits when its players just played two in a row and enough rested players are free (QA TC-18)", () => {
    const players = [p("dodi", "B", { consecutiveGames: 2 }), p("dina", "B", { consecutiveGames: 2 }), ...["a", "b", "c", "d", "e", "f"].map((id) => p(id, "B", { skipped: 3 }))];
    expect(requestStatus(pair, players, [])).toBe("streak");
    const s = buildSuggestion(players, [], [pair], [], 0)!;
    expect(s.four.map((x) => x.id)).not.toContain("dodi");
    expect(s.four.map((x) => x.id)).not.toContain("dina");
  });

  it("is used after two in a row only when too few rested players are free", () => {
    // 5 ready: the pair (tired) + 3 rested: only 3 rested, so a match needs one of them anyway
    const players = [p("dodi", "B", { consecutiveGames: 2 }), p("dina", "B", { consecutiveGames: 2 }), p("a"), p("b"), p("c", "B", { consecutiveGames: 2 })];
    expect(requestStatus(pair, players, [])).toBeNull();
    expect(together(players, "dodi", "dina")).toBe(true);
  });

  it("never passes someone who must play: with more than two due first, they go first", () => {
    // 8 ready: must play after waiting 2 matches. Three others have waited 2.
    const players = [p("dodi"), p("dina"), p("a", "B", { skipped: 2 }), p("b", "B", { skipped: 2 }), p("c", "B", { skipped: 2 }), p("d"), p("e"), p("f")];
    expect(requestStatus(pair, players, [])).toBe("dueFirst");
    const four = buildSuggestion(players, [], [pair], [], 0)!.four.map((x) => x.id);
    for (const id of ["a", "b", "c"]) expect(four).toContain(id);
  });

  it("with two due players, the pair goes ahead and the two take the other side", () => {
    const players = [p("dodi"), p("dina"), p("a", "B", { skipped: 2 }), p("b", "B", { skipped: 2 }), p("c"), p("d"), p("e"), p("f")];
    expect(requestStatus(pair, players, [])).toBeNull();
    const s = buildSuggestion(players, [], [pair], [], 0)!;
    const sides = [s.team1, s.team2].map((t) => t.map((x) => x.id).sort().join());
    expect(sides).toContain("dina,dodi");
    expect(sides).toContain("a,b");
  });

  it("with a host on standby says so, and the host stays out while others can fill the court (QA TC-19)", () => {
    const players = [p("dodi", "B", { isHost: true }), p("dina"), ...["a", "b", "c", "d", "e", "f"].map((id) => p(id))];
    expect(requestStatus(pair, players, [])).toBe("host");
    expect(buildSuggestion(players, [], [pair], [], 0)!.four.map((x) => x.id)).not.toContain("dodi");
  });

  it("with a player resting, not checked in, on court or skipping, says why", () => {
    const base = [p("dodi"), p("dina"), ...["a", "b", "c", "d", "e", "f"].map((id) => p(id))];
    const set = (over: Partial<Player>) => base.map((x) => (x.id === "dodi" ? { ...x, ...over } : x));
    expect(requestStatus(pair, set({ status: "paused" }), [])).toBe("resting");
    expect(requestStatus(pair, set({ status: "expected" }), [])).toBe("notHere");
    expect(requestStatus(pair, set({ status: "left" }), [])).toBe("notHere");
    expect(requestStatus(pair, set({ skipNextRound: true }), [])).toBe("skipping");
    const onCourt = { id: "m1", round: 0, num: 1, courtId: "1", status: "in_progress" as const, t1: ["dodi", "a"] as [string, string], t2: ["b", "c"] as [string, string], s1: 0, s2: 0, elapsedAtTick0: 0 };
    expect(requestStatus(pair, base, [onCourt])).toBe("playing");
  });

  it("is kept when it can't be used: a request that waits isn't dropped from the list", () => {
    const players = [p("dodi", "B", { consecutiveGames: 2 }), p("dina", "B", { consecutiveGames: 2 }), ...["a", "b", "c", "d", "e", "f"].map((id) => p(id, "B", { skipped: 3 }))];
    // buildSuggestion never edits the list it is given, and the store only removes a pair when a match starts with it
    const list: [string, string][] = [pair];
    buildSuggestion(players, [], list, [], 0);
    expect(list).toEqual([pair]);
  });
});
