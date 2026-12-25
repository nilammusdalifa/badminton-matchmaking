import { describe, it } from "vitest";
import { summarize, type Scenario } from "./sim/night";

/** The matchmaking scorecard (audit, 2026-12-25): 100 seeded nights per case with the app's
 * default settings (Hard matches every 2nd round, Pair by form, Lock planned matches), results
 * that follow true tier, and the roster shuffled each night. Run with SCORECARD=1; it prints a
 * table (and SCORECARD_JSON=path also writes the numbers) so before and after can be compared. */
const NIGHTS = Number(process.env.SCORECARD_NIGHTS ?? 100);
const both = (opens: string, closes: string) => ({ opens, closes });
const two = [both("19:00", "22:00"), both("19:00", "22:00")];
// 170 minutes of court time
const three = [both("19:00", "21:50"), both("19:00", "21:50"), both("19:00", "21:50")];
const defaults: Partial<Scenario> = { planAhead: true, hardGames: true, hardEvery: 2, pairByForm: true, tierResults: true };

export const CASES: [string, Scenario][] = [
  ["8 on 2 courts", { players: 8, courts: two }],
  ["10 on 2 courts", { players: 10, courts: two }],
  ["11 on 2 courts (5A/3B/3C)", { players: 11, courts: two, levels: [5, 3, 3] }],
  ["12 on 2 courts", { players: 12, courts: two }],
  ["16 on 2 courts", { players: 16, courts: two }],
  ["12 on 3 courts", { players: 12, courts: three }],
  ["20 on 3 courts", { players: 20, courts: three }],
];

export function scorecard(newcomers?: Scenario["newcomers"]) {
  return CASES.map(([label, base]) => {
    const r = summarize({ ...defaults, ...base, ...(newcomers ? { newcomers } : {}) } as Scenario, NIGHTS, true);
    return {
      label,
      uneven: r.unevenShare,
      newFirstUneven: r.newFirstUnevenShare,
      maxWaitMin: r.maxWaitMin,
      p90WaitMin: r.p90WaitMin,
      waitMatches: r.wait,
      gap: r.gap,
      inARow: r.inARow,
      avoidableThird: r.avoidableThird,
      foursomes: r.foursomes,
      minFoursomes: r.minFoursomes,
      matches: r.matches,
      court2Changes: r.court2Changes,
    };
  });
}

describe("matchmaking scorecard", () => {
  it.runIf(process.env.SCORECARD)("report", async () => {
    const pct = (x: number) => (x * 100).toFixed(1) + "%";
    const confirmed = scorecard();
    const fresh = scorecard({ count: 2, confirm: "first" });
    const lines = [
      `${NIGHTS} nights per case, defaults, roster shuffled, results follow true tier`,
      "| Case | Uneven (confirmed) | Uneven (2 newcomers, confirmed after 1) | Newcomer 1st match uneven | Longest wait min (p90) | Longest wait matches | Games gap | Most in a row | Avoidable 3rd in a row | Foursomes avg (worst) | Matches avg | Court 2 changes |",
      "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ];
    confirmed.forEach((c, i) => {
      const n = fresh[i];
      lines.push(`| ${c.label} | ${pct(c.uneven)} | ${pct(n.uneven)} | ${pct(n.newFirstUneven)} | ${c.maxWaitMin} (${c.p90WaitMin}) | ${c.waitMatches} | ${c.gap} | ${c.inARow} | ${c.avoidableThird} | ${c.foursomes.toFixed(1)} (${c.minFoursomes}) | ${c.matches.toFixed(1)} | ${c.court2Changes} |`);
    });
    console.log(lines.join("\n"));
    if (process.env.SCORECARD_JSON) {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(process.env.SCORECARD_JSON, JSON.stringify({ confirmed, fresh }, null, 2));
    }
  }, 1_800_000);
});
