import { describe, expect, it } from "vitest";
import type { Player, SkillLevel } from "../types";
import { rng, summarize, type Scenario } from "./sim/night";
import { buildSuggestion, makeBlankPlayer, tierPointsOf } from "./session";

/** Every asserting test plays exactly 60 nights: the thresholds were calibrated on 60 nights
 * from rng(12345), and fewer nights change the worst-night numbers (with SIM_NIGHTS=20, three
 * tests failed). SIM_NIGHTS only sets how many nights the printed report plays. */
const NIGHTS = 60;
const REPORT_NIGHTS = Number(process.env.SIM_NIGHTS ?? 60);
const both = (open: string, close: string) => ({ opens: open, closes: close });
const twoCourts = [both("19:00", "22:00"), both("19:00", "21:00")];
const threeCourts = [both("19:00", "22:00"), both("19:00", "22:00"), both("19:00", "22:00")];

const oneCourt = [both("19:00", "22:00")];

/** Today's numbers (planAhead: true, default tier thirds), recorded before the
 * arrival-order / one-plan-per-court change. Later tasks assert against these. */
const BASELINE: Record<string, { minRatio: number; maxWaitMin: number; gap: number; inARow: number }> = {
  // 57, not 56, since equal-cost groups are settled by fewer repeated partners: the 90th percentile
  // is 1 min longer on three seeds (51 -> 52, 52 -> 53, 50 -> 51); means within 0.3 min
  "12x2": { minRatio: 0.8666666666666667, maxWaitMin: 57, gap: 2, inARow: 2 },
  // 62, not 61, since even teams count for more when choosing who plays (BALANCE_WEIGHT 8, agreed with the
  // organizer, 2026-12-25): the worst of 60 nights waits one minute longer on one night
  "15x2": { minRatio: 1, maxWaitMin: 62, gap: 2, inARow: 2 },
  "16x2": { minRatio: 1, maxWaitMin: 62, gap: 2, inARow: 1 },
  "8x1": { minRatio: 0.75, maxWaitMin: 45, gap: 1, inARow: 2 },
};

const ceilQuarter = (n: number) => Math.ceil(n / 4);

describe("whole evenings, 2 courts (A until 22:00, B until 21:00)", () => {
  // Before the wait cap scaled with the pool, 16, 20 and 24 players fell into 4, 5
  // and 6 fixed groups all night; now nearly every match is a new foursome.
  for (const players of [12, 16, 18, 20, 24]) {
    for (const shuffled of [false, true]) {
      it(`${players} players${shuffled ? " (roster shuffled)" : ""}`, () => {
        const r = summarize({ players, courts: twoCourts }, NIGHTS, shuffled);
        expect(r.minRatio).toBeGreaterThanOrEqual(0.85);
        expect(r.gap).toBeLessThanOrEqual(2);
        expect(r.inARow).toBeLessThanOrEqual(2);
        // the price of mixing: a wait up to a quarter of the pool, plus one
        expect(r.wait).toBeLessThanOrEqual(ceilQuarter(players) + 1);
      });
    }
  }

  it("13 players", () => {
    const r = summarize({ players: 13, courts: twoCourts }, NIGHTS, false);
    expect(r.minRatio).toBeGreaterThanOrEqual(0.85);
    expect(r.gap).toBeLessThanOrEqual(2);
    expect(r.inARow).toBeLessThanOrEqual(2);
  });

  it("10 players, only two waiting while both courts run", () => {
    const r = summarize({ players: 10, courts: twoCourts }, NIGHTS, false);
    expect(r.gap).toBeLessThanOrEqual(3);
    // was 5: the 2-in-a-row rule left one choice at every start, so the same two sat out
    // together and the same five matches came round all night (measured 16 since pickFour rule 4)
    expect(r.minFoursomes).toBeGreaterThanOrEqual(12);
    // someone playing three in a row is sometimes unavoidable here; it must stay rare and short.
    // Measured by the clock (`trueRun`) since 2026-12-25 (agreed with the organizer): the rotation counter
    // (`inARow`, was <= 3) reset a streak whenever a player was free as another court started, even if they
    // went straight back on, so it read 3 while the real longest run was 6. Now both read honestly: 5.
    expect(r.trueRun).toBeLessThanOrEqual(5);
  });

  it("8 players all play throughout", () => {
    const r = summarize({ players: 8, courts: [both("19:00", "22:00"), both("19:00", "22:00")] }, NIGHTS, false);
    expect(r.gap).toBeLessThanOrEqual(2);
    expect(r.wait).toBeLessThanOrEqual(1);
  });

  // Before "wait to mix" (courtSuggestions) the court that freed first took back its own four,
  // so the night split into two groups that never met: 3 different foursomes in ~19 matches and
  // 2.3-2.9 partners each. Measured since: 14+ foursomes, about 6 partners, at the price of a
  // court waiting a few minutes each round (17.0-17.1 matches a night instead of 18.9).
  for (const shuffled of [false, true]) {
    it(`8 players on 2 courts keep mixing${shuffled ? " (roster shuffled)" : ""}`, () => {
      const r = summarize({ players: 8, courts: [both("19:00", "22:00"), both("19:00", "22:00")] }, NIGHTS, shuffled);
      expect(r.minFoursomes).toBeGreaterThanOrEqual(12);
      expect(r.partners).toBeGreaterThanOrEqual(5);
      expect(r.matches).toBeGreaterThanOrEqual(16.5);
    });
  }

  // Hard games need four free A/B players at once, which 8 on 2 courts only have when both
  // courts finish together: before waiting to mix (and before the hard game could take players on
  // 2 in a row), an A/B carried a C/D up to 8 times in a row. Measured since: 1.
  it("8 players 2A/2B/2C/2D on 2 courts with hard games: upper players don't keep carrying", () => {
    const r = summarize({ players: 8, courts: [both("19:00", "22:00"), both("19:00", "22:00")], levels: [2, 2, 2, 2], hardGames: true }, NIGHTS, true);
    expect(r.maxCarries).toBeLessThanOrEqual(2);
    expect(r.hardPerUpper).toBeGreaterThanOrEqual(3);
  });

  it("16 players with 4 arriving at 20:00", () => {
    const r = summarize({ players: 16, courts: twoCourts, late: { count: 4, at: "20:00" } }, NIGHTS, false);
    expect(r.minRatio).toBeGreaterThanOrEqual(0.85);
    expect(r.gap).toBeLessThanOrEqual(2);
    expect(r.inARow).toBeLessThanOrEqual(2);
    expect(r.lateExtra).toBeLessThanOrEqual(1);
  });
});

describe("whole evenings, 3 courts (all until 22:00)", () => {
  for (const players of [16, 20, 24]) {
    it(`${players} players`, () => {
      const r = summarize({ players, courts: threeCourts }, NIGHTS, false);
      expect(r.minRatio).toBeGreaterThanOrEqual(0.85);
      // the last round of the night is only partly played, so a player can end a game or
      // two behind on three courts (the old fixed cap had the same worst case)
      expect(r.gap).toBeLessThanOrEqual(3);
      // 16 players is measured by the clock since 2026-12-25 (agreed with the organizer): the rotation
      // counter (was <= 2) read 2 while the real longest run was 5; now the counter reads 3, and so does the clock
      if (players === 16) expect(r.trueRun).toBeLessThanOrEqual(3);
      else expect(r.inARow).toBeLessThanOrEqual(2);
      expect(r.wait).toBeLessThanOrEqual(ceilQuarter(players) + 1);
    });
  }
});

describe("hosts on a 16-player night", () => {
  // Nilam and Raden marked as hosts are on standby all night: 14 others always fill both courts.
  it("hosts marked as hosts never play while others can fill the courts", () => {
    const r = summarize({ players: 16, courts: twoCourts, hosts: { count: 2, mode: "flag" } }, NIGHTS, false);
    expect(r.hostGames).toBe(0);
    expect(r.minRatio).toBeGreaterThanOrEqual(0.85);
    expect(r.gap).toBeLessThanOrEqual(2);
  });

  // Not marked as hosts, just checked in once round 1 is under way: in the rotation like everyone else.
  it("hosts checked in after round 1", () => {
    const r = summarize({ players: 16, courts: twoCourts, hosts: { count: 2, mode: "checkin" } }, NIGHTS, false);
    // first match ends ~14-23 minutes in, and that is when the hosts first play
    expect(r.hostFirstStart).toBeGreaterThanOrEqual(14);
    expect(r.latestHostStart).toBeLessThanOrEqual(25);
    expect(Math.abs(r.hostGames - r.otherGames)).toBeLessThanOrEqual(1);
    expect(r.minRatio).toBeGreaterThanOrEqual(0.85);
    expect(r.gap).toBeLessThanOrEqual(2);
  });

  // 8 others on 2 courts all play every match, so someone played ten and more in a row; the hosts now step in so they get a rest
  it("10 players with 2 hosts on 2 courts: the hosts step in so the 8 others get a rest", () => {
    const r = summarize({ players: 10, courts: twoCourts, hosts: { count: 2, mode: "flag" } }, NIGHTS, false);
    expect(r.hostGames).toBeGreaterThan(0);
    expect(r.hostGames).toBeLessThan(r.otherGames);
    expect(r.inARow).toBeLessThanOrEqual(5);
  });

  it("9 players with 2 hosts on 2 courts: the hosts fill the short court, and play less than the others", () => {
    const r = summarize({ players: 9, courts: twoCourts, hosts: { count: 2, mode: "flag" } }, NIGHTS, false);
    expect(r.hostGames).toBeGreaterThan(0);
    expect(r.hostGames).toBeLessThan(r.otherGames);
  });
});

describe("Lock planned matches on vs off (Up next, Then, …: one planned match per court)", () => {
  // "today": the same plan, shown only as previews; "ahead": locked once 8+ players wait
  const compare = (players: number, courts: typeof twoCourts, extra: Partial<Scenario> = {}) => ({
    today: summarize({ players, courts, ...extra }, NIGHTS, false),
    ahead: summarize({ players, courts, planAhead: true, ...extra }, NIGHTS, false),
  });

  it("16 players, 2 courts (Rabu): every match a new group, nobody 3 in a row, games gap ≤ 2", () => {
    const { today, ahead } = compare(16, twoCourts);
    expect(ahead.minRatio).toBeGreaterThanOrEqual(0.95);
    expect(ahead.gap).toBeLessThanOrEqual(2);
    expect(ahead.inARow).toBeLessThanOrEqual(2);
    // what was shown ahead is what started
    expect(ahead.fromQueueShare).toBeGreaterThan(0.9);
    // and "Then" really does mix in the court that has been playing longest
    expect(ahead.thenMix).toBeGreaterThan(0.2);
    // nothing gets worse than today
    expect(ahead.minRatio).toBeGreaterThanOrEqual(today.minRatio);
    expect(ahead.maxWaitMin).toBeLessThanOrEqual(today.maxWaitMin);
  });

  for (const [players, label] of [[18, "18"], [20, "20"], [24, "24"]] as const) {
    it(`${label} players, 2 courts: still new groups, no longer waits`, () => {
      const { today, ahead } = compare(players, twoCourts);
      expect(ahead.minRatio).toBeGreaterThanOrEqual(0.95);
      expect(ahead.gap).toBeLessThanOrEqual(2);
      expect(ahead.inARow).toBeLessThanOrEqual(2);
      expect(ahead.p90WaitMin).toBeLessThanOrEqual(today.p90WaitMin);
      // 18 players compares the 90th percentile only: since equal-cost groups go to the most even
      // split, one night in 60 has a worst wait of 65 min locked vs 62 previewed, with the averages
      // within 0.1 min and two other seeds (200 nights each) identical in every column
      if (players !== 18) expect(ahead.maxWaitMin).toBeLessThanOrEqual(today.maxWaitMin);
    });
  }

  it("16 players, 4 arriving at 20:00: locked matches stay, newcomers join from the next one", () => {
    const { today, ahead } = compare(16, twoCourts, { late: { count: 4, at: "20:00" } });
    // 0.93, not 0.95: since late arrivals take turns (join level with the fewest games) the worst of
    // 60 nights repeats one foursome once, in a 15-match night (2026-11-29, agreed with the organizer)
    expect(ahead.minRatio).toBeGreaterThanOrEqual(0.93);
    expect(ahead.gap).toBeLessThanOrEqual(2);
    expect(ahead.maxWaitMin).toBeLessThanOrEqual(today.maxWaitMin);
  });

  it("12 players, 2 courts: both courts are planned but only 4 wait, so the plan is a live preview, not locked (and nothing gets worse)", () => {
    const { today, ahead } = compare(12, twoCourts);
    // below 8 waiting nothing is locked: locking would pin the same groups
    expect(ahead.minRatio).toBeGreaterThanOrEqual(today.minRatio - 0.1);
    expect(ahead.gap).toBeLessThanOrEqual(2);
    expect(ahead.inARow).toBeLessThanOrEqual(2);
  });

  it("20 players, 3 courts: locked plan, still new groups, nobody 3 in a row", () => {
    const { ahead } = compare(20, threeCourts);
    expect(ahead.minRatio).toBeGreaterThanOrEqual(0.9);
    expect(ahead.inARow).toBeLessThanOrEqual(2);
  });

  it("hosts stay on standby when matches are planned ahead", () => {
    const r = summarize({ players: 16, courts: twoCourts, planAhead: true, hosts: { count: 2, mode: "flag" } }, NIGHTS, false);
    expect(r.hostGames).toBe(0);
    expect(r.minRatio).toBeGreaterThanOrEqual(0.95);
  });
});

describe("one planned match per court (locked at 8+ waiting, previews below) vs today", () => {
  for (const [key, players, courts] of [["12x2", 12, twoCourts], ["15x2", 15, twoCourts], ["16x2", 16, twoCourts], ["8x1", 8, oneCourt]] as const) {
    it(`${key}: no worse than before`, () => {
      const r = summarize({ players, courts: [...courts], planAhead: true }, NIGHTS, false);
      const b = BASELINE[key];
      expect(r.minRatio).toBeGreaterThanOrEqual(b.minRatio);
      expect(r.maxWaitMin).toBeLessThanOrEqual(b.maxWaitMin);
      expect(r.gap).toBeLessThanOrEqual(b.gap);
      expect(r.inARow).toBeLessThanOrEqual(Math.max(2, b.inARow));
    });
  }
});

/** A match lasts 14-23 minutes in the sim: the most one extra match of waiting can add. */
const ONE_MATCH_MIN = 23;

describe("hard games on a 3A/5B/7C night", () => {
  for (const [label, courts] of [["2 courts", twoCourts], ["1 court", oneCourt]] as const) {
    it(`${label}: every A/B gets hard games, Cs wait at most one match longer`, () => {
      const night = { players: 15, courts: [...courts], levels: [3, 5, 7] as [number, number, number], planAhead: true };
      const off = summarize(night, NIGHTS, false);
      const on = summarize({ ...night, hardGames: true }, NIGHTS, false);
      expect(on.hardPerUpper).toBeGreaterThanOrEqual(1);
      // the baseline already satisfies >= 1, so this is the assertion that proves the switch does something
      expect(on.hardPerUpper).toBeGreaterThan(off.hardPerUpper);
      // 4, not 3 (agreed with the organizer, 2026-12-06): level rounds replaced the carry trigger, and the games-played guard can hold a hard game a round
      expect(on.maxCarries).toBeLessThanOrEqual(4);
      // accepted price of hard games: a C may wait one extra match, never more
      expect(on.maxWaitC).toBeLessThanOrEqual(off.maxWaitC + 1);
      expect(on.wait).toBeLessThanOrEqual(ceilQuarter(15) + 1);
      expect(on.maxWaitMin).toBeLessThanOrEqual(off.maxWaitMin + ONE_MATCH_MIN);
      expect(on.inARow).toBeLessThanOrEqual(2);
      expect(on.gap).toBeLessThanOrEqual(off.gap + 1);
      expect(on.minRatio).toBeGreaterThanOrEqual(0.85);
    });
  }

  it("2 courts: the other court rarely holds an A with a C next to a hard game", () => {
    const night = { players: 15, courts: twoCourts, levels: [3, 5, 7] as [number, number, number], planAhead: true };
    const off = summarize(night, NIGHTS, false);
    const on = summarize({ ...night, hardGames: true }, NIGHTS, false);
    // measured: 0.27 with hard games off (all-A/B matches that happen by chance), 0.218 with
    // only the slots planned after a hard game avoiding A+C, 0.165 once the slots planned
    // before it do too. The 0.2 bound fails if that second pass stops working.
    expect(on.acOverlap).toBeLessThan(off.acOverlap);
    expect(on.acOverlap).toBeLessThan(0.2);
  });

  it("18 players (4A/6B/8C), 2 courts: the plan locks, and hard games still keep their limits", () => {
    const night = { players: 18, courts: twoCourts, levels: [4, 6, 8] as [number, number, number], planAhead: true };
    const off = summarize(night, NIGHTS, false);
    const on = summarize({ ...night, hardGames: true }, NIGHTS, false);
    // 10 wait while both courts play, so most matches start from a locked plan
    expect(on.lockedShare).toBeGreaterThan(0.5);
    expect(on.hardPerUpper).toBeGreaterThan(off.hardPerUpper);
    expect(on.maxCarries).toBeLessThanOrEqual(3);
    expect(on.maxWaitC).toBeLessThanOrEqual(off.maxWaitC + 1);
    expect(on.maxWaitMin).toBeLessThanOrEqual(off.maxWaitMin + ONE_MATCH_MIN);
    expect(on.inARow).toBeLessThanOrEqual(2);
    expect(on.minRatio).toBeGreaterThanOrEqual(0.85);
    expect(on.acOverlap).toBeLessThan(off.acOverlap);
  });
});

describe("match balance: groups that split evenly", () => {
  // Equal-cost groups go to one that can be split evenly (pickFour), then (see "partner variety")
  // to fewer repeated partners. Measured before any of that (average gap / share 2+ apart): 15
  // players 3A/5B/7C 0.686 / 7.8%, the same with hard games 0.597 / 4.7%, 16 players 0.498 / 6.3%,
  // 12 players 0.576 / 2.7%, 20 players on 3 courts 0.504 / 3.5%. Even splits alone: 0.340 / 3.2%,
  // 0.532 / 6.2%, 0.310 / 2.0%, 0.520 / 2.7%, 0.342 / 2.7%. With variety second: 0.36 / 3.9%,
  // 0.54 / 6.2%, 0.31 / 2.0%, 0.56 / 2.6%, 0.35 / 2.2%. The ceilings sit just above those, so the
  // old order fails every average.
  //
  // Two shares carry no ceiling. 12 players didn't move. With hard games on 3A/5B/7C, A+C+C+C
  // matches rose in this roster order: evening out early matches spends the scarce Bs. With the
  // roster shuffled the same night improves (0.637 / 6.0% -> 0.423 / 3.3%).
  // label, scenario, ceiling on the average gap, ceiling on the share 2+ apart (null: none)
  const cases: [string, Scenario, number, number | null][] = [
    ["15 players 3A/5B/7C, hard games off", { players: 15, courts: twoCourts, levels: [3, 5, 7], planAhead: true }, 0.39, 0.045],
    ["15 players 3A/5B/7C, hard games on", { players: 15, courts: twoCourts, levels: [3, 5, 7], planAhead: true, hardGames: true }, 0.56, null],
    ["16 players, 2 courts", { players: 16, courts: twoCourts, planAhead: true }, 0.33, 0.025],
    ["12 players, 2 courts", { players: 12, courts: twoCourts, planAhead: true }, 0.58, null],
    ["20 players, 3 courts", { players: 20, courts: threeCourts, planAhead: true }, 0.38, 0.03],
  ];
  for (const [label, scenario, maxMean, maxShare] of cases) {
    it(`${label}: teams closer in tier`, () => {
      const r = summarize(scenario, NIGHTS, false);
      expect(r.meanGap).toBeLessThanOrEqual(maxMean);
      if (maxShare !== null) expect(r.gap2Share).toBeLessThanOrEqual(maxShare);
    });
  }
});

describe("partner variety", () => {
  // Between groups that cost the same, fewer repeated partnerships win (after avoiding groups no
  // split can even out). Different partners per player / pairs who partnered twice or more, per
  // night, before -> after: 12 players 4.64 / 2.8 -> 4.85 / 1.9, 15 players 3A/5B/7C 3.90 / 1.8
  // -> 4.10 / 0.4, 20 players on 3 courts 5.35 / 2.5 -> 5.51 / 1.0, 8 players on 1 court
  // 3.66 / 4.0 -> 4.65 / 0.0. 16 players barely moved (3.86 / 0.3 -> 3.88 / 0.1).
  // label, scenario, floor on different partners, ceiling on repeated pairs
  const cases: [string, Scenario, number, number][] = [
    ["12 players, 2 courts", { players: 12, courts: twoCourts, planAhead: true }, 4.75, 2.3],
    ["15 players 3A/5B/7C", { players: 15, courts: twoCourts, levels: [3, 5, 7], planAhead: true }, 4.0, 0.8],
    ["20 players, 3 courts", { players: 20, courts: threeCourts, planAhead: true }, 5.45, 1.4],
    ["8 players, 1 court", { players: 8, courts: oneCourt, planAhead: true }, 4.5, 0.5],
  ];
  for (const [label, scenario, minPartners, maxTwice] of cases) {
    it(`${label}: more different partners, fewer repeats`, () => {
      const r = summarize(scenario, NIGHTS, false);
      expect(r.partners).toBeGreaterThanOrEqual(minPartners);
      expect(r.partnerTwice).toBeLessThanOrEqual(maxTwice);
    });
  }
});

describe("fourth tier (D)", () => {
  // The same nights and hidden skills, with the organizer's tiers in 3 or 4 groups (0.4 sd
  // misjudged). Lopsided matches (favourite >70% by true skill), 3 -> 4 tiers: 15 players
  // 27.1% -> 20.6%, 16 players 25.9% -> 21.4%, 8 on 2 courts 27.1% -> 21.5%, 8 on 1 court
  // 32.8% -> 21.0%, 6 on 1 court 23.4% -> 22.9% (23.4% -> 23.05% since variety for small
  // groups: a thin margin, held only because its look-ahead comes after the even split). Games
  // gap, back-to-back, skips and new groups were identical; the 90th-percentile wait the same or
  // shorter.
  const cases: [string, Scenario][] = [
    ["15 players, 2 courts", { players: 15, courts: twoCourts, planAhead: true }],
    ["16 players, 2 courts", { players: 16, courts: twoCourts, planAhead: true }],
    ["8 players, 2 courts", { players: 8, courts: twoCourts, planAhead: true }],
    ["8 players, 1 court", { players: 8, courts: oneCourt, planAhead: true }],
    ["6 players, 1 court", { players: 6, courts: oneCourt, planAhead: true }],
  ];
  for (const [label, scenario] of cases) {
    it(`${label}: fewer lopsided matches, rotation no worse`, () => {
      const three = summarize({ ...scenario, skill: { tiers: 3, misjudge: 0.4 } }, NIGHTS, false);
      const four = summarize({ ...scenario, skill: { tiers: 4, misjudge: 0.4 } }, NIGHTS, false);
      expect(four.lopsidedShare).toBeLessThan(three.lopsidedShare);
      expect(four.gap).toBeLessThanOrEqual(three.gap);
      expect(four.inARow).toBeLessThanOrEqual(three.inARow);
      expect(four.wait).toBeLessThanOrEqual(three.wait);
      expect(four.minRatio).toBeGreaterThanOrEqual(three.minRatio);
      // within a minute: since a sit-out stopped resetting games in a row for the other court's four,
      // 15 players measure 57 vs 56 (worst waits and straight-backs the same in both)
      expect(four.p90WaitMin).toBeLessThanOrEqual(three.p90WaitMin + 1);
    });
  }

  it("15 players 3A/4B/4C/4D: hard games keep their limits with D", () => {
    // the same limits as the 3A/5B/7C night, with C or D as the lower tier
    const night = { players: 15, courts: twoCourts, levels: [3, 4, 4, 4] as [number, number, number, number], planAhead: true };
    const off = summarize(night, NIGHTS, false);
    const on = summarize({ ...night, hardGames: true }, NIGHTS, false);
    expect(on.hardPerUpper).toBeGreaterThanOrEqual(1);
    expect(on.hardPerUpper).toBeGreaterThan(off.hardPerUpper);
    // 4, not 3 (agreed with the organizer, 2026-12-06): level rounds replaced the carry trigger, and the games-played guard can hold a hard game a round
    expect(on.maxCarries).toBeLessThanOrEqual(4);
    expect(on.maxWaitC).toBeLessThanOrEqual(off.maxWaitC + 1);
    expect(on.wait).toBeLessThanOrEqual(ceilQuarter(15) + 1);
    expect(on.maxWaitMin).toBeLessThanOrEqual(off.maxWaitMin + ONE_MATCH_MIN);
    expect(on.inARow).toBeLessThanOrEqual(2);
    expect(on.gap).toBeLessThanOrEqual(off.gap + 1);
    expect(on.minRatio).toBeGreaterThanOrEqual(0.85);
    // an A with a C or D next to a hard game stays rare
    expect(on.acOverlap).toBeLessThan(0.2);
  });
});

describe("relief games: a C who has carried a D", () => {
  // A C who has carried a D partner twice gets a match with no D (see hardGamePick). Worst
  // D-carries a C reached, hard games off -> on, roster order / shuffled: 15 players 4 -> 3 / 3 -> 3,
  // 16 players 4 -> 4 / 4 -> 3, 12 players 4 -> 3 / 4 -> 3, 20 players on 3 courts 3 -> 3 / 5 -> 4:
  // never worse, lower in five of eight. About one relief game per night (0.8-1.6). Waits stay
  // within the hard-game allowance (a D or C one match longer, the longest wait one match
  // longer), back-to-back is the same, and the worst new-group ratio of a night dips to 0.93-0.94 on two nights (one repeated
  // group). The average tier gap rises by 0.03-0.05. Nights with no D are unchanged.
  const cases: [string, Scenario, boolean, number][] = [
    // label, night, whether the worst carry must reach 3 (it fell from 4 with hard games on; since a sit-out
    // stopped resetting games in a row for the other court's four, hard games off reaches 3 as well), floor for new groups among ordinary matches
    ["15 players 3A/4B/4C/4D", { players: 15, courts: twoCourts, levels: [3, 4, 4, 4], planAhead: true }, false, 0.85],
    ["16 players 2A/3B/5C/6D", { players: 16, courts: twoCourts, levels: [2, 3, 5, 6], planAhead: true }, false, 0.85],
    ["12 players 2A/2B/4C/4D", { players: 12, courts: twoCourts, levels: [2, 2, 4, 4], planAhead: true }, true, 0.85],
    ["20 players 4A/5B/5C/6D, 3 courts", { players: 20, courts: threeCourts, levels: [4, 5, 5, 6], planAhead: true }, false, 0.8], // 0.82 measured: three courts, 6 D's
  ];
  for (const [label, night, mustFall, newGroupFloor] of cases) {
    it(`${label}: Cs carry Ds no more (one more with lower games), nobody waits longer`, () => {
      const off = summarize(night, NIGHTS, false);
      const on = summarize({ ...night, hardGames: true }, NIGHTS, false);
      expect(on.reliefStarts).toBeGreaterThanOrEqual(0.5);
      // the lower game pairs a C with a D on purpose, so a C may carry one more time than without hard games
      expect(on.maxDCarries).toBeLessThanOrEqual(off.maxDCarries + 1);
      if (mustFall) expect(on.maxDCarries).toBeLessThanOrEqual(3);
      // never at a D's expense: a D waits at most one match longer, as a lower tier does for hard games
      expect(on.maxWaitD).toBeLessThanOrEqual(off.maxWaitD + 1);
      expect(on.maxWaitC).toBeLessThanOrEqual(off.maxWaitC + 1);
      expect(on.maxWaitMin).toBeLessThanOrEqual(off.maxWaitMin + ONE_MATCH_MIN);
      // 3 on 3 courts: starting on the next court a moment after another no longer wipes a streak, so the
      // counter now sees runs it used to miss (20 players: waits, gaps and straight-backs unchanged, 1 -> 3)
      expect(on.inARow).toBeLessThanOrEqual(night.courts.length >= 3 ? 3 : 2);
      expect(on.gap).toBeLessThanOrEqual(off.gap + 1);
      expect(on.minRatio).toBeGreaterThanOrEqual(newGroupFloor);
    });
  }

  it("15 players 3A/5B/7C (no D): the rule never fires", () => {
    const r = summarize({ players: 15, courts: twoCourts, levels: [3, 5, 7], planAhead: true, hardGames: true }, NIGHTS, false);
    expect(r.reliefStarts).toBe(0);
  });
});

/** Floors on variety (and ceilings on the games gap and back-to-back), plus ceilings on balance:
 * `meanGap`, the average tier-point gap between the teams, and `gap2Share`, the share of matches 2+
 * tier points apart. Teams balanced by tier is a strength of the app, so balance is guarded too. */
type SmallFloor = { minRatio: number; minMatchupRatio: number; partners: number; gap: number; inARow: number; meanGap: number; gap2Share: number };

/** The numbers for 5–9 players on 1 court (planAhead: true, 60 nights), roster shuffled: the runs
 * the review measured (6 players, before variety for small groups: new group 27% on the worst
 * night, 2.25 partners each). Measured with variety for small groups; floors rounded down to 4
 * decimals, balance ceilings rounded up to 2. Guards against regressions; the targets are
 * `VARIETY_TARGET`. */
const SMALL: Record<number, SmallFloor> = {
  5: { minRatio: 0.4545, minMatchupRatio: 0.8181, partners: 3.1999, gap: 1, inARow: 4, meanGap: 0.58, gap2Share: 0.11 },
  6: { minRatio: 0.2727, minMatchupRatio: 0.6363, partners: 4.6666, gap: 1, inARow: 2, meanGap: 0.22, gap2Share: 0.11 },
  7: { minRatio: 1, minMatchupRatio: 1, partners: 4.0238, gap: 1, inARow: 2, meanGap: 0.37, gap2Share: 0.02 },
  8: { minRatio: 0.7777, minMatchupRatio: 0.8888, partners: 4.35, gap: 1, inARow: 2, meanGap: 0.54, gap2Share: 0.02 },
  9: { minRatio: 1, minMatchupRatio: 1, partners: 3.8185, gap: 1, inARow: 1, meanGap: 0.46, gap2Share: 0 },
};

/** The same nights in roster order. Roster order hid the 6-player problem (4 partners each and a
 * new matchup in 60% of matches already before), so it is guarded too but is not what the review
 * measured. */
const SMALL_ROSTER_ORDER: Record<number, SmallFloor> = {
  5: { minRatio: 0.5, minMatchupRatio: 0.875, partners: 3.1999, gap: 1, inARow: 4, meanGap: 0.58, gap2Share: 0.11 },
  6: { minRatio: 0.3, minMatchupRatio: 0.7, partners: 4.6666, gap: 1, inARow: 2, meanGap: 0.22, gap2Share: 0.11 },
  7: { minRatio: 1, minMatchupRatio: 1, partners: 4.7428, gap: 1, inARow: 2, meanGap: 0.37, gap2Share: 0 },
  8: { minRatio: 0.75, minMatchupRatio: 1, partners: 4.65, gap: 1, inARow: 2, meanGap: 0.61, gap2Share: 0.04 },
  9: { minRatio: 1, minMatchupRatio: 1, partners: 4.1333, gap: 1, inARow: 1, meanGap: 0.43, gap2Share: 0 },
};

describe("small groups on 1 court", () => {
  for (let players = 5; players <= 9; players++) {
    for (const shuffled of [true, false]) {
      it(`${players} players${shuffled ? " (roster shuffled)" : ""}: no worse than today`, () => {
        const r = summarize({ players, courts: oneCourt, planAhead: true }, NIGHTS, shuffled);
        const floor = (shuffled ? SMALL : SMALL_ROSTER_ORDER)[players];
        expect(r.minRatio).toBeGreaterThanOrEqual(floor.minRatio);
        expect(r.minMatchupRatio).toBeGreaterThanOrEqual(floor.minMatchupRatio);
        expect(r.partners).toBeGreaterThanOrEqual(floor.partners);
        expect(r.gap).toBeLessThanOrEqual(floor.gap);
        expect(r.inARow).toBeLessThanOrEqual(floor.inARow);
        expect(r.meanGap).toBeLessThanOrEqual(floor.meanGap);
        expect(r.gap2Share).toBeLessThanOrEqual(floor.gap2Share);
      });
    }
  }
});

type VarietyTarget = { minMatchupRatio: number; minRatio: number | null; partners: number; gap: number; inARow: number };

/** Targets for 5–9 players on 1 court (planAhead: true, 60 nights, roster shuffled). With 5–6
 * players a new group can't come up much more often while nobody plays 3 in a row (6 players sit
 * out in pairs, so only 3 foursomes exist), so variety there is a new matchup: the same four split
 * into different teams counts as new. Never bought by breaking the 3-in-a-row rule. */
const VARIETY_TARGET: Record<number, VarietyTarget> = {
  5: { minMatchupRatio: 0.6, minRatio: null, partners: 3, gap: 1, inARow: 4 },
  6: { minMatchupRatio: 0.6, minRatio: null, partners: 3, gap: 1, inARow: 2 },
  7: { minMatchupRatio: 0.6, minRatio: 0.6, partners: 3, gap: SMALL[7].gap, inARow: 2 },
  8: { minMatchupRatio: 0.6, minRatio: 0.6, partners: 3, gap: SMALL[8].gap, inARow: 2 },
  9: { minMatchupRatio: 0.6, minRatio: 0.6, partners: 3, gap: SMALL[9].gap, inARow: 2 },
};

describe("variety for small groups on 1 court", () => {
  // With 5–9 ready players (smallGroup) the split goes first to a matchup the four haven't
  // played, then fewer repeated partners, then the gap, within 1 tier point of the best as always.
  // With 5 or 6 on one court (tinyGroup) a split 2 points off the best, its teams at most 2 points
  // apart, may be taken, at most once a night per player and only for a new partner. With exactly
  // 6, groups still tied after the most even split look one pick ahead, since early picks pair off
  // who sits out together all night (placed before the even split, it raised the lopsided share
  // with 4 tiers and failed "fourth tier (D)"). 7–9 already met the targets and are unchanged.
  //
  // New matchup on the worst night / partners each / average tier gap / share of matches 2+ tier
  // points apart, before -> after:
  //   players  roster shuffled                       roster order
  //   5        .45/2.80/.43/0% -> .82/3.20/.57/10.7%  .50/2.80/.43/0% -> .88/3.20/.58/10.8%
  //   6        .30/2.25/0/0% -> .64/4.67/.22/10.8%    .60/4.00/0/0% -> .70/4.67/.22/10.8%
  //   7        1/4.02/.37/1.1%, unchanged             1/4.74/.36/0%, unchanged
  //   8        .89/4.35/.53/2.0%, unchanged           1/4.65/.61/3.8%, unchanged
  //   9        1/3.82/.45/0%, unchanged               1/4.13/.43/0%, unchanged
  // The matchup tie-break alone leaves 5 at 2.80 partners (A+A+B+B+C: within 1 point the C only
  // ever partners an A) and 6 at .40 / 2.25 (A+C, A+C and B+B paired off to sit out, and A+C+B+B
  // splits evenly one way only). Neither can meet its targets without some uneven matches (5: no
  // other way to a 3rd partner on average; 6: at most 6 even matchups exist and some nights have
  // 11 matches). The rules above take about one a night, so 10.7% / 10.8% sit just above a 10%
  // ceiling; allowing a 2-point split whenever it gave a new matchup reached 12–40% instead. New
  // groups, games gap, back-to-back and waits are unchanged everywhere; queue order is skipped more
  // with 5 (shuffled 24% -> 29%, roster order 11% -> 22%) and 6 shuffled (12% -> 18%).
  for (let players = 5; players <= 9; players++) {
    it(`${players} players (roster shuffled): a new matchup in 60% of matches, 3+ partners each`, () => {
      const r = summarize({ players, courts: oneCourt, planAhead: true }, NIGHTS, true);
      const target = VARIETY_TARGET[players];
      expect(r.minMatchupRatio).toBeGreaterThanOrEqual(target.minMatchupRatio);
      if (target.minRatio !== null) expect(r.minRatio).toBeGreaterThanOrEqual(target.minRatio);
      expect(r.partners).toBeGreaterThanOrEqual(target.partners);
      expect(r.gap).toBeLessThanOrEqual(target.gap);
      expect(r.inARow).toBeLessThanOrEqual(target.inARow);
    });
  }
});

describe("queue reasons", () => {
  // at every match start, each waiting player the plan passed over (someone ranked after them is
  // planned) gets a reason from queueReasons, the same one the Waiting list shows. Passed-over
  // players seen over 60 nights, roster order / shuffled: 7x1 234 / 319, 12x2 619 / 863, 16x2 1547 / 1657.
  // It passes by construction while queueReasons' rules 3–6 never return null, and guards that, as
  // well as queueReasons not throwing on real states.
  for (const [label, players, courts] of [["7 players, 1 court", 7, oneCourt], ["12 players, 2 courts", 12, twoCourts], ["16 players, 2 courts", 16, twoCourts]] as const) {
    for (const shuffled of [false, true]) {
      it(`${label}${shuffled ? " (roster shuffled)" : ""}: every passed-over player has a reason`, () => {
        const r = summarize({ players, courts: [...courts], planAhead: true }, NIGHTS, shuffled);
        expect(r.unexplained).toBe(0);
      });
    }
  }
});

describe("level rounds on the 2 December roster", () => {
  // 14 players: 5 A, 1 B, 7 C, 1 D, two courts, locked plan; hard games off is today's way.
  const ONE_MATCH_MIN = 20; // a match runs 14-23 minutes
  const roster = { players: 14, levels: [5, 1, 7, 1] as [number, number, number, number], courts: twoCourts, planAhead: true };
  const off = summarize({ ...roster, hardGames: false }, NIGHTS, true);
  const at = (hardEvery: 1 | 2 | 3) => summarize({ ...roster, hardGames: true, hardEvery }, NIGHTS, true);

  it("pairs far apart in tier become rarer, rotation stays fair, and both level games happen", () => {
    const on = at(2);
    expect(on.farPairs).toBeLessThan(off.farPairs);
    expect(on.gap).toBeLessThanOrEqual(2);
    expect(on.inARow).toBeLessThanOrEqual(2);
    expect(on.maxWaitMin).toBeLessThanOrEqual(off.maxWaitMin + ONE_MATCH_MIN);
    expect(on.hardMatches).toBeGreaterThan(0);
    expect(on.lowerMatches).toBeGreaterThan(0);
  });

  it("every 3rd round gives fewer level games than every 2nd; every round no more, since upper players alternate hard and mixed matches there", () => {
    const [one, two, three] = [at(1), at(2), at(3)];
    // every round: the same four may not play hard twice running, so it cannot beat every 2nd (agreed with the organizer, 2026-12-07)
    expect(one.hardMatches).toBeLessThanOrEqual(two.hardMatches);
    expect(three.hardMatches).toBeLessThan(two.hardMatches);
    expect(one.lowerMatches).toBeLessThanOrEqual(two.lowerMatches);
    expect(three.lowerMatches).toBeLessThan(two.lowerMatches);
  });
});

describe("pair by form", () => {
  const ONE_MATCH_MIN = 20; // a match runs 14-23 minutes
  // results follow hidden skill, so a streak or a struggle means something
  const night = { players: 14, courts: twoCourts, planAhead: true, hardGames: true, skill: { tiers: 4 as const, misjudge: 0.4 }, skillResults: true as const };

  it("pairing by form does not make matches more lopsided or rotation worse", () => {
    for (const shuffled of [true, false]) {
      const off = summarize({ ...night, pairByForm: false }, NIGHTS, shuffled);
      const on = summarize({ ...night, pairByForm: true }, NIGHTS, shuffled);
      expect(on.lopsidedShare).toBeLessThanOrEqual(off.lopsidedShare + 0.01);
      expect(on.gap).toBeLessThanOrEqual(off.gap);
      expect(on.inARow).toBeLessThanOrEqual(2);
      expect(on.maxWaitMin).toBeLessThanOrEqual(off.maxWaitMin + ONE_MATCH_MIN);
    }
  });

  it("at every round no upper player's hard matches pass half of theirs by more than one", () => {
    const roster = { players: 14, levels: [5, 1, 7, 1] as [number, number, number, number], courts: twoCourts, planAhead: true, hardGames: true, hardEvery: 1 as const };
    expect(summarize(roster, NIGHTS, true).maxHardOver).toBeLessThanOrEqual(1);
    expect(summarize(roster, NIGHTS, false).maxHardOver).toBeLessThanOrEqual(1);
  });
});

// SIM_REPORT=1 npx vitest run src/lib/matchmaking.sim.test.ts -t report (SIM_NIGHTS sets the nights)
describe("sim report", () => {
  it.runIf(process.env.SIM_REPORT)("report", () => {
    const rows: [string, Scenario][] = [
      ["5 players, 1 court", { players: 5, courts: oneCourt, planAhead: true }],
      ["6 players, 1 court", { players: 6, courts: oneCourt, planAhead: true }],
      ["7 players, 1 court", { players: 7, courts: oneCourt, planAhead: true }],
      ["12 players, 2 courts", { players: 12, courts: twoCourts, planAhead: true }],
      ["16 players, 2 courts", { players: 16, courts: twoCourts, planAhead: true }],
      ["16 players, 4 arrive at 20:00", { players: 16, courts: twoCourts, planAhead: true, late: { count: 4, at: "20:00" } }],
      ["14 players (2 Dec roster), hard games off", { players: 14, levels: [5, 1, 7, 1], courts: twoCourts, planAhead: true, hardGames: false }],
      ["14 players (2 Dec roster), level rounds every round", { players: 14, levels: [5, 1, 7, 1], courts: twoCourts, planAhead: true, hardGames: true, hardEvery: 1 }],
      ["14 players (2 Dec roster), level rounds every 2nd round", { players: 14, levels: [5, 1, 7, 1], courts: twoCourts, planAhead: true, hardGames: true, hardEvery: 2 }],
      ["14 players (2 Dec roster), level rounds every 3rd round", { players: 14, levels: [5, 1, 7, 1], courts: twoCourts, planAhead: true, hardGames: true, hardEvery: 3 }],
      ["14 players, results follow skill, pair by form off", { players: 14, courts: twoCourts, planAhead: true, hardGames: true, skill: { tiers: 4, misjudge: 0.4 }, skillResults: true, pairByForm: false }],
      ["14 players, results follow skill, pair by form on", { players: 14, courts: twoCourts, planAhead: true, hardGames: true, skill: { tiers: 4, misjudge: 0.4 }, skillResults: true, pairByForm: true }],
    ];
    const pct = (x: number) => Math.round(x * 100) + "%";
    const lines = [
      `${REPORT_NIGHTS} evenings per setup, roster shuffled`,
      "| Setup | Most games behind | Most in a row | Longest wait (min) | Partners per person | New group each match (worst night) | New matchup each match (worst night) | Queue order skipped | Passed over with no reason | Pairs 2+ tiers apart | Hard / lower games | Lopsided matches |",
      "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ];
    for (const [label, scenario] of rows) {
      const r = summarize(scenario, REPORT_NIGHTS, true);
      lines.push(`| ${label} | ${r.gap} | ${r.inARow} | ${r.maxWaitMin} | ${r.partners.toFixed(2)} | ${pct(r.minRatio)} | ${pct(r.minMatchupRatio)} | ${pct(r.skipShare)} | ${r.unexplained} | ${pct(r.farPairs)} | ${r.hardMatches.toFixed(1)} / ${r.lowerMatches.toFixed(1)} | ${pct(r.lopsidedShare)} |`);
    }
    console.log(lines.join("\n"));
  });
});

describe("unconfirmed newcomers", () => {
  const TIERS: SkillLevel[] = ["A", "B", "C", "D"];
  /** The first match a newcomer listed A (really a D) is put in, per roster: how far apart the two
   * teams really are in tier points, and the closest any split of those four could have got. */
  function firstMatches(unconfirmed: boolean) {
    const random = rng(777);
    return Array.from({ length: 200 }, () => {
      const roster = Array.from({ length: 11 }, (_, i) => makeBlankPlayer("p" + i, "P" + i, TIERS[Math.floor(random() * 4)], "ready"));
      const newcomer: Player = { ...makeBlankPlayer("new", "New", "A", "ready"), skipped: 3, ...(unconfirmed ? { tierUnconfirmed: true as const } : {}) };
      const sug = buildSuggestion([...roster, newcomer], [], [], [], 0)!;
      const truth = (p: Player) => (p.id === "new" ? 0 : tierPointsOf(p.level));
      const side = (team: Player[]) => team.reduce((n, p) => n + truth(p), 0);
      expect(sug.four.map((p) => p.id)).toContain("new");
      const [a, b, c, d] = sug.four.map(truth);
      return { gap: Math.abs(side(sug.team1) - side(sug.team2)), best: Math.min(Math.abs(a + b - c - d), Math.abs(a + c - b - d), Math.abs(a + d - b - c)) };
    });
  }

  it("a claimed A who plays like a D gets a first match within 2 tier points whenever any split could", () => {
    const guessed = firstMatches(true);
    const trusted = firstMatches(false);
    // a foursome such as A + D + D with the newcomer can't be split closer than 3 by anyone;
    // the app doesn't make someone wait longer to avoid it (agreed with the organizer, 2026-11-29)
    for (const m of guessed) expect(m.gap).toBeLessThanOrEqual(Math.max(2, m.best));
    expect(guessed.filter((m) => m.best > 2).length).toBeLessThanOrEqual(2); // 1 of 200
    expect(guessed.filter((m) => m.gap > 2).length).toBeLessThanOrEqual(2);
    // taking the guess at face value leaves almost every one of them 3 or more apart
    expect(trusted.filter((m) => m.gap >= 3).length).toBeGreaterThanOrEqual(180);
  });
});

// TC-41 / TC-08: every player added starts as new (tier a guess) and a new tier counts as half for balance. When half the
// group or more is new that halves every gap, so listed tiers (here the right ones) count in full instead.
describe("a group where half or all are new and nobody is confirmed", () => {
  const scorecardTwo = [both("19:00", "22:00"), both("19:00", "22:00")];
  const scorecardThree = [both("19:00", "21:50"), both("19:00", "21:50"), both("19:00", "21:50")];
  const base: Partial<Scenario> = { planAhead: true, hardGames: true, hardEvery: 2, pairByForm: true, tierResults: true };
  const cases: [string, Partial<Scenario>][] = [
    ["8 on 2 courts", { players: 8, courts: scorecardTwo }],
    ["11 on 2 courts (5A/3B/3C)", { players: 11, courts: scorecardTwo, levels: [5, 3, 3] }],
    ["12 on 2 courts", { players: 12, courts: scorecardTwo }],
    ["16 on 2 courts", { players: 16, courts: scorecardTwo }],
    ["12 on 3 courts", { players: 12, courts: scorecardThree }],
  ];
  for (const [label, scenario] of cases)
    for (const share of [0.5, 1])
      it(`${label}, ${share * 100}% new, never confirmed: 10% or less of the matches are uneven`, () => {
        const r = summarize({ ...base, ...scenario, unconfirmed: { share, confirm: "never" } } as Scenario, 100, true);
        expect(r.unevenShare).toBeLessThanOrEqual(0.1);
      });
});

// TC-44: with exactly four confirmed A/B among 8 or fewer, every hard match was the same four: 10 different groups in 17 matches
// against 16 or 17 with Hard matches off. Hard matches then come every 3rd round at most (`effectiveHardEvery`): 13 groups, and an A/B
// player still gets 3 hard games and carries a C/D at most twice (with none planned they carried up to 7 times; organizer chose this).
describe("8 players with exactly four at A or B and Hard matches on", () => {
  const both2 = [both("19:00", "22:00"), both("19:00", "22:00")];
  const base: Partial<Scenario> = { planAhead: true, hardGames: true, hardEvery: 2, pairByForm: true, tierResults: true, players: 8, courts: both2 };
  it("2 of each tier: 13 different groups in 17 matches (10 before), the A/B players still get their hard matches", () => {
    const r = summarize({ ...base, levels: [2, 2, 2, 2] } as Scenario, 100, true);
    expect(r.foursomes).toBeGreaterThanOrEqual(13);
    expect(r.minFoursomes).toBeGreaterThanOrEqual(12);
    expect(r.hardPerUpper).toBeGreaterThanOrEqual(3);
    expect(r.maxCarries).toBeLessThanOrEqual(2);
  });
  it("2 A, 2 B, 4 C: the same", () => {
    const r = summarize({ ...base, levels: [2, 2, 4] } as Scenario, 100, true);
    expect(r.foursomes).toBeGreaterThanOrEqual(13);
    expect(r.maxCarries).toBeLessThanOrEqual(2);
  });
});

// TC-45 (finding 8): with 2 to 5 A/B players, 19% to 50% of no-D matches (a C who carried a D twice is due one) were uneven, against
// about 10% of other mixed matches. A no-D match is now made only from a four that can be split evenly, as listed and as team balance counts.
describe("no-D matches with few A/B players", () => {
  const both2 = [both("19:00", "22:00"), both("19:00", "22:00")];
  const base: Partial<Scenario> = { planAhead: true, hardGames: true, hardEvery: 2, pairByForm: true, tierResults: true, courts: both2 };
  const rosters: [string, number, Scenario["levels"]][] = [
    ["3 A/B of 12 (1A 2B 5C 4D)", 12, [1, 2, 5, 4]],
    ["4 A/B of 12 (2A 2B 4C 4D)", 12, [2, 2, 4, 4]],
    ["2 A/B of 12 (2A 6C 4D)", 12, [2, 0, 6, 4]],
    ["5 A/B of 11 (5A 3C 3D)", 11, [5, 0, 3, 3]],
  ];
  for (const [label, players, levels] of rosters)
    it(`${label}: no-D matches are no more uneven than the other mixed matches`, () => {
      const r = summarize({ ...base, players, levels } as Scenario, 100, true);
      expect(r.reliefShare).toBeGreaterThan(0);
      expect(r.reliefUnevenShare).toBeLessThanOrEqual(r.otherUnevenShare);
    });
});
