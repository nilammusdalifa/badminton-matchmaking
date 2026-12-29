# TC-50: letting the longest run sit out first (tried, not shipped)

**Result: stopped, nothing changed in the matchmaking.** The change reaches 5 in a row in two of the three cases but not
in the one the audit named (8 players and 2 hosts, both courts finishing together), and it costs variety and a little
evenness. The change is saved as `tc50-longest-run.patch` (apply with `git apply`) so it can be taken further if wanted.

## What was tried

In `pickFour`, the "too few rested" step: when fewer than four are rested, every rested player plays, and the places left
used to go to whoever the cost left (a third in a row before a fourth, but nothing about a fifth or sixth). The patch gives
the places left to the players with the **shortest** current run (so the longest runs sit out first). Two versions were
measured and give the same numbers: (A) a cut-off that only narrows who may be chosen, (B) those on a shorter run than the
last place always play and only that run's players are chosen among by the usual cost (this is the patch). The joint court
partition (`regroupFours`) only re-splits the eight players already chosen, so who sits out is decided before it and it
needed no change.

## Why the audit's case did not show before

The sim gave every match a random 14 to 23 minutes, so two courts that start together almost never finish together. A new
option, `matchMinutes`, gives every match the same length (18 minutes here). `src/lib/tc50.sim.test.ts` runs the cases
(`TC50=1 npx vitest run src/lib/tc50.sim.test.ts`), `src/lib/tc50.show.sim.test.ts` prints one night as a grid of who
played which round (`TC50SHOW=1`, add `HOSTS=1` for 2 hosts). 100 nights each, scorecard defaults, roster shuffled.

## The audit's cases, both courts finishing together (all matches 18 minutes)

| Case | Most in a row: before | after | Uneven: before | after | Different fours a night: before | after | Longest wait (matches) | Games gap: before | after | Matches a night |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8 players + 2 hosts (hosts marked as hosts) | 8 (every night) | **6** (every night) | 1.7% | **3.3%** | 18 | 13.7 | 2 to 2 | 1 | 1 | 20 to 20 |
| 8 players + 2 hosts (hosts checked in by hand) | 6 to 7 | **5** | 0.0% | 0.0% | 20 | 12.6 | 3 to 3 | 2 | 0 | 20 to 20 |
| 10 players, no hosts | 6 to 7 | **5** | 0.1% | 0.2% | 20 | 11.9 | 3 to 3 | 2 | 2 | 20 to 20 |

With random match lengths (the usual scorecard) these three cases were already at 5 or less and do not change: worst 5 to 5,
wait, gap, uneven and matches a night the same, apart from foursomes (11.4 and 16.9 and 17.0, the same before and after).

## Why the hosts case stops at 6

A host is on standby and only steps in when fewer than four others are rested, and a host who has played two in a row does
not step in. With 8 regulars and 2 hosts the hosts play rounds 3 and 4, must sit round 5, and in round 5 all 8 regulars
play again. The four regulars who sat out neither round 3 nor round 4 have then played five in a row, and only two places
open for a rest in round 6. Getting under 6 there needs a different rule (for example, a host may step in a third time when
a regular is on 5), which is a matchmaking rule and not this step. Not done without asking.

## The standard scorecard (`scorecard.sim.test.ts`, 100 nights per case)

Only 12 players on 3 courts moves; every other row is identical to the digit.

| Row | Uneven: before | after | Longest wait min p90: before | after | Games gap: before | after | Matches a night: before | after | Different fours: before | after |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 12 on 3 courts, confirmed | 0.4% | 0.2% | 9 | 8 | 2 | 1 | 24.95 | 25.08 | 17.76 | 17.43 |
| 12 on 3 courts, 2 newcomers | 6.7% | **7.4%** | 9 | **10** | 2 | 2 | 25.17 | **25.05** | 18.38 | 17.10 |
| 12 on 3 courts, 50% new, never confirmed | 2.7% | 2.5% | 9 | 9 | 2 | 2 | 24.95 | **24.87** | n/a | n/a |
| 12 on 3 courts, 100% new, never confirmed | 0.0% | 0.0% | 9 | 9 | 2 | 2 | 24.95 | **24.87** | n/a | n/a |

Bold is worse. They are small, but you asked that none of waits, games gap, uneven matches or matches a night get worse.

## What this means

- Fewer in a row needs the players with the longest run to sit out, which leaves less room to mix fours, so the same fours
  come back more (12 to 14 different fours in 20 matches instead of 18 to 20, in the cases where the courts finish together).
- It is a trade between "nobody plays six in a row" and "the groups keep changing". Both are fair things to want; the
  numbers above are what each costs.
