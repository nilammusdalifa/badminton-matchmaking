# Matchmaking audit: what changed and why (2026-12-26)

Branch `claude/matchmaking-audit-fixes`, from `36bcc0d`. 16 findings from the QA tracker (TC-02 to TC-40), fixed in three phases.
Numbers are from the scorecard (`src/lib/scorecard.sim.test.ts`, 100 seeded nights per case, default settings, results that follow
true tier); before/after tables are in `docs/qa/scorecard/` (`baseline-36bcc0d.md`, `final.md`). Decisions made with the organizer are marked.

## Phase 1: umpire trust

**1. Court 2's four never change when Court 1 starts (TC-39).**
The plan kept everyone's games in a row when two courts start together; a real start kept it only for some, so the recomputed pick
for Court 2 changed (6 of 10 rounds; 41 to 45 times per 100 nights with 10 to 12 players). Now: (a) `applyMatchStart` keeps the
games in a row of the four another free court offers (`offeredElsewhere`); (b) the plan looks one match further ahead and finishes
courts before counting sit-outs; (c) each device holds what a free court was offering when another court started (`holdOthers`, kept
on this device only, dropped on any change). Result: 0 changes in every case.

**2. Skip next sits a player out of one whole match (TC-14, TC-15).**
It used to end when any court started a match, so with two free courts the skipped player went into Court 2 at once, and the skip
counted as a wait. Now the first match started without them is the one they skip (`Player.skipUntil`, a match id, never a position),
it costs no sit-out, ends when that match finishes, is closed, or no longer exists, and cancelling the match restores it
(counter snapshot). A court that cannot fill without a skipper takes them when nothing is running, so nobody stays skipped.

**3. Games to 21 or 30 (TC-24).**
`pointsTo` (21 or 30) is a session setting (setup, Manage; missing means 21; a new night starts with the last choice), merged as a
setting, and saved on each match so a later edit uses the rule it was played under. `isOverTarget`, the scorekeeper, the court card
and the rules text read it.

## Phase 2: match quality

**4. Even teams count when choosing who plays (TC-06, TC-07).** *Organizer chose weight 8.*
`groupCost` adds `BALANCE_WEIGHT x max(0, bestSplitGap - 1)` (not while the A+C avoidance is on). Weights 2 to 16 compared; waits
and matches per night identical. 8 is the smallest that keeps the gain (11 players on 2 courts 11.7% to 9.6% uneven, 12 players
games gap 3 to 2). It costs one existing limit, moved with the organizer's OK: 15 players on 2 courts, worst wait 61 to 62 minutes
(one night in 60). The must-play rule still wins.

**5. New players keep the halving; "Confirm all" added (TC-02, TC-03, TC-08, TC-27).**
Four rules compared over a whole night (2 overrated newcomers, tier 0 to 3 steps below the listed one, confirmed after their first
match or never): halving as today 12.5% / 18.6% uneven, half-then-full 12.6% / 24.9%, one tier lower 12.7% / 19.6%, full 13.4% / 25.4%
(first matches 31 / 31 / 34 / 42%). Today's rule is best, so it stays. The cost shows when tiers are never confirmed (18.6%), so
"Confirm all" keeps the listed tier of every newcomer whose matches all came out as expected, in one tap.

**6. Waiting to mix is short (TC-38, TC-40).** *Organizer chose 10 / 10 minutes.*
A free court whose only choice is the four who just played together waits for the other court only if it is due within 10 minutes of
tonight's typical match (median time between two starts on one court, gaps under 5 or over 40 minutes left out, 15 minutes until 3
count), and the normal Start comes back after 10 minutes of waiting. 8 players on 2 courts keep about 17 different foursomes a night;
12 players on 3 courts play 24.9 matches (20.8 with unlimited waits). 5 / 5 would leave 8 players with about 11 foursomes (worst night 2),
because two courts started together finish up to 9 minutes apart.

**7. Partner requests (TC-18, TC-19, TC-20).**
A request goes ahead of the normal order, but never puts more players on a third match in a row than the best match without it
would, and never passes someone who must play (more than two due players: they go first). One that cannot be used stays on the
list and Manage says why: not here, resting, on a court, skipping, host on standby, rested players first, others due first, a
locked match goes first.

**8. Hard matches and few A/B players (TC-30).**
Manage says so beside the setting when there are fewer than four confirmed A/B players (hosts and guessed tiers do not count).
Why uneven matches rise on such nights is in `docs/qa/scorecard/finding8-few-upper-players.md`: it is the no-D relief game
(20 to 50% uneven), not the hard or lower games. No rule changed; options are listed there.

## Phase 3: reliability and polish

**9. Cancelling a match gives its partner request back (TC-17).** The requests a match uses are saved on it (`Match.requests`)
and put back once on cancel, even if the pair was added again.

**10. Leave can be undone (TC-05).** Leave remembers the place in line like Rest does (`restUndo`); rejoining before another
match starts restores it exactly, and the button reads "Undo leave" until then.

**11. Match numbers (TC-32).** Highest number plus one, not the count plus one.

**12. The tier mark is a time (TC-28).** *Overrides the 2026-12-06 tier-from-play design,* which kept `tierSince` as a count of
matches started and relied on matches only ever being added at the end; deleting or merging matches breaks that. `Player.tierSetAt`
(epoch ms) is compared with a match's start time (read from its id). Sessions saved with `tierSince` are still read by position.

**13. How each match was made (TC-34).** `Match.madeBy` is app, shuffled or edited; the Matches tab shows the umpire the share of
the app's picks that were changed.

**14. After the night (TC-31, TC-33).** An open match once the night is over reads "Not finished", not "Live"; the final rankings
do not show "Behind".

**15. Reasons are true (TC-13).** The reason on a planned match reads what has really happened (`reasonStats`), not the plan's
pretend world where earlier slots have started.

**16. Phone (TC-36, TC-37).** The queue reason wraps instead of being cut off; "Pair two players" at the top of Manage scrolls to
Partner requests (the Manage order, roster first, is unchanged).

## Known exceptions and open trade-offs

- `pickFour` rule 4 lets one player play a third match in a row, once a night, when the rested choice would replay an exact foursome
  (needed to stop 10 players on 2 courts repeating the same five matches). *Organizer: keep, report as an exception.*
- Scorecard targets not met (see the final report): under 5% uneven for 8, 10 and 11 players on 2 courts and 12 on 3 courts (structural:
  with everyone playing every round, the second court gets whoever is left); newcomers' uneven share not lower for 8, 10 and 12-on-3;
  "3 in a row only when too few rested players are free" has remaining cases with 10 players on 2 courts; 12 players on 3 courts
  play 24.9 matches in 170 minutes against a target of 31 (at 14 to 23 minutes a match, 170 minutes holds about 27 at most).
- Existing simulator checks changed with the organizer's OK: two "most in a row" limits now read the clock, not the old counter
  (10 players on 2 courts 5, 16 on 3 courts 3: the real longest runs before were 6 and 5); 15 on 2 courts worst wait 61 to 62.
