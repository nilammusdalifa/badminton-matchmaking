import { describe, expect, it } from "vitest";
import type { Court, Player, SkillLevel } from "../types";
import { copy } from "./copy";
import { buildSuggestion, courtSuggestions, makeBlankPlayer, planQueue, recomputePlayerStats } from "./session";

// TC-42: the card said "Teams balanced by tier" whatever the gap, even for B+D against B+B. When the listed tiers of the
// two teams are 2 or more points apart it now says the teams are uneven; otherwise the text is as before.
const mk = (id: string, level: SkillLevel, extra: Partial<Player> = {}): Player => ({ ...makeBlankPlayer(id, id, level, "ready"), ...extra });
const group = (levels: string, extra: (i: number) => Partial<Player> = () => ({})) => recomputePlayerStats([...levels].map((l, i) => mk("p" + i, l as SkillLevel, extra(i))), []);
const courts: Court[] = [{ id: "1", name: "Court 1" }, { id: "2", name: "Court 2" }];
const now = new Date(2026, 11, 26, 19, 30);

describe("the note under a match says whether the teams are balanced", () => {
  it("calls B+D against B+B uneven", () => {
    const s = buildSuggestion(group("BBBD"), [], [], [], 0)!;
    expect(s.balanceNote).toMatch(/^Teams are uneven \((B\+D vs B\+B|B\+B vs B\+D)\)/);
  });

  it("calls A+C against A+A uneven, as the tracker's second example", () => {
    const s = buildSuggestion(group("AAAC"), [], [], [], 0)!;
    expect(s.balanceNote).toMatch(/^Teams are uneven \((A\+C vs A\+A|A\+A vs A\+C)\)/);
  });

  it("keeps the text for teams one point apart or less", () => {
    expect(buildSuggestion(group("ABBC"), [], [], [], 0)!.balanceNote).toMatch(/^Teams balanced by tier \(/); // A+C v B+B, even
    expect(buildSuggestion(group("ABCC"), [], [], [], 0)!.balanceNote).toMatch(/^Teams balanced by tier \(/); // A+C v B+C, 1 apart
  });

  it("judges by the listed tier, not the halved one a guess counts for", () => {
    // a guessed A? counts 1.5 for the split, so the app puts it with the B against B+C (3.5 against 3); the card reads
    // B+A? against B+C, 5 against 3 as listed, and says so
    const players = group("ACBBBBBB", (i) => (i === 0 ? { tierUnconfirmed: true as const } : {}));
    const s = buildSuggestion(players.slice(0, 4), [], [], [], 0)!;
    expect(s.balanceNote).toMatch(/^Teams are uneven \(.*A\?.*\)/);
  });

  it("keeps a hard, lower or no-D label in front", () => {
    expect(copy.reason.uneven("No-D match · ", "A+C", "C+C")).toBe("No-D match · Teams are uneven (A+C vs C+C)");
    expect(copy.reason.balanced("No-D match · ", "A+C", "C+C")).toBe("No-D match · Teams balanced by tier (A+C vs C+C)");
  });

  it("keeps the form notes after it", () => {
    const players = ["B", "B", "B", "D"].map((l, i) => mk("p" + i, l as SkillLevel, i === 0 ? { form: "streak" as const } : {}));
    const s = buildSuggestion(players, [], [], [], 0)!;
    expect(s.balanceNote).toMatch(/^Teams are uneven .* · .*streak/);
  });

  it("does not call a match uneven when a host can even it out", () => {
    const players = group("BBBA", (i) => (i === 3 ? { isHost: true } : {}));
    // 4 listed hosts-aside players would be B+B v B+A; the host plays to the team, so there is nothing to call uneven
    const s = buildSuggestion(players, [], [], [], 0)!;
    expect(s.balanceNote).toMatch(/^Teams balanced by tier/);
  });

  it("says the same on a planned match and on a court's own offer", () => {
    // 8 players: AAAC and BBBD cannot both be even whichever way they are split together
    const players = group("AAACBBBD");
    const plan = planQueue({ players, matches: [], courts, requestedPairs: [], existing: [], now, enabled: true });
    const offers = courtSuggestions(courts, players, [], [], {}, now, plan);
    for (const note of [...plan.map((p) => p.balanceNote), ...Object.values(offers).map((o) => o?.balanceNote)]) {
      expect(note).toMatch(/^(Teams balanced by tier|Teams are uneven) \(/);
    }
    for (const item of plan) {
      const gap = Math.abs(item.team1.reduce((t, id) => t + { A: 3, B: 2, C: 1, D: 0 }[players.find((p) => p.id === id)!.level], 0) - item.team2.reduce((t, id) => t + { A: 3, B: 2, C: 1, D: 0 }[players.find((p) => p.id === id)!.level], 0));
      expect(item.balanceNote!.startsWith(gap >= 2 ? "Teams are uneven" : "Teams balanced by tier")).toBe(true);
    }
  });
});
