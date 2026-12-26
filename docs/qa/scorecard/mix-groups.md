# Scorecard: the same four does not come back

Players noticed the same group of four on court again after one match in between (a/b/c/d, e/f/g/h, a/b/c/d). A four that has already played tonight now costs `REPEAT_FOUR_COST` (24) more in the pick
(`pickFour`, hard and lower games included), so the next match mixes players from the groups that played before, even when someone plays twice in a row to do it. Hard rules are untouched: nobody plays a third in a row while rested players are free,
the must-play rule, partner requests. Before is main at `6f848ac` (`no-pair-by-form.json`). 100 nights per case, scorecard defaults, results follow true tier, roster shuffled.

## Standard cases

| Case | Uneven: before | after | Different groups (worst night): before | after | Longest wait min (p90): before | after | Longest wait matches | Games gap | Most in a row | Avoidable 3rd in a row: before | after | Court 2 changes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8 on 2 courts | 0.0% | 0.0% | 17.1 (16) | 17.2 (16) | 9 (9) | 9 (9) | 1 to 1 | 0 to 0 | 9 to 9 | 0 | 0 | 0 |
| 10 on 2 courts | 6.6% | 6.6% | 17.0 (15) | 17.0 (15) | 23 (21) | 23 (21) | 2 to 2 | 3 to 3 | 5 to 5 | 453 | 453 | 0 |
| 11 on 2 courts (5A/3B/3C) | 5.8% | 5.8% | 18.6 (17) | 18.6 (17) | 28 (23) | 28 (23) | 3 to 3 | 2 to 2 | 3 to 3 | 0 | 0 | 0 |
| 12 on 2 courts | 1.1% | 1.4% | 17.9 (14) | 18.1 (15) | 32 (24) | 32 (23) | 3 to 3 | 3 to 3 | 2 to 2 | 0 | 0 | 0 |
| 16 on 2 courts | 2.5% | 3.0% | 18.6 (16) | 18.8 (17) | 44 (39) | 44 (40) | 4 to 4 | 2 to 2 | 2 to 2 | 0 | 0 | 0 |
| 12 on 3 courts | 0.4% | 0.4% | 17.7 (7) | 17.8 (7) | 10 (9) | 10 (9) | 2 to 2 | 2 to 2 | 9 to 9 | 0 | 0 | 0 |
| 20 on 3 courts | 2.3% | 2.8% | 25.9 (23) | 26.1 (23) | 37 (28) | 35 (27) | 5 to 5 | 2 to 2 | 3 to 3 | 2 | 3 | 0 |

Waits, games gap, matches per night and court 2 changes are unchanged in every case (two worst-night numbers moved: 20 players on 3 courts avoidable 3rd in a row 2 to 3, 12 players on 2 courts longest wait 32 (p90 24 to 23)).
Cost: a few more uneven matches where a fresh four is slightly less even than the repeat: 12 on 2 courts 1.1% to 1.4%, 16 on 2 courts 2.5% to 3.0%, 20 on 3 courts 2.3% to 2.8%. All stay under 5%.

## Where it matters most: one court and the Go Badmin roster

Repeated fours a night (an exact same four players again, in any split), 200 nights; penalty swept at 0 (before), 10, 16 and 24: from 10 up the results are identical.

| Case | Repeated fours a night: before | after | Repeats within the next 3 matches: before | after | Different groups: before | after | Uneven: before | after |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8 players, one court | 2.0 | **0** | 2.0 | **0** | 7.4 of 9.3 | 9.4 of 9.3 | 0.0% | 0.0% |
| Go Badmin roster (11, hosts, Court 2 from 21:00) | 3.0 | **1.5** | 2.3 | **0.9** | 14.2 | 15.6 | 6.2% | 7.5% |
| 12 players, 2 courts | 0.8 | 0.7 | 0.3 | 0.2 | 18.1 | 18.2 | 1.0% | 1.3% |
| 16 players, 2 courts | 0.14 | 0.01 | 0.06 | 0 | 18.6 | 18.8 | 2.3% | 3.0% |
| 20 players, 3 courts | 0.8 | 0.7 | 0.03 | 0 | 26.0 | 26.1 | 2.1% | 2.5% |

## What this does not fix

- **A court that frees up while every other court is busy** has only its own four free, so the four repeat unless the court waits to mix (the 10-minute rule). 12 players on 3 courts still repeat 7.5 fours a night for that reason (4 within the next 3 matches); the penalty does not change it.
- **Exactly four A/B among 8 or fewer**: a hard match can only be those four. They come every 3rd round (TC-44) and the matches in between mix; 8 players 2 of each tier still repeat 4 a night (hard and lower), unchanged.
- The remaining Go Badmin repeats (1.5 a night) are hard matches while only four upper players are here (before 19:31) and the first matches after players join.
