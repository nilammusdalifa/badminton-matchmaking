# Scorecard: small matchmaking fixes (TC-41, TC-42, TC-43, TC-45; TC-44 held)

Branch `claude/matchmaking-small-fixes`, from main at `dd8b24a`. 100 seeded nights per case, defaults (Hard matches every 2nd round, Pair by form,
Lock planned matches), results follow true tier, roster shuffled; "uneven" is teams 2 or more tier points apart by true tier. The before is main at
`dd8b24a` with the same simulator scenarios added (`unconfirmed`), so the new rows can be measured on both.

## Unchanged: nights with every tier confirmed

Every column of the seven standard cases is identical to the "After" table of `joint-courts.md` (uneven, longest wait, games gap, most in a row, avoidable
3rd in a row, foursomes, matches per night, court 2 changes 0). None of the fixes touches them: no new players and no D players.

| Case | Uneven (confirmed) | Longest wait min (p90) | Longest wait matches | Games gap | Most in a row | Avoidable 3rd in a row | Matches avg | Court 2 changes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8 on 2 courts | 4.8% | 9 (9) | 1 | 0 | 9 | 0 | 17.2 | 0 |
| 10 on 2 courts | 10.4% | 23 (21) | 2 | 3 | 5 | 454 | 18.8 | 0 |
| 11 on 2 courts (5A/3B/3C) | 9.5% | 28 (23) | 3 | 2 | 3 | 0 | 18.6 | 0 |
| 12 on 2 courts | 4.3% | 34 (25) | 3 | 2 | 2 | 0 | 18.8 | 0 |
| 16 on 2 courts | 3.7% | 44 (39) | 4 | 2 | 2 | 0 | 18.8 | 0 |
| 12 on 3 courts | 6.3% | 10 (9) | 2 | 2 | 9 | 0 | 24.9 | 0 |
| 20 on 3 courts | 2.9% | 37 (28) | 5 | 2 | 3 | 2 | 26.5 | 0 |

## TC-41 and TC-08: a group that is mostly new, listed tiers right

Half or more of the checked-in players (hosts left out) are new (tier a guess): their listed tier counts in full for team balance. Below half the halving stays.
A share of the group (rounded up, so 50% is half or more) is marked new at the start; the tiers are right. "Never confirmed" and "confirmed after their first match" (the organizer taps Keep).

| Case | Uneven, never confirmed: before | after | Confirmed after 1 match: before | after | Longest wait min (p90) before / after | Longest wait matches | Games gap | Most in a row | Matches avg |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8 on 2 courts, 50% new | 22.6% | **3.8%** | 5.5% | 3.0% | 9 (9) / 9 (9) | 1 to 1 | 0 to 0 | 9 to 9 | 17.2 to 17.2 |
| 8 on 2 courts, 100% new | 16.8% | **3.8%** | 0.0% | 0.0% | 9 (9) / 9 (9) | 1 to 1 | 0 to 0 | 9 to 9 | 17.2 to 17.2 |
| 11 on 2 courts (5A/3B/3C), 50% new | 21.9% | **9.0%** | 9.7% | 8.6% | 23 (23) / 23 (23) | 3 to 2 | 2 to 2 | 3 to 3 | 18.6 to 18.6 |
| 11 on 2 courts (5A/3B/3C), 100% new | 18.1% | **8.0%** | 6.7% | 4.6% | 23 (23) / 23 (23) | 2 to 2 | 2 to 3 | 3 to 3 | 18.6 to 18.6 |
| 12 on 2 courts, 50% new | 16.9% | **6.2%** | 4.6% | 4.5% | 34 (23) / 31 (23) | 3 to 3 | 2 to 2 | 2 to 2 | 18.8 to 18.8 |
| 12 on 2 courts, 100% new | 17.6% | **6.7%** | 3.0% | 3.0% | 28 (23) / 28 (23) | 3 to 3 | 2 to 2 | 2 to 2 | 18.8 to 18.8 |
| 16 on 2 courts, 50% new | 18.4% | **4.1%** | 5.8% | 4.7% | 44 (39) / 44 (39) | 3 to 4 | 2 to 2 | 2 to 2 | 18.8 to 18.8 |
| 16 on 2 courts, 100% new | 7.0% | **2.1%** | 3.5% | 2.7% | 44 (39) / 44 (39) | 3 to 3 | 2 to 2 | 2 to 2 | 18.8 to 18.8 |
| 12 on 3 courts, 50% new | 19.7% | **8.2%** | 6.5% | 6.2% | 10 (9) / 10 (9) | 2 to 2 | 2 to 2 | 10 to 9 | 25.0 to 24.9 |
| 12 on 3 courts, 100% new | 22.2% | **5.6%** | 1.9% | 1.4% | 10 (9) / 10 (9) | 2 to 2 | 2 to 2 | 9 to 9 | 24.9 to 24.9 |

Target met: 10% or less in every row (highest 9.0%). The existing "2 newcomers" columns (the standard table above and in `joint-courts.md`) are unchanged: two new players
of 8 to 20 is always below half, so the halving still applies. Single-night columns that moved in the new rows: 11 on 2 courts at 100% new games gap 2 to 3, 16 on 2 courts at 50% new longest wait 3 to 4 matches.

## TC-45: no-D matches are uneven when there are few A/B players

A no-D match (for a C who carried a D twice) is made only from a four that can be split evenly, by the points team balance uses and by the listed tiers. Another four with the due C is
used if one can be; otherwise there is no no-D match that time. The rosters are those of `finding8-few-upper-players.md`; 100 nights, 2 courts, Hard matches on.

| Roster | No-D matches (share): before | after | No-D uneven: before | after | Other mixed matches uneven (after) | All matches uneven: before | after | Longest wait min, before / after |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 3 A/B of 12 (1A 2B 5C 4D) | 13.5% | 13.7% | 23.2% | **2.7%** | 10.7% | 11.1% | 9.6% | 28 / 30 |
| 4 A/B of 12 (2A 2B 4C 4D) | 8.5% | 8.8% | 18.8% | **1.2%** | 12.6% | 12.0% | 10.1% | 36 / 36 |
| 2 A/B of 12 (2A 6C 4D) | 16.0% | 15.1% | 44.9% | **0.0%** | 12.5% | 17.9% | 10.6% | 35 / 38 |
| 0 A/B of 12 | 14.1% | 14.1% | 0.0% | 0.0% | 1.4% | 1.2% | 1.2% | 34 / 34 |
| 6 A/B of 12 (3A 3B 3C 3D) | 7.2% | 7.2% | 8.8% | 6.6% | 9.7% | 7.1% | 7.0% | 37 / 37 |
| 3 A/B of 16 (1A 2B 7C 6D) | 3.5% | 3.5% | 9.1% | **1.5%** | 5.5% | 5.6% | 5.3% | 44 / 44 |
| 5 A/B of 11 (5A 3C 3D) | 4.8% | 3.9% | 52.2% | **0.0%** | 12.3% | 12.5% | 9.4% | 32 / 32 |

Target met: no-D matches are no more uneven than the other mixed matches in every roster. Longest wait in matches (3) and games gap are the same in every roster; the longest wait in minutes
of the single worst night is 2 to 3 minutes more in two rosters (28 to 30, 35 to 38). Without the second check (listed tiers) the no-D share uneven was 16% and 31% for the 3 and 2 A/B rosters: a streak moves a C half a tier, which
made A+C+C+C look splittable.

## TC-44 (hard matches repeat the same four with 8 players): held, not in this branch

The rule asked for (no hard or lower matches with 8 or fewer players and exactly four confirmed A/B) works for what it targets (8 players, 2 of each tier, 2 courts, scorecard defaults:
10.0 to 16.6 different groups in 17 matches, uneven 11.1% to 6.6%) but breaks an existing simulator limit, `matchmaking.sim.test.ts` "8 players 2A/2B/2C/2D on 2 courts with hard games: upper players don't keep carrying"
(most times an A/B carried a C/D before their next hard game at most 2, hard games per A/B player at least 3). Same scenario, 60 nights:

| Hard matches | Different groups | Hard games per A/B player | Most times an A/B carried a C/D | Uneven | Longest wait | Games gap |
| --- | --- | --- | --- | --- | --- | --- |
| On, as now (every 2nd round) | 10 | 4.5 | **1** | 0.0% | 9 min | 0 |
| On, every 3rd round | 13 | 3.0 | 2 | 0.0% | 9 min | 0 |
| Rule asked for (none planned) | 14 | 1.6 | **7** | 0.0% | 9 min | 0 |
| Hard matches off | 14 | 1.6 | 7 | 0.0% | 9 min | 0 |

The trade-off is the same four people every hard match (10 groups) against an A/B player carrying a weaker partner up to 7 times with no hard match to follow (the hard match is what gives them a game with equals).
