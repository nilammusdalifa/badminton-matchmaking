# Fairness fixes: hand changes, late arrivals, tier weight in rankings

## Why

A fairness review of the matchmaking code, then a replay of a real night (Go Badmin,
11 players, 1 court, 12 matches, session `s1790691035421`) through the app's own
picker, found:

- The app's own picks were fair. Of 12 matches, 3 were changed by hand and 2 more were
  re-split by hand. Those changes made the night's two most lopsided early games (#1
  30–20, #3 30–18: the app's split was 4 v 4 on tiers, the hand split 5 v 3). They also
  left a 2-game gap: match #12 put Rifaldi on for a second match in a row while four others
  had waited, and the app's pick would have left nobody more than 1 behind. The edit
  sheet says nothing about what a change costs.
- A late arrival plays every other match until they've caught up on games (Arria, who
  arrived at match 5, played 5 of the last 8, while everyone else played about one in
  three). The group wants turns, not equal totals.
- A one-step change to a host-set tier moves a player's Rankings score by 6–8 points.
  In that night it would have changed who finished 1st.

Partner requests jumping the line are out of scope for now, by the user's call.

## Goals

1. The host sees, before starting a hand-changed match, what it costs and who it costs.
2. Someone who checks in late, or comes back from rest, joins the line and takes turns.
   They get no extra games to catch up.
3. A wrong tier label moves a Rankings score about half as much as today.
4. A true tie in who plays next no longer goes to whoever is higher on the roster.

## Non-goals and anti-goals

- No blocking, and no required reason, on hand changes: the host often knows things the
  app doesn't (an injury, a request).
- Shuffle options are the app's own picks and get no warning.
- Not fixing 5 players on 1 court playing 4 in a row: the numbers allow nothing else.
- Anti-goal: anything that adds taps at the court for the common case. The warning
  only shows when something is actually worse.

## Approaches considered

| Area | Options | Chosen |
|---|---|---|
| Hand changes | Warn in the sheet · Warn and ask for a saved reason | **Warn** (user) |
| Late arrivals | Take turns: credit them level with the fewest-games player · Slower catch-up (at most one game above the group's pace) | **Take turns** (user) |
| Rankings | Halve the tier step · Drop a player's own tier from their own expectation ("results only") | **Halve the tier step** (user) |

## Design

### 1. Warning in the edit-match sheet

A pure function in `src/lib/session.ts` (for example `handPickWarnings(players, matches, t1, t2)`)
returns up to three plain-language notes. The sheet shows them above Start when the four
dropdowns hold a valid four, and they update live as the host changes picks:

- **Skips someone who waited longer:** a ready player who isn't playing, isn't in the
  four, and has waited more matches (`skipped`) than the shortest-waiting player in the four.
  "Arief has waited 1 match." When there are several, name the longest waiters, two
  at most, and give a count for the rest.
- **3 in a row:** anyone in the four with `consecutiveGames >= MAX_CONSECUTIVE`.
  "Rifaldi would play 3 in a row."
- **Uneven teams:** the chosen split's tier gap is more than `bestSplitGap` of the same
  four. "Teams 5 v 3 on tiers (even split: 4 v 4)." The Player view hides tiers, but this
  sheet is umpire-only, so tiers can be shown.

No notes means nothing is shown. Start stays enabled either way. The wording goes in
`copy.ts`. This applies both to starting a match on a court and to editing a planned
(queued) match.

### 2. Late arrivals take turns

New optional player field `creditGames` (rotation only, never shown, saved with the
session; the key is left out when 0, never `undefined`). Wherever matchmaking reads
`games`, it uses `games + creditGames`: `priorityScore`, the `spread` term and `minGames`
in `groupCost` / `pickFour`, and `isBehind` / `mostMatchesPlayed` / the "Fewest matches"
card (so games missed by arriving late aren't flagged as behind). Rankings, the
games-played numbers players see, and highlights keep real `games`.

When a player joins the rotation (check-in, resume from rest, rejoin, or added as ready),
`creditGames` is raised so that their total (games + credit) equals the fewest that anyone
else currently in the rotation has. It is never lowered. At the start of a night nobody
has played, so the credit is 0 and nothing changes. A player already at or above the fewest
gets nothing. Their `skipped` starts at 0 and `idleSince` at the moment they join, so they
go to the back of the line among equals. A new session clears the credit.

### 3. Gentler tier step in rankings

`TIER_STEP` goes from 0.1 to 0.05. The 0.2–0.8 bounds and everything else stay. Update the
umpire explainer in `copy.ts` ("adds 0.05"), the `expectedValue` unit test, and any
ranking-sim figures in comments or assertions that move. Report the before and after numbers
from `rankings.sim.test.ts`.

### 4. Tie-break without roster order

In `playerPriority`, a full tie after `idleSince` goes to a stable hash of the player id
instead of roster order, so whoever was typed in first no longer always wins.

## Constraints

- Firebase rejects `undefined` values: optional keys are left out.
- Sessions saved before this (no `creditGames`) load as 0.
- Every existing simulation assertion must still pass; late-arrival scenarios should
  show lower or equal "longest wait" for the regulars.

## Left to the builder

- The exact copy wording, within the house style in `copy.ts`.
- The exact hash in §4, as long as it is deterministic.
- Whether the warning uses the app's current pick for its "even split" figure, or
  `bestSplitGap` alone (either is fine; `bestSplitGap` is simpler).

## Checks

- Unit tests for `handPickWarnings`, the credit on join, and the tie-break.
- Rerun the matchmaking and rankings simulations, and the replay of `s1790691035421`:
  with the app's picks, no player should finish more than 1 game behind.

## Changes during the build (agreed with the user, 2026-11-29)

- **§3 tier step 0.05:** measured over 300 simulated nights, same-tier order is unchanged
  (70–75%) and the whole order follows true skill better, but easy draws count for about
  50% more (draw luck 0.20 → 0.29–0.33). The user kept 0.05; the rankings sim limits were
  reset just past the new numbers.
- **§4 tie-break dropped:** the four who come off a court share one "free since" time, so
  ties happen after every match, not rarely. A hashed tie-break broke 11 simulation checks
  (on 1 court, hard games almost stopped; small groups got fewer partners). Roster order stays.
- **Late arrivals:** with matches locked and 4 arriving at 20:00, the worst of 60 nights
  repeats one foursome once (93% new groups). That one floor is now 0.93, not 0.95.
