# Next match: keep the night moving without entering the last score

## Why

The organizer runs open play (14 players, 2 courts) and also plays, to fill empty
slots, so during a game they are not looking at the phone. Both courts start and end
together. When the games end they call the next names (8 at once), then make the pairs
by hand while the players stand there. Only then, much later, do they enter anything.

The app wants a different order: save the last result, get a suggestion, start the
match. It refuses to start a match on a court whose last result is not saved ("court
busy"), and refuses a player who is still on another court. So at the busiest moment it
is in the way and gets skipped. On the 2 December night (19 matches) nothing was entered
for 33 to 42 minutes on each court, then six matches were entered in 14 minutes. While
nothing is entered, the queue, who has waited and who just played are all wrong, so the
app's suggestions cannot be trusted when the organizer next looks at it.

Intent: the app follows how the night is really run. Names are called first, pairs are
made by hand, and scores are entered later, by the organizer or by a helper.

This is piece 1 of 3 agreed with the organizer. Piece 2 (courts by level: an upper and a
lower court from the 8 names, with the fairest pairs) and piece 3 (a truer idea of skill
than the letters A to D) come later and are not part of this design.

## Goals

1. Starting the next match on a court takes at most 6 taps: Next match, four names, Start.
   Today it takes about 11 or more (save the result, open manual assign, four dropdowns).
2. From the moment the next match starts, the app knows who is on court and who is free,
   without the last score. Rotation is right at once.
3. A match closed this way can be scored later with one tap (winner mode) or the usual
   scorekeeper (score mode), by the organizer or anyone who can enter scores today.
   Nothing counts in Rankings until it is scored.
4. Naming the four players is tap-based everywhere the app asks for it: starting on a
   free court, editing a planned match, and Next match.

## Non-goals and anti-goals

- Not changing who the app suggests or how pairs are balanced (piece 2).
- Not a single "both courts finished" screen (approach C below); possible later.
- Not detecting that a game has ended by itself.
- Not changing the scorekeeper sheet, roles or PIN rules.
- Anti-goals: a mis-tap that silently loses a score; matches left unscored vanishing
  from the results at the end of the night without a word; Rankings counting an unscored
  0 to 0.

## Approaches

| | What | Verdict |
|---|---|---|
| A | A "Done, score later" button that frees the court; start the next match as today | Smallest, but two steps per court |
| B | "Next match" on a court that is still playing: tap the four names, Start; the old match is kept as "score later" for you | **Chosen by the organizer** |
| C | One screen for "both courts finished": tap 8 names, start both courts | Fastest, biggest; later, once B proves the idea |

## Design

### Score later (data)

- New optional `Match.scorePending?: true`, saved with the match, only ever `true` or
  absent (Firebase rejects `undefined`). Absent means not pending, so old data loads
  unchanged.
- Closing a running match "score later" (score and winner modes) sets `status:
  "completed"`, `counted: false`, `scorePending: true`, and keeps whatever points were
  on the board (they are replaced when it is scored). In "none" mode there is nothing to
  add later: it closes like the existing `quickFinish` (0 to 0, completed, no flag).
- It counts as a game played for rotation and in `completedCount`, like an ended-early
  match, and is left out of wins, losses, points and Rankings by the existing
  `counted: false` rule.
- The four players are freed exactly as when a result is saved: `applyAfterMatch` stamps
  them free now and applies any "rest after this match" or "leave" chosen while on court.
  If the scorekeeper is open on that match it closes.
- Scoring it later:
  - Score mode: the "Add score" button opens the existing scorekeeper on that completed
    match (`openScorekeeper`), at the points that were kept on the board (0 to 0 when none
    were entered, which is the usual case when the organizer is playing). Saving "final" removes `counted`, `endedEarly` and
    `scorePending`. Saving "ended early / don't count" removes `scorePending` only (the
    organizer decided not to score it), and `counted` stays false.
  - Winner mode: "A won" and "B won" set 1 to 0 or 0 to 1 and remove `counted` and
    `scorePending`. No change to `completedCount`; no `applyAfterMatch`.
- Deleting a pending match works like deleting any completed match.

### Next match

- A court card that is playing, for anyone who can enter scores (the organizer and a
  remote PIN umpire; not a read-only watcher), gets a "Next match" button next to its
  score buttons. It shows while the court has a running match, both in the "playing" state
  and in the existing `scoreNeeded` state (the points on the board have reached the
  target, so the game is over; the kept points then become the starting point for
  "Add score"). Nothing shows once the session has ended.
- It opens the edit sheet for that court. The title reads "Next match – Court 1". A
  line under the hint says "Court 1 is still playing. Starting this match ends it; add
  its score later." (In "none" mode: "Starting this match ends it.")
- Names offered: everyone ready and not playing, in the queue order the app uses
  (`playerPriority`), then the four on this court's running match under "Finishing on
  Court 1" (they will be free by then, and the organizer often continues). Players on
  another court's running match are not offered; with two courts the organizer does Next
  match on the first court, then the second, and the players of the first are free for it.
  A player with "rest after this match" or "leave" set is not offered either: their
  choice is honored, and clearing it first is the way to include them.
- The slots start empty and Auto-fill is not shown on this sheet. The organizer calls the
  names first and pairs them by hand, and suggestions for a court that is still playing
  belong to piece 2.
- Start does two things in one state update, so nothing is half done: first the running
  match is closed score later (above), then the new match starts as
  `startMatchWithPlayers` does today (counter snapshot taken after the close, partner
  requests and planned matches updated, toast). If the check fails (not four different
  players, or one is on another court), nothing at all changes.
- The note in the sheet is the only warning; there is no extra confirmation and no undo.
  The old match is never lost: it is in "Scores to add" and can be scored or deleted.

### Tap picker

- The edit sheet's four dropdowns are replaced by four labelled slots (Team A: two,
  Team B: two) above a wrapping list of name buttons.
- Tapping a name fills the first empty slot in the order A1, A2, B1, B2. Tapping a name
  that is already placed, or a filled slot, clears that slot. A placed name shows as
  selected (`aria-pressed`). Slots keep today's labels ("Team A, player 1").
- Kept as they are: title, hint, Auto-fill, the "less fair than the app's pick" warnings,
  Cancel, Start, and the sheet opening with the app's suggestion already in the slots.
- Used for all three entry points: Edit on a free court, editing a planned match, and
  Next match. The existing edit state (`editT1A` to `editT2B`, `editablePlayers`) stays.

### Scores to add (Session tab)

- A strip above the queue, shown only to those who can enter scores and only when at
  least one match is pending. Title "Scores to add"; one row per pending match:
  "{court} · {team 1} vs {team 2}" with "Add score" (score mode) or "A won" and "B won"
  (winner mode).
- Each row follows the match's own result mode (as the court cards do), not the session's
  current one. The winner buttons carry the winning team's names ("Fikri & Monyta won"),
  so a wrong tap is harder. A wrong winner tap can only be undone by deleting the match,
  as with a wrong "Team A won" tap today (the Matches tab edits scores only in score mode).
- The Matches tab and the Recent results list show a pending match with a "Score needed"
  tag and a dash in place of the score, not "Ended early" or "Not counted" and not 0 to 0.
  The Matches tab's existing edit-score button works in score mode.
- The new-player tier card (from the unconfirmed-tier work) still lists a new player after
  a pending match, because the organizer judges the tier by watching the game, not by the
  score. Its match line reads "Score needed" in place of the score, with no verdict until
  the match is scored.
- Ending the night: the end confirmation adds a line when matches are still pending,
  "N matches still need a score. They won't count in Rankings."
- The court state `scoreNeeded` the app already has is a running match whose points have
  reached the target and still need saving. "Score later" is the same idea one step
  further, with the court already free, so they share the "Score needed" wording but
  not the code or the data.

## Constraints

- Everything works at phone width (375 px); the repo's style tests (text at least 14 px,
  spacing) apply to the new CSS.
- All strings in `src/lib/copy.ts`.
- Rankings math, matchmaking and the simulations are unchanged; the existing tests and
  simulations must still pass.
- Do not enter the umpire PIN anywhere; verify in a local session only.

## Left to the builder

- Exact wording and the look of the name buttons and the strip, within house style.
- Where the strip sits in the Session tab, and how it is ordered (suggested: oldest first).
- How to share the close-then-start logic with `startMatchWithPlayers`.

## Checks

- Unit tests: closing score later (flags, completed count, rest and leave choices, free
  time stamped, the new match's snapshot taken after the close); scoring later in both
  modes; Rankings ignore a pending match; the end-of-night line; old data without the flag.
- Component tests: the picker's tap rules; the Next match button only on a playing court
  and not for watchers; the strip.
- Browser, in a local session with 2 courts: end both courts with Next match, with the
  organizer continuing into a new match, then add the scores from the strip.
