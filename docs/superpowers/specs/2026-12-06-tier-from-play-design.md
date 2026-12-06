# Tiers that follow how people play: suggestions, a watch mark, and pairs that follow form

## Why

The organizer sets everyone's tier (A to D) and keeps moving people up and down by hand
after watching them play: "if I feel the tier is not suitable". Two things drive that
judgement: how someone plays (shots, speed, positioning, which the app cannot see) and
the score gap (which it can). Today the app helps only with new players (the tier check
for a guessed tier, built earlier); once a tier is confirmed the app never looks at that
player's results again.

When making pairs by hand the organizer also adjusts for how someone is doing tonight:
a player who keeps winning gets a harder match, a player who keeps losing is paired with
a stronger partner "so maybe they can win". The app's pairs follow the letters only, and
the comment on `pickBalancedFoursome` says results are deliberately kept out of
matchmaking. This piece makes a small, bounded, visible exception to that for tonight's
pairs, and nothing else about results changes how people are picked.

This is piece 3 of 3 agreed with the organizer (piece 1: Next match; piece 2: level
rounds; both built and merged).

## What the organizer wants (their words, kept)

- Tiers that are less often wrong, because they change a tier back and forth after
  someone has played, from "how they play, and the score gap".
- "If someone always wins or mostly wins, I will make a pair with higher difficulty. If
  someone loses many times, I will pair them with the high tier, maybe they can win."
- "I don't want the higher tier to only play hard games, so it will be fair."
- The app decides the details ("decide the best option"); suggestions never change a
  tier without a tap.

## Goals

1. After a player has finished a few matches, the Session tab suggests a tier change when
   their results clearly beat or clearly miss what their tier predicted. One tap applies
   it; one tap dismisses it.
2. The organizer can mark any player "keep an eye on" (from how they play). Their matches
   then show in the same card with Move up / Move down, whatever the results say.
3. A player on a winning run is paired more demandingly and a player on a losing run more
   kindly, for tonight, by a bounded amount and with a visible reason.
4. No A or B player plays hard games in more than half of their matches, give or take one match.
5. Rotation stays fair: games gap, longest wait and "nobody plays three in a row" are no
   worse than today by more than the limits already in the simulations.

## Non-goals and anti-goals

- No automatic change of anyone's tier, ever. No hidden rating that moves by itself.
- Rankings, scores, the tier points used for Rankings (`tierPointsOf`) and the
  expected-value maths do not change.
- Who plays first (waiting order, must-play rule) does not change; form only affects how
  the chosen four are split and which four of the free players are grouped.
- Hard and lower games (level rounds) stay decided by the listed letters. Form never
  makes someone "upper" or "lower".
- Anti-goals: a winning run permanently labelling someone; a streak turning a C into an A
  in effect; a player who has just changed tier being judged on matches from before the
  change; the same suggestion nagging after "Not yet"; upper players ending the night with
  mostly hard games.

## Approaches

| | What | Verdict |
|---|---|---|
| A | Tier suggestions from results (score gap) + a watch mark for judgement by eye; form nudges tonight's pairs; hard-game share cap | **Chosen** (organizer asked for the first three; I chose to build the nudge as automatic with a switch) |
| B | Same, but the form nudge is only a hint in the Edit sheet | Safer, but the organizer already makes these pairs by hand; the app would still not do it for them |
| C | A hidden rating per player updated by every match | Too noisy at 3 to 5 games a night; takes the decision from the organizer; left for later |

## Design

### Definitions

- **Finished match that counts:** `completed`, `counted !== false`, not `scorePending`.
- **Verdict** of a match for a player: as `buildTierChecks` computes today (`gameValue` minus
  `expectedValue` against `TIER_CHECK_MARGIN` 0.35): "above", "about", "below".
- **Since the tier was set:** matches finished after the player's tier was last changed or
  confirmed (see Data). A player's first matches count from their first game. Measured as the
  number of matches that had been started when the tier was set (matches are only ever
  added at the end), so adding a score later to an earlier match cannot move it.
- **Form** (for pairing only), from a player's last four counted finished matches (ties
  skipped), with at least three: **on a streak** when they won three or more of them;
  **struggling** when they lost three or more. Otherwise none. Works in all result modes
  that record a winner ("Winner only" and "Final score"); with result mode "none" there is
  no form.
- Form is derived from matches every time, never stored, like `recentForm`. Ties are
  removed first (as `recentForm` does), then the last four are taken. Each match counts
  by its own result mode; a match with no winner ("none") does not count. **Only matches
  since the tier was set count**, so after a tier change form is none until three matches
  have been played at the new tier (a player just moved up is not also nudged up).

### Tier suggestions (the score gap)

- Shown on the Session tab for every player whose tier is confirmed (guessed tiers keep
  the existing new-player check), when since their tier was set they have at least 3
  matches whose verdict is known, **at least 2 clearly above** (suggest one tier up) or
  **at least 2 clearly below** (suggest one tier down) and **none the other way**.
- Needs scores: only matches with a recorded score (result mode "Final score") give a
  verdict that counts here. In "Winner only" nights there is no suggestion (a nominal 1 to 0
  would make every win look "above"). The watch mark still works.
- The card lists the matches (partner, opponents, score, verdict, as the new-player card
  does) with the proposed tier, **Move to B** and **Not yet**. Move applies
  `changeTier` and resets "since the tier was set". **Not yet** hides it until the player
  has finished 2 more counted matches (`rankGames` at the tap plus 2). If a later fix or
  delete shifts a count by one, the suggestion may come one match early or late: accepted,
  it is only a suggestion.
- A player at A is never suggested up, one at D never down.

### Keep an eye on (how they play)

- In a player's actions menu (the one that already has rest/skip), a toggle "Keep an eye
  on" / "Stop watching". It is saved with the player (`watch`, only `true` or absent).
- A watched player is shown in the same card (any tier, any result mode, from their first
  finished match, even with no verdict) with **Move up** and **Move down** (where
  possible) and **Done watching**. "Done watching" clears the mark, and so does every way
  of setting a tier (`setTier` and `changeTier`: the card, the edit paths, confirming a
  guessed tier).
- One card per player: a watched player is never also shown as a suggestion or in the
  new-player check; the watch card takes their place (a guessed tier is still shown on it
  with its "?").

### Pairs that follow form

- Team balance counts a player's points as `splitPoints` does today (tier points, a guessed
  tier counts halfway to D) **plus 0.5 when on a streak and minus 0.5 when struggling**.
  Everything that balances teams reads the same number, so the app's pick, the planned
  matches, `bestSplitGap` and the hand-pick warnings all agree. No clamping: a struggling
  D counts as -0.5 (the numbers are only summed and compared).
- Planned matches: the locked part of the plan stays as shown (the existing "Lock planned
  matches" rule); the live preview and every match planned after a result follow form.
  Turning "Pair by form" on or off clears the plan so it is rebuilt at once, as
  "How often" does. A score correction does not re-plan anything.
- Effect, in plain words: a streak player is balanced as if half a tier stronger, so they
  tend to get a weaker partner or stronger opponents; a struggling player the opposite.
  Bounded by the 0.5 so it only decides between splits that are already close, never
  turns an A+A vs C+C foursome around.
- Does not change `isUpper` / `isLower` / `matchLevel`, hard or lower game membership, or
  `tierPointsOf` (Rankings).
- Visible: the Queue rows show a small tag next to the name ("on a streak" /
  "struggling"), and the balance note of a match with such a player in it (on a free
  court, in Up next and Then) names them ("Dery on a streak · …"). Running court cards
  show only the names, as today. One switch in Manage, "Pair by form", turns the nudge
  off for the session (default on); the tags and the suggestions stay.

### Hard-game share (fairness for the upper tier)

- A player counts a match as hard when it is an all-A/B match (`isHardMatch`), counting
  matches on court and finished.
- An A or B player is **eligible for a hard game only while twice their hard matches are
  at most the matches they have played** (`hard × 2 ≤ played`, counting matches on court,
  matches planned in the plan's own look-ahead, and finished ones). So the first hard game
  is allowed, then a mixed match comes before the next one: their hard share stays within
  one match of half. It applies only at "Every round" (agreed with the organizer, 2026-12-07:
  at "every 2nd" and "every 3rd" the rhythm already leaves mixed matches in between, and
  applying it there cut hard games below what happens by chance).
- It is a rule on who joins a planned hard game: when fewer than four free upper players
  are eligible the round stays mixed and the hard game stays due, as the rhythm already
  says. A must-play upper player still plays the hard game (the must-play rule is not
  overridden).
- With "Hard matches" off nothing here applies.

### What the organizer sees

- Session tab: the suggestion / watch card (above the queue, shown only to those who can
  change tiers), tags for form, "Keep an eye on" in the player menu.
- Manage: the "Pair by form" switch next to "Hard matches", with a one-line hint.
- Wording is the builder's, in `src/lib/copy.ts`, at phone width (375 px).

### Data

- `Player.watch?: true`, `Player.tierSince?: number` (matches started when the
  tier was last set or confirmed; absent means 0), `Player.suggestHiddenAt?: number`
  (`rankGames` when "Not yet" was tapped; absent means never). Only ever set when meaningful, never
  `undefined` (Firebase rejects it).
- `AppState.pairByForm: boolean` (default true; saved and synced like `hardGames`,
  missing means true).

## Constraints

- All strings in `src/lib/copy.ts`; works at 375 px; the repo's style tests apply to new
  CSS.
- Every existing simulation assertion must still pass. The form nudge and share cap change
  who plays with whom, so the simulations are re-run; any limit that no longer holds is
  reported and agreed with the organizer before it is changed (as in pieces 1 and 2).
- Hard checkpoint: after the planner change, run all simulations; if any existing
  assertion fails, stop and hand the numbers over.
- The simulations need results that follow skill for form to mean anything (today team 1
  always wins). Add a scenario option so that, in the hidden-skill mode, team 1 wins with
  probability 1 / (1 + e^(-0.62 × gap in summed true skill)) (the slope the existing
  `lopsided` metric uses) and the score is 21 against a random lower number. Checks, on
  the same seeds with "Pair by form" on and off: the share of lopsided matches
  (`lopsidedShare`, favourite above 70%) is at most 1 point higher on than off; games gap,
  longest wait and three in a row are no worse; no upper player's hard share exceeds half
  by more than one match. Also report, for the 2 December roster, the hard-game counts
  with the share rule on and off.
- Do not enter the umpire PIN anywhere; verify in a local session only.

## Left to the builder

- Where in the Session tab the card sits, its look, and exact wording.
- How to share code with the new-player check and `TierCheckCard`.
- Whether the 3-match and 2-of-3 thresholds and the 0.5 nudge are named constants (they
  should be, with the reasoning next to them).

## Checks

- Unit tests: form from the last four (3 of 3, 3 of 4, 2 of 4, ties skipped, fewer than
  three); suggestion rules (3 matches, 2 clearly one way and none the other, resets after
  a tier change, hidden for 2 matches after "Not yet", off in Winner only, never above A
  or below D); watch mark shows regardless of verdicts; split points with form; the share
  rule (alternates at "every round", must-play still plays); old data without the new
  fields.
- Component tests: the card's buttons, the tags, the switch.
- Simulations: the checks above and all existing ones.
- Browser, local session with the 2 December roster: a winning run shows the tag and the
  next pair changes; a suggestion card appears and applies; the watch mark shows a card.
