# Matchmaking audit: what changed and why (2026-12-26)

Branch `claude/matchmaking-audit-fixes`, from `36bcc0d`. 16 findings from the QA tracker (TC-02 to TC-40), fixed in three phases.
Numbers are from the scorecard (`src/lib/scorecard.sim.test.ts`, 100 seeded nights per case, default settings, results that follow
true tier); before/after tables are in `docs/qa/scorecard/` (`baseline-36bcc0d.md`, `final.md`). Decisions made with the organizer are marked.

## Phase 1: umpire trust

**1. Court 2's four never change when Court 1 starts (TC-39).**
The plan kept everyone's games in a row when two courts start together; a real start kept it only for some, so the recomputed pick
for Court 2 changed (6 of 10 rounds; 41 to 45 times per 100 nights with 10 to 12 players). Now one rule everywhere (the store, the plan
and the simulator): when another free court starts at the same moment, nobody free has sat a match out in time, so their games in a row
carry on (`applyMatchStart`'s `keep`, `startsAtSameMoment`). The plan also looks one match further ahead and finishes courts before
counting sit-outs. Measured with no hold at all: 1 to 3 changes per 100 nights (keeping only the four Court 2 offers left it at 42 to 43,
no better than before). For those last few, each device also holds what a free court was offering when another court started
(`holdOthers`): that hold is kept on the umpire's device only (not saved or shared, dropped on any change or reload), so a second umpire
device or a viewer can still see the rare change. The scorecard's "0" includes the hold.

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

Latest scorecard: `docs/qa/scorecard/final2.md` (baseline `baseline-36bcc0d.md`). Finding 1's "0" includes the device-local hold (see above).

- `pickFour` rule 4 lets a player on two in a row play a third, once per player per night, when the rested choice would replay an exact
  foursome (needed to stop 10 players on 2 courts repeating the same five matches). *Organizer: keep, report as an exception.* On the
  scorecard 10 players on 2 courts still have 453 third-in-a-row starts per 100 nights with a rested player free (baseline 461), 20 players
  on 3 courts 2 (baseline 1); 11 players 0, 12 on 3 courts 0 (baseline 128).
- Scorecard targets not met:
  - Under 5% uneven (all tiers confirmed): 8 on 2 courts 9.6% (9.7%), 10 on 2 courts 10.5% (11.5%), 11 on 2 courts 9.6% (11.7%) and
    **12 on 3 courts 9.5% (7.9%, worse)**. Structural: when everyone plays every round, the second court gets whoever is left.
  - Newcomers (2 overrated, confirmed after one match) lower than before in every case: not for 8 on 2 courts 20.5% (20.2%), 10 on
    2 courts 16.7% (16.6%) and **12 on 3 courts 16.2% (13.6%, worse)**; their first match in 12 on 3 courts is uneven 37.5% of the
    time (27.5%).
  - 12 players on 3 courts play 24.9 matches in 170 minutes against a target of 31 (20.8 before). At 14 to 23 minutes a match,
    170 minutes holds about 27 at most.
  - The 12-on-3 worsening is the price of the shorter wait rule (10 / 10): it plays 4 more matches a night and waits 10 minutes
    at most (22 before), but the three fours are picked one court at a time. Picking all free courts' fours together would help here and
    for 8, 10 and 11 players; not done.
- Existing simulator checks changed with the organizer's OK: two "most in a row" limits now read the clock, not the old counter
  (10 players on 2 courts 5, 16 on 3 courts 3: the real longest runs before were 6 and 5, measured with the same clock rule on the old
  code); 15 on 2 courts worst wait 61 to 62.
- One test assertion was weakened and is listed here for honesty: `useSessionStore.upnext.test.tsx` no longer says the queue's "Then"
  match has none of Court 2's four (only that it is not labelled "Up next"). With 8 players, waiting to mix plans the second match after
  the first has finished, so "Then" can repeat players who are in "Up next"; their tag still reads "In next match".
- Reviewer's findings fixed after the independent review: queue reasons were mislabelled "mix" or "fair" when only the new balance cost
  differed; Skip next with one skipper and a full first court made Court 2's offer change; "Confirm all" toast singular; Undo leave after
  a Rest could bring someone back resting; a held four read the wrong plan item for its "made by" label; a court's Shuffle counted as
  "shuffled" on every later pick; the Hard matches note counted checked-out players and said "so no hard matches yet" with the switch off.
- Finding 8: the no-D relief game is 20 to 50% uneven with 2 to 5 A/B players, but 9% (3 A/B of 16), 8.8% (6 A/B of 12) and 0% (0 A/B of 12)
  in other rosters; see `finding8-few-upper-players.md`.
