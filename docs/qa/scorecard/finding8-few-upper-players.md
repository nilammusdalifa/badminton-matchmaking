# Finding 8: why nights with few A and B players get more uneven matches with Hard matches on

100 nights per row, 2 courts, defaults (Hard matches every 2nd round, Pair by form), results follow true tier,
roster shuffled. "Uneven" is teams 2 or more tier points apart by true tier. Simulated 2026-12-26 on branch
`claude/matchmaking-audit-fixes` (commit after phase 1).

| Roster | Hard matches | Uneven overall | Hard + lower games (share of matches, uneven) | No-D relief games (share, uneven) | Other mixed matches uneven |
|---|---|---|---|---|---|
| 3 A/B of 12 (1A 2B 5C 4D) | off | 10.9% | - | - | 10.9% |
| | on | 11.4% | none happen | 13%, **22.5%** | 9.7% |
| 4 A/B of 12 (2A 2B 4C 4D) | off | 9.6% | - | - | 9.6% |
| | on | 12.0% | 12%, 0.0% | 8%, **19.0%** | 13.1% |
| 2 A/B of 12 (2A 6C 4D) | off | 13.6% | - | - | 13.6% |
| | on | **18.4%** | none happen | 16%, **44.6%** | 13.5% |
| 0 A/B of 12 | off | 1.8% | - | - | 1.8% |
| | on | 1.2% | none happen | 14%, 0.0% | 1.4% |
| 6 A/B of 12 (3A 3B 3C 3D) | off | 9.7% | - | - | 9.7% |
| | on | 7.6% | 34%, 2.7% | 7%, 8.8% | 10.2% |
| 3 A/B of 16 (1A 2B 7C 6D) | off | 5.5% | - | - | 5.5% |
| | on | 5.6% | none happen | 4%, 9.1% | 5.5% |
| 5 A/B of 11 (5A 3C 3D) | off | 11.7% | - | - | 11.7% |
| | on | 12.6% | 22%, 1.0% | 5%, **50.5%** | 13.6% |

## What it shows

- Hard matches need four confirmed A/B players, so with fewer than four they never happen ("none happen"). The setting still
  changes the night, because it also switches on the **no-D relief game**: a match with no D in it, for a C who has carried a D
  twice (`midPick` in `src/lib/hardGames.ts`).
- With few A/B players, the pool without Ds is mostly Cs plus one or two A/B players. Such a foursome is often A + C + C + C
  (best split 4 v 2) and cannot be split evenly. With 2 to 5 A/B players 19% to 50% of relief games are uneven, against about 10% of
  other matches; with more room it is lower (9.1% with 3 A/B of 16, 8.8% with 6 of 12) and 0% with no A/B at all.
- The hard and lower games themselves are rarely uneven (0% to 2.7%).
- Where relief games are even (0 A/B: all C and D) nothing gets worse.
- With 4 A/B players the other mixed matches also get a little worse (9.6% to 13.1%) and the longest wait goes from 27 to 36 minutes:
  a hard game takes four of the few upper players, leaving the rest a more constrained pool.

## Not changed

No rule was changed for this finding (agreed in the brief: report before changing). Candidate rules for a decision:
1. Skip the relief game when no even split of the no-D pool exists (`bestSplitGap(four) >= 2`).
2. Skip the relief game unless at least two confirmed A/B players are free.
3. Leave as is and rely on the note beside the setting.

What was done: Manage now says so beside the Hard matches setting when there are fewer than four confirmed A/B players
(hosts and guessed tiers do not count).
