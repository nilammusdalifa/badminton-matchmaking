# Level rounds: a hard game for the upper players, a good game for the lower ones

## Why

At open play the organizer calls the next names and then makes the pairs by hand. What
they want from a round is: a hard game for the upper players (A and B), a good game for
the lower players (C and D) so they are not stuck carrying or being carried, and the
fairest pairs in each.

The app does not do this. It picks who plays by waiting order, then pairs an A with a C
or D to even out the tier points. In a simulated night with the 2 December roster
(14 players: 5 A, 1 B, 7 C, 1 D, 2 courts, 24 matches), 21 of 48 pairs were two or more
tier steps apart. The app plans an all-A/B hard game only after an A or B has carried a
C or D partner twice, and it has no game for the lower players among themselves. On
2 December the organizer made the level games by hand (9 of 19 matches had all four
players within one tier step; waiting order alone gives about 4).

This is piece 2 of 3 agreed with the organizer. Piece 1 (Next match) is built. Piece 3
(a truer idea of skill than the letters A to D) comes later and is not part of this.

## What the organizer wants (their words, kept)

- A hard game for the upper players "once every two rounds, when 4 upper players are free".
- The other court in that round is "also a hard game for the lower tier": a game among
  the lower players, with fair pairs.
- The four for the hard game can include upper players who have just come off court.
- Who plays first is still decided by check-in order and waiting.
- The rounds in between are normal mixed games with the fairest pairs.

## Goals

1. Every second round, when four upper players are free, the plan is a hard game plus a
   lower game (with 2 courts), each with the fairest pairs.
2. A and B players are paired with C and D players much less often than today.
   (Measured on the simulated night; the numbers are reported, not pre-set.)
3. Rotation stays fair: the gap in games played, the longest wait and "nobody plays three
   in a row" are no worse than today by more than the limits already in the simulations.
4. The organizer sees on the Session tab which planned match is the hard game and which
   is the lower game, and can fill the Next match sheet from a planned match in one tap.
5. The organizer can change how often it happens (every round, every 2nd, every 3rd)
   from Manage, mid-night, without rebuilding anything.

## Non-goals and anti-goals

- Not changing who plays first, or the must-play rule (anyone who has waited a quarter of
  the group's size plays).
- Not a rating or any new idea of skill: tiers (A to D) only; piece 3 is separate.
- Not the "both courts finished" screen, and not new pair-making for hand-picked names:
  the organizer can still tap any four names.
- Not changing Rankings, scores, roles or how a match is recorded.
- Anti-goals: a lower player left waiting while upper players jump ahead again and again;
  upper players ending the night with many more games than the rest; a hard game that
  forms only by keeping someone out three nights running.

## Approaches

| | What | Verdict |
|---|---|---|
| A | The plan itself becomes level rounds every second round; planned matches are labelled; the Next match sheet gets "use planned match" | **Chosen by the organizer** |
| B | No plan change; after the organizer taps names, suggest the court split and pairs | Small, but the app still picks the 8 names the old way and nothing makes the hard game happen |
| C | Both | Most complete; B can come after A has proved itself |

## Design

### Terms

- **Upper** is A or B, **lower** is C or D, as `isUpper` and `isLower` already say. A
  player whose tier is still a guess (`tierUnconfirmed`) is neither, so they play only in
  mixed games.
- **Free** means ready, not on court, not skipping the next round, not a host on standby.
  Someone who has just come off court is free (this is their second game in a row at
  most; `MAX_CONSECUTIVE` still stops a third).
- **A round** is as many matches as there are open courts.

### When a level round happens

- The switch is the existing "Hard matches" setting; with it off nothing here applies.
- **How often** is a setting beside the "Hard matches" switch: every round, every 2nd
  round (the default) or every 3rd round. Call it N (1, 2 or 3).
- A hard game is **due** when none has started yet, or when N × courts − 1 matches have
  started since the last hard game began. Every match started after it counts, its own
  companion lower game included. With 2 courts and N = 2 the order Hard, Lower, Mixed,
  Mixed, Hard has 3 matches after the first Hard. The thresholds, for 1, 2 and 3 courts:
  N = 1: 0, 1, 2; N = 2: 1, 3, 5; N = 3: 2, 5, 8. (With 1 court it reads "every N-th
  match".) "Courts" is the number of open courts when the plan is made, so it follows a
  court that closes or pauses during the night.
- Any all-upper match counts as a hard game for this, as `isHardMatch` already says,
  including one the organizer picked by hand or one that formed by chance in a mixed round.
- It **happens** when it is due, no hard game is already on court or planned, and at
  least four upper players are free. Otherwise the round stays mixed and the hard game
  stays due, so it comes at the first chance.
- Matches already locked in the plan (Lock planned matches, 8 or more waiting) are kept
  as they are, as today: a match shown ahead starts as shown. The hard game then comes at
  the first slot that is not locked, which may be up to a round later. A kept lower game
  goes stale, like a kept hard game, when the switch is off or a tier change leaves a
  non-lower player in it.
- This replaces the old trigger (an A or B who has carried a C or D partner twice). The
  "no-D" game for a C who has carried a D twice is not touched.

### The two games

- **Hard game:** four upper players, taken longest-waiting first, then earliest check-in
  (the rule the app already uses for ties). Pairs by `pickBalancedFoursome` (for example
  A+B against A+A).
- **Lower game (new):** four lower players, taken the same way. Pairs by
  `pickBalancedFoursome` (for example C+D against C+C). It is the next pick whenever a
  hard game is on court or planned, no lower game has started since that hard game
  began, and at least four lower players are free. That is worked out from the matches,
  so it holds when courts are staggered: if the other court frees while the hard game is
  still playing, it gets the lower game; if it frees after the hard game has ended, it is
  a normal mixed match. With fewer than four free lower players the slot is mixed; with
  more courts than two the extra slots are mixed. The lower game ignores carries: the
  "no-D" game stays as it is and happens in mixed rounds (it is blocked while a hard game
  is on court, as today).
- **One court:** only the hard game, every second match when four upper players are free.
- The existing guard stays: a hard game never goes ahead if it would leave a lower player
  waiting to the must-play line (`waitLimit`). With another court, the next slot (a lower
  game or a mixed match) seats up to four of them, so the guard only stops the hard game
  when more than four lower players are at the line; with one court any lower player at
  the line stops it. A must-play player whose tier is a guess also stops it, but only
  until they play, which the must-play rule makes happen in the very next slot. Upper
  players at the line are among the four longest-waiting, so they are in the hard game.
- First come, first played holds inside each group: nobody of the same level who
  checked in or waited longer is passed over for a level game.
- At the very start of the night no hard game has started, so the first round is a level
  round when four upper players are free.

### What the organizer sees

- Up next and Then rows say "Hard game" or "Lower game" (a tag beside the existing
  balance note), and the same tags show on a free court's suggestion.
- The Manage text for "Hard matches" describes the new rule (a hard game for the upper
  players, and a game for the lower players too) instead of the carry rule. Under the
  switch, three choices say how often: "Every round", "Every 2nd round", "Every 3rd
  round". They are shown only while the switch is on, and the plan follows a change at
  once.
- In the Next match sheet (and the edit sheet for a free court) a "Use planned match"
  section lists the planned matches ("Up next", "Then") with the tag and the four names;
  tapping one fills the slots with its teams. The organizer can still change any slot.
  The sheet's slots still start empty when nothing is tapped (piece 1's decision). A
  planned match with a player who is on another court's running match is shown dimmed and
  can't be tapped. On a free court's sheet, which opens with that court's own suggestion,
  the section lists the other planned matches.
- Reasons shown to a player in the queue ("passed over for…") stay truthful for the new
  games; a lower player waiting while a hard game runs reads like the existing hard-game
  reason.

### Data

- `QueueItem` and `Suggestion` gain `lower?: true` beside `hard?: true` (only `true` or
  absent). The rhythm is worked out from the matches.
- The how-often choice is saved with the session like the "Hard matches" switch (so a
  second device that runs the session sees the same plan): `hardEvery`, 1, 2 or 3;
  missing (older sessions) means 2.

## Constraints

- All strings in `src/lib/copy.ts`; works at phone width (375 px); the repo's style tests
  apply to new CSS.
- Firebase: optional keys only when true.
- Every existing simulation assertion must still pass. The hard-game simulations that
  measured the old carry trigger (carries, "every A/B gets hard games", A-with-C overlap)
  are re-measured; any limit that no longer holds is reported and agreed with the
  organizer before it is changed, as in earlier work.
- A hard checkpoint before any screen work: once the planner change is in, run all the
  simulations. If any existing assertion fails, stop and hand the numbers to the
  organizer; do not rewrite an assertion on your own.
- New simulation checks on the 2 December roster (5 A, 1 B, 7 C, 1 D; 14 players; 2
  courts; 3 hours) report: pairs two or more tier steps apart, games per player, longest
  wait, how many matches are level games. Stop and report if the games gap exceeds 2, if
  anyone plays three in a row, or if the longest wait grows by more than one match.
- Do not enter the umpire PIN anywhere; verify in a local session only.

## Left to the builder

- Exact wording of tags and the section in the sheet, and their look.
- How the plan carries "a hard game is already planned" and the rhythm count through its
  slot-by-slot world (it already tracks hard games on court and planned).
- Whether the lower game reuses the existing avoid-A-with-C machinery.

## Checks

- Unit tests: the rhythm for N = 1, 2 and 3 and 1, 2 and 3 courts (the thresholds above:
  due at the threshold, not before; stays due when fewer than four upper players are
  free); a missing `hardEvery` reads as 2; the lower game picks four
  lower players longest-waiting first and falls back to mixed; unconfirmed players never
  in either; the must-play guard.
- Simulations: the new checks above, and all existing ones.
- Browser, local session with the 2 December roster, 2 courts: the plan shows a hard game
  and a lower game labelled, "Use planned match" fills the sheet, the next round is mixed,
  the round after is level again.
