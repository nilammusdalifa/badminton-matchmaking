# Scorecard: five small matchmaking fixes (TC-41 to TC-45)

Branch `claude/matchmaking-small-fixes`, from main at `dd8b24a`. 100 seeded nights per case, defaults (Hard matches every 2nd round, Pair by form,
Lock planned matches), results follow true tier, roster shuffled; "uneven" is teams 2 or more tier points apart by true tier. The before is main at
`dd8b24a` with the same simulator scenarios added (`unconfirmed`), so the new rows can be measured on both.

## Unchanged: nights with every tier confirmed

Every column of the seven standard cases is identical to the "After" table of `joint-courts.md` (uneven, longest wait, games gap, most in a row, avoidable
3rd in a row, foursomes, matches per night, court 2 changes 0). None of the fixes touches them: no new players, no D players, and no group of 8 or fewer with exactly four A/B.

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

## TC-44: hard matches repeat the same four with 8 players

With 8 or fewer players checked in (hosts left out) and exactly four confirmed A/B, a hard match is the same four every time. Hard matches now come every 3rd round at most for such a group
(never more often than the setting says; the first one still comes at the start), and Manage says so beside the setting while the setting is on and not already every 3rd round. The organizer chose this over
planning none (second table). 100 nights, 2 courts, scorecard defaults (Lock planned matches, Pair by form):

| Roster | Different groups (worst night): before | after | Hard matches off | Hard games per A/B player | Most times an A/B carried a C/D | Uneven: before | after | Longest wait / games gap / most in a row |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8 players, 2 A 2 B 2 C 2 D | 10.0 (10) | **13.1 (12)** | 16.6 | 4.5 to 3.0 | 1 to 2 | 11.1% | 9.9% | 9 min / 0 / 9, same |
| 8 players, 2 A 2 B 4 C | 10.0 (10) | **13.1 (12)** | 16.4 | 4.5 to 3.0 | 1 to 2 | 4.5% | 2.3% | 9 min / 0 / 9, same |

Target about 16 different groups: **not met, 13.1**. Every 3rd round is the middle of three options measured on the existing check's own scenario
(`matchmaking.sim.test.ts`, "8 players 2A/2B/2C/2D on 2 courts with hard games: upper players don't keep carrying": carries at most 2, hard games per A/B at least 3; 60 nights, no lock-ahead, no pair by form).
That check holds without a change.

| Hard matches | Different groups | Hard games per A/B player | Most times an A/B carried a C/D | Uneven | Longest wait | Games gap |
| --- | --- | --- | --- | --- | --- | --- |
| Every 2nd round (before) | 10 | 4.5 | 1 | 0.0% | 9 min | 0 |
| **Every 3rd round (chosen)** | 13 | 3.0 | 2 | 0.0% | 9 min | 0 |
| None planned (tried, not kept) | 14 | 1.6 | 7 | 0.0% | 9 min | 0 |
| Hard matches off | 14 | 1.6 | 7 | 0.0% | 9 min | 0 |

Reported, not changed: how often the same four repeat with 9 to 12 players and exactly four A/B (the rule does not apply there; matches minus different groups per night, Hard matches on and off).

| Roster | Matches | Different groups, hard on | Same four again, hard on | Different groups, hard off | Hard matches a night |
| --- | --- | --- | --- | --- | --- |
| 9 players, 2 A 2 B 3 C 2 D | 18.8 | 18.7 | 0.1 | 18.8 | 1.1 |
| 10 players, 2 A 2 B 3 C 3 D | 18.8 | 17.9 | 0.9 | 17.9 | 1.1 |
| 11 players, 2 A 2 B 4 C 3 D | 18.6 | 18.2 | 0.4 | 18.6 | 1.4 |
| 12 players, 2 A 2 B 4 C 4 D | 18.8 | 18.5 | 0.3 | 18.6 | 1.1 |

With 9 or more players the four A/B players meet other people in between, so a hard match repeats at most a few times a night (0.1 to 0.9 matches a night; the 10-player figure is the same with Hard matches off).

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

