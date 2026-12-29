import { describe, it } from "vitest";
import { playNight, rng, summarize, type Scenario } from "./sim/night";

const both = (opens: string, closes: string) => ({ opens, closes });
const two = [both("19:00", "22:00"), both("19:00", "22:00")];
const defaults: Partial<Scenario> = { planAhead: true, hardGames: true, hardEvery: 2, tierResults: true };
const NIGHTS = Number(process.env.TC50_NIGHTS ?? 100);

const cases: [string, Scenario][] = [
  ["8 players + 2 hosts (flag)", { ...defaults, players: 10, courts: two, hosts: { count: 2, mode: "flag" } } as Scenario],
  ["8 players + 2 hosts (checkin)", { ...defaults, players: 10, courts: two, hosts: { count: 2, mode: "checkin" } } as Scenario],
  ["10 players, no hosts", { ...defaults, players: 10, courts: two } as Scenario],
  ["8 players + 2 hosts (flag), both courts finish together", { ...defaults, players: 10, courts: two, hosts: { count: 2, mode: "flag" }, matchMinutes: 18 } as Scenario],
  ["8 players + 2 hosts (checkin), both courts finish together", { ...defaults, players: 10, courts: two, hosts: { count: 2, mode: "checkin" }, matchMinutes: 18 } as Scenario],
  ["10 players, no hosts, both courts finish together", { ...defaults, players: 10, courts: two, matchMinutes: 18 } as Scenario],
];

describe("TC-50 measure", () => {
  it.runIf(process.env.TC50)("report", () => {
    for (const [label, sc] of cases) {
      const r = summarize(sc, NIGHTS, true);
      const random = rng(12345);
      const runs = Array.from({ length: NIGHTS }, () => playNight(sc, random, true).maxInARow).sort((a, b) => a - b);
      const dist: Record<number, number> = {};
      for (const x of runs) dist[x] = (dist[x] || 0) + 1;
      console.log(
        label,
        JSON.stringify({ worstInARow: r.inARow, dist, waitMatches: r.wait, p90Wait: r.p90WaitMin, maxWaitMin: r.maxWaitMin, gap: r.gap, avgGap: +r.avgGap.toFixed(2), uneven: +(r.unevenShare * 100).toFixed(1), matches: +r.matches.toFixed(2), foursomes: +r.foursomes.toFixed(1), avoidableThird: r.avoidableThird, hostGames: +r.hostGames.toFixed(1), otherGames: +r.otherGames.toFixed(1) }),
      );
    }
  }, 600_000);
});
