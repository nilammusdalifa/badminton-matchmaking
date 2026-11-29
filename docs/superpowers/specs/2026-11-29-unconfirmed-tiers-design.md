# Unconfirmed tiers: a fair first match for new players

## Why

New players get a guessed tier: their self-rating from another app (Ayo), or B by
default. The organizer watches their first match, then keeps or changes the tier,
and their later matches are balanced. The problem is that first match. The guess is
usually too high, sometimes by a lot ("intermediate" listed as A who plays like a B or
D), and rarely too low. Today the app trusts the guess fully when it splits teams: a
listed A is paired with the weakest player to balance them out. So a real D listed as
A gives D+D against B+B, which the other three don't enjoy.

## Goals

1. A new player's first match stays reasonable whichever way the guess is wrong:
   within about 2 tier points, against about 4 today.
2. The organizer still sees how the new player plays in that first match.
3. After it, confirming or changing the tier takes one tap.

## Non-goals and anti-goals

- Not a learned or weekly rating; the organizer's judgement stays the source of tiers.
- No automatic tier changes or "looks like a C" suggestions: one match is too noisy
  for a one-step call (see `2026-11-01-tier-check-findings.md`).
- Rankings don't change: they keep using the listed tier, and they already re-score
  the whole night when a tier changes.
- Anti-goal: anything that makes adding a player slower at the door.

## Approaches considered

| Approach | Worst first match (claimed A, plays like D) | Verdict |
|---|---|---|
| Count an unconfirmed player halfway between the listed tier and D | about 2 tier points | **Chosen (user)** |
| Count them one tier lower | about 3 | Simpler, but big overclaims still lopsided |
| A special "test match" picker around the newcomer | about 2 | A second picking path beside wait order and no-3-in-a-row; more risk for little gain |
| Only a confirm prompt, matchmaking unchanged | about 4 | Doesn't fix the first match |

## Design

### Unconfirmed flag
- New optional player field `tierUnconfirmed?: true` (saved with the player like
  `isHost`; left out when false, never `undefined`; missing means confirmed, so every
  existing roster player is confirmed).
- Set on every player added: setup wizard, Manage "+ Add player", paste-a-list.
- Cleared by: any tier change (`setPlayerTier`, the Rankings card's tier picker,
  `updatePlayer` when the level changes), or a "Keep tier" tap. It's saved with the
  player, so it carries over to the next session until cleared.

### Matchmaking counts them halfway to D
- One helper, `splitPoints(p) = confirmed ? tierPointsOf(level) : tierPointsOf(level) / 2`
  (A 1.5, B 1, C 0.5, D 0). Every team-splitting and balance use of tier points in
  `session.ts` reads it instead of `tierPointsOf(level)`: `pickBalancedFoursome`,
  `freshSplits`, `bestSplitGap`, the split gap in `pickFour`, `pickFillers`,
  `unevenPlayers`, and the uneven-teams rule in `handPickWarnings`.
- Hard games: an unconfirmed player is neither upper nor lower (like a player with no
  tier). They're never in an all-A/B match, never "carried" or carrying, and don't
  trigger the A-with-C avoidance.
- Rankings (`recomputePlayerStats` / `expectedValue`) keep the listed tier.
- Matchmaking stays a whole-number problem except for these halves; comparisons work
  on numbers already, so no rounding is needed.

### Telling the organizer
- Wherever tiers show to the umpire (queue rows "· Tier A", the court card's
  "Teams balanced by tier (A+C vs B+B)", the edit sheet), an unconfirmed tier reads
  "A?" so it's clear it's a guess. The read-only player view already hides tiers.
- After an unconfirmed player's first completed match, a card on the Session tab
  (umpire only) lists each unconfirmed player who has played: name, listed tier, and
  their matches tonight with scores, plus "Keep A" and the A/B/C/D picker. A result well
  below or above what the listed tier predicted is marked ("below what an A pair was
  expected to do"), as a fact about the match, not a suggestion. The card disappears
  when nobody is left to confirm.

## Constraints

- Firebase rejects `undefined`: the flag is set only when true and deleted when cleared.
- Every existing simulation assertion must still pass (sim rosters are all confirmed,
  so they shouldn't move). New sims: a roster with one or two unconfirmed overclaimers
  (listed A, plays like B/C/D) whose first match is within 2 tier points of the truth.

## Left to the builder

- Exact copy, within `copy.ts` house style.
- The "well below / above" threshold (suggested: game value 0.15 or more off expected).
- Where exactly the Session-tab card sits relative to the health strip.
