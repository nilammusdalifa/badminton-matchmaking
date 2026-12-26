# Scorecard: Pair by form removed

Pair by form (a streak or a struggle moved a player's team-balance points half a tier) was a Manage setting, on by default. It is removed: no setting, no balance nudge, no "on a streak" note under a match, no tag
in the queue. Teams are balanced by tier alone. The measurement below was made before deciding: the same nights with the setting on and off, then the scorecard after removal.
100 nights per case (scorecard defaults, results follow true tier, roster shuffled); "before" is main at `33c43b6` with the setting on (the default), `small-fixes.json`.

## Standard cases: before (form on) and after (removed)

| Case | Uneven: before | after | Uneven, 2 newcomers: before | after | Longest wait min (p90): before | after | Longest wait matches | Games gap | Most in a row | Avoidable 3rd in a row | Matches avg | Court 2 changes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8 on 2 courts | 4.8% | **0.0%** | 14.6% | 7.8% | 9 (9) | 9 (9) | 1 to 1 | 0 to 0 | 9 to 9 | 0 to 0 | 17.2 | 0 |
| 10 on 2 courts | 10.4% | **6.6%** | 16.5% | 11.2% | 23 (21) | 23 (21) | 2 to 2 | 3 to 3 | 5 to 5 | 454 to 453 | 18.8 | 0 |
| 11 on 2 courts (5A/3B/3C) | 9.5% | **5.8%** | 11.4% | 8.5% | 28 (23) | 28 (23) | 3 to 3 | 2 to 2 | 3 to 3 | 0 to 0 | 18.6 | 0 |
| 12 on 2 courts | 4.3% | **1.1%** | 10.3% | 6.2% | 34 (25) | 32 (24) | 3 to 3 | 2 to 3 | 2 to 2 | 0 to 0 | 18.8 | 0 |
| 16 on 2 courts | 3.7% | **2.5%** | 8.2% | 7.1% | 44 (39) | 44 (39) | 4 to 4 | 2 to 2 | 2 to 2 | 0 to 0 | 18.8 | 0 |
| 12 on 3 courts | 6.3% | **0.4%** | 14.6% | 6.7% | 10 (9) | 10 (9) | 2 to 2 | 2 to 2 | 9 to 9 | 0 to 0 | 24.9 | 0 |
| 20 on 3 courts | 2.9% | **2.3%** | 7.0% | 6.4% | 37 (28) | 37 (28) | 5 to 5 | 2 to 2 | 3 to 3 | 2 to 2 | 26.5 | 0 |

Uneven matches (teams 2 or more tier points apart) fall in every case: 8 players 4.8% to 0.0%, 12 on 3 courts 6.3% to 0.4%, 12 players 4.3% to 1.1%, 16 players 3.7% to 2.5%, 20 on 3 courts 2.9% to 2.3%, and the two cases the earlier work could not
bring under 5% (10 players 10.4% to 6.6%, 11 players 9.5% to 5.8%) are close. Waits, matches per night and court 2 changes are the same. Two single-night columns moved: 12 players on 2 courts games gap 2 to 3 (worst night of 100),
longest wait 34 to 32 minutes.

## A mostly new group (listed tiers right)

| Case | Never confirmed: before | after | Confirmed after 1 match: before | after |
| --- | --- | --- | --- | --- |
| 8 on 2 courts, 50% new | 3.8% | **0.0%** | 3.0% | 0.0% |
| 8 on 2 courts, 100% new | 3.8% | **0.0%** | 0.0% | 0.0% |
| 11 on 2 courts (5A/3B/3C), 50% new | 9.0% | **3.2%** | 8.6% | 6.2% |
| 11 on 2 courts (5A/3B/3C), 100% new | 8.0% | **1.9%** | 4.6% | 4.6% |
| 12 on 2 courts, 50% new | 6.2% | **2.0%** | 4.5% | 2.6% |
| 12 on 2 courts, 100% new | 6.7% | **1.8%** | 3.0% | 3.0% |
| 16 on 2 courts, 50% new | 4.1% | **2.1%** | 4.7% | 4.3% |
| 16 on 2 courts, 100% new | 2.1% | **0.5%** | 2.7% | 2.7% |
| 12 on 3 courts, 50% new | 8.2% | **2.7%** | 6.2% | 2.4% |
| 12 on 3 courts, 100% new | 5.6% | **0.0%** | 1.4% | 1.4% |

## Why it is better: what form did

Form moved a player half a tier, so the split picked for a four was often one point off the most even one, which counts as uneven when the tiers are the truth. The same nights, form on and off, 200 nights (1 to 7) and 300 nights (skill rows, below):

| Case | Uneven, form on | form off | Far pairs (A with C), on | off | Longest wait, games gap, most in a row, matches |
| --- | --- | --- | --- | --- | --- |
| 8 on 2 courts | 4.9% | 0.0% | 32.6% | 35.4% | same |
| 10 on 2 courts | 10.3% | 6.1% | 30.6% | 32.4% | same |
| 11 on 2 courts (5A/3B/3C) | 9.1% | 5.7% | 28.6% | 29.3% | wait 35 to 28 min, rest same |
| 12 on 2 courts | 3.9% | 1.0% | 23.8% | 24.6% | gap 2 to 3 on the worst night |
| 16 on 2 courts | 3.4% | 2.3% | 20.0% | 20.1% | same |
| 12 on 3 courts | 6.5% | 0.5% | 30.1% | 33.2% | same |
| 20 on 3 courts | 2.8% | 2.1% | 14.9% | 15.0% | same |

The one cost: A with C partnerships are 0.1 to 3 points more common (35.4% against 32.6% of pairs with 8 players). The teams are still even (A+C against B+B) and the A-with-C avoidance for hard matches is unchanged.

Was form useful when the tiers are wrong? Results follow hidden skill and the organizer's tiers are off by 0.4 or 0.8 standard deviations; "lopsided" is the share of matches whose favourite by true skill had more than a 70% chance:

| Players, misjudged by | Lopsided, form on | form off | Uneven by tier, on | off |
| --- | --- | --- | --- | --- |
| 10, 0.4 | 27.9% | 26.2% | 17.6% | 9.9% |
| 14, 0.4 | 23.8% | 24.6% | 5.3% | 2.7% |
| 14, 0.8 | 35.2% | 35.3% | 4.9% | 2.6% |
| 16, 0.4 | 22.4% | 22.7% | 5.2% | 2.9% |

Form helped by 0.3 to 0.8 points at most when tiers are wrong, and cost 1.7 points with 10 players; it never changed waits, rotation or who plays. Its effect on unevenness is the larger one.
