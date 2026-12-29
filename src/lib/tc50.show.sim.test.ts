import { it } from "vitest";
import { playNight, rng, type Scenario } from "./sim/night";
const two = [{ opens: "19:00", closes: "22:00" }, { opens: "19:00", closes: "22:00" }];
it.runIf(process.env.TC50SHOW)("show", () => {
  const sc = { planAhead: true, hardGames: true, hardEvery: 2, tierResults: true, players: 10, courts: two, hosts: process.env.HOSTS ? { count: 2, mode: "flag" } : undefined, matchMinutes: 18 } as Scenario;
  const random = rng(12345);
  for (let n = 0; n < 1; n++) {
    const night = playNight(sc, random, true);
    const byTime = new Map<number, string[]>();
    for (const s of night.starts) byTime.set(s.t, [...(byTime.get(s.t) ?? []), ...s.ids]);
    const rounds = [...byTime.entries()].sort((a, b) => a[0] - b[0]);
    const all = [...new Set(night.starts.flatMap((s) => s.ids))].sort();
    console.log("max in a row", night.maxInARow);
    for (const id of all) console.log(id.padEnd(4), rounds.map(([, ids]) => (ids.includes(id) ? "#" : ".")).join(""));
  }
});
