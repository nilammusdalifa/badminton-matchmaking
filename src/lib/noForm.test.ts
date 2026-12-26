import { describe, expect, it } from "vitest";
import type { Match, Player, SkillLevel } from "../types";
import * as session from "./session";
import { buildSuggestion, makeBlankPlayer, pickBalancedFoursome, recomputePlayerStats, splitPoints } from "./session";

// "Pair by form" is gone: a streak or a struggle no longer moves a player's team-balance points, adds a note to the match
// or shows as a tag. Teams are balanced by tier (a guessed tier counts as before) and nothing else.
const mk = (id: string, level: SkillLevel): Player => makeBlankPlayer(id, id, level, "ready");
const won = (n: number): Match => ({ id: "m" + (1_800_000_000_000 + n * 60000), round: 0, num: n, courtId: "1", status: "completed", t1: ["p0", "p1"], t2: ["p2", "p3"], s1: 21, s2: 10, elapsedAtTick0: 0 });

describe("pairing by form is gone", () => {
  it("a player's stats carry no form after three wins in a row", () => {
    const out = recomputePlayerStats([mk("p0", "B"), mk("p1", "B"), mk("p2", "B"), mk("p3", "B")], [won(1), won(2), won(3)]);
    for (const p of out) expect("form" in p).toBe(false);
  });

  it("splitPoints is the tier, whatever form a player has", () => {
    expect(splitPoints({ level: "C", form: "streak" } as never)).toBe(1);
    expect(splitPoints({ level: "C", form: "struggling" } as never)).toBe(1);
    expect(splitPoints({ level: "B", tierUnconfirmed: true, form: "streak" } as never)).toBe(1);
  });

  it("the split of a four does not depend on form", () => {
    const hot = { ...mk("c1", "C"), form: "streak" } as Player;
    const four = [mk("a", "A"), mk("b", "B"), hot, mk("c2", "C")];
    const plain = [mk("a", "A"), mk("b", "B"), mk("c1", "C"), mk("c2", "C")];
    const ids = (s: { team1: Player[]; team2: Player[] }) => [s.team1, s.team2].map((t) => t.map((p) => p.id).sort().join("+")).sort().join(" v ");
    expect(ids(pickBalancedFoursome(four))).toBe(ids(pickBalancedFoursome(plain)));
  });

  it("the note under a match does not name a player on a streak", () => {
    const players = recomputePlayerStats([mk("p0", "B"), mk("p1", "B"), mk("p2", "B"), mk("p3", "B")], [won(1), won(2), won(3)]);
    expect(buildSuggestion(players, [won(1), won(2), won(3)], [], [], 0)!.balanceNote).not.toMatch(/streak|struggling/);
  });

  it("the form helpers are gone", () => {
    const api = session as unknown as Record<string, unknown>;
    expect(api.formOf).toBeUndefined();
    expect(api.withoutForm).toBeUndefined();
    expect(api.FORM_NUDGE).toBeUndefined();
  });
});
