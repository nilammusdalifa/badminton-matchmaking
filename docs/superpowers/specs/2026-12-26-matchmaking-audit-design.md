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
    at most (22 before), but the three fours are picked one court at a time. Picking all free courts' fours together was done afterwards,
    see "Follow-up: free courts share one partition" below.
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

## Follow-up: free courts share one partition (2026-12-26)

`courtSuggestions` and `planQueue` used to pick Court 1's four first and give Court 2 whoever was left. Now the fours of courts that
start at the same moment are split again as one partition (`regroupFours` in `session.ts`). Scorecard: `docs/qa/scorecard/joint-courts.md`.

- **What it does.** The picks are made as before, one court after another, so who plays (longest waiters, must-play, nobody a third in a row,
  hard / lower / D-free games, partner requests, a Shuffle's pick) is decided exactly as before. Only the ordinary matches of one
  same-moment run are then re-split among the same players (up to 12 players tried in full, 5,775 ways; more by swapping). A partition costs the
  sum of `groupCost` of its fours (how often pairs have met, `BALANCE_WEIGHT` or the A-with-C cost) plus `REGROUP_GAP_WEIGHT` (100) per tier point
  the teams `pickBalancedFoursome` would make are apart beyond 1. The weight sweep (0, 8, 24, 48, 100, 300) is in the constant's comment: gains stop at 100.
  Court 2's offer still doesn't change when Court 1 starts (`held`, `startsAtSameMoment`: 0 changes in every case).
- **Only when it helps.** The new partition is used only if it takes at least half a tier point out of the teams' gaps. Without this every opening round
  came out different, and the rare nights the rotation rules leave to chance (a wait of 4 matches with 15 players, a 22-minute wait) moved around:
  one simulator check, `fourth tier (D) > 15 players, 2 courts`, then failed on one night of 60 (limit not changed). With it every worst-of-100 column equals `final2.md`
  except two single numbers (below).
- **A run is the courts that start together.** A run of plan slots ends where a court finishes (a wait to mix inside the plan, or the next court freeing up): later
  slots start after that finish and were not free when the run began. A first version carried a run across such a wait and put the same player in one four twice
  (found as 3 nights in 1500 with a wait of 15 to 22 minutes with 12 players on 3 courts). Test: "a run of plan slots is only the courts that start together".
- **Why a second weight.** The split inside a four can be uneven even when the four has an even split: a partnership or matchup not yet played within
  a point of the best, and form moving a player half a tier (`AB v BC` from A, B, B, C). The one-court-at-a-time picks never see this; the
  partition does.
- **Results (100 nights, before to after).** Under 5% uneven: 8 on 2 courts 9.6% to **4.8% (met)**; 12 on 3 courts 9.5% to 6.3%; 11 on 2 courts 9.6% to 9.5%;
  10 on 2 courts 10.5% to 10.4%; 12 on 2 courts 4.4% to 4.3%. 500 nights: 9.9% to 5.1%, 9.7% to 6.7%, 9.6% to 9.3%, 10.4% to 10.3%. Two newcomers (confirmed after one match):
  8 on 2 courts 20.5% to 14.6%, 12 on 3 courts 16.2% to 14.6%, others within 0.2 points. A newcomer's own first match is not less uneven (32.0% and 37.5%, unchanged): two ways
  to keep newcomers apart (at most one per four, on opposite teams) were tried and made it no better. Games gap, longest wait in minutes and in matches: the same
  except 12 on 2 courts p90 24 to 25 minutes and 10 on 2 courts avoidable third in a row 453 to 454 (the known exception); over 500 nights 10 on 2 courts longest wait 2 to 3 matches and 11 on 2 courts
  worst single night 30 to 35 minutes.
- **Why 10 and 11 players stay near 10%.** Two courts are almost never free at the same moment there (a court frees, picks 4 from the 6 or 7 free, then the
  other court does the same), so there is no joint choice to make. About 70% of their uneven matches are fours no split can even out (A+A+A+C style), which
  the one-court pick accepts because who waited longest counts more than balance (`BALANCE_WEIGHT` 8 against 10 per match waited). Reaching 5% there needs
  the pick for the court that frees now to look at the court that frees next (and the plan to be locked so the second pick is kept), or a heavier `BALANCE_WEIGHT`
  (earlier sweep: from 4 on, 15 on 2 courts waits a minute longer on one night in 60, and a limit moves). Not done; the organizer decides.
- **Letting an equally due sitting-out player take a place** (so the eight who play could change too) was built and measured: 10 on 2 courts 10.3% to 10.0%, nothing found
  by a search of 400 mid-night states; dropped.
- **Observed, not changed.** The plan's item for the third free court can repeat players of the first (`planQueue` waits to mix with a planned match), as it did before;
  `courtSuggestions` skips such an item and picks fresh for that court.

## Follow-up: hosts as fillers (2026-12-26)

A real night (Go Badmin, 2026-12-23: 11 players, two hosts, Court 2 open only from 21:00, one player gone at 21:00) showed what standby does with
exactly 8 others for 2 courts: those 8 play every match, up to 17 in a row over three hours, and the two hosts sit out. A host's job is to fill
a short court and to keep the rotation good, and they play to whoever they are with and against, so:

- **A host adapts in a match.** `teamGap` counts each team's tier points as a range: a host from playing as a D up to their own level. The gap is the distance between the
  ranges (0 when they overlap); with no host it is the plain difference, so nothing changes for anyone else (the scorecard is unchanged to the digit).
  `bestSplitGap`, `pickBalancedFoursome`, `freshSplits`, the pick's tie-breaks, the partition cost, `unevenPlayers` and the hand-pick "uneven" warning all use it.
  A host never plays *above* their own level, so a C host doesn't even out A+A against C+C.
- **A host steps in so the others rest.** When fewer than four of the others are rested (`consecutiveGames` under `MAX_CONSECUTIVE`), the places those four can't
  fill go to rested hosts, one each, the longest waiting first (`hostRelief`); `pickFour` then plays every rested player. With four rested others it is nobody
  (standby as before), and a host on two in a row doesn't step in. The setup text and the waiting-list reason say so.
- **Measured** (200 nights of 3 hours, 2 courts, hosts flagged, tier-following results; hosts counted as adapting, hosts' games and most matches in a row):

  | Others | Host games | Most in a row | Foursome variety (worst night) | Uneven |
  |---|---|---|---|---|
  | 7 | 12.3 to 12.5 | 14 to 13 | 0.69 to 0.84 | 9.0% to 12.2% |
  | 8 | 0 to 10.5 | 17 to 5 | 0.06 to 0.29 | 0.0% to 6.0% |
  | 9 | 0 to 6.2 | 13 to 4 | 0.92 to 0.39 | 2.3% to 10.4% |
  | 10 | 0 to 1.3 | 5 to 3 | 0.64 to 0.75 | 4.9% to 5.7% |
  | 14 | 0 | 2 | 1.00 | unchanged |

  Uneven here is judged with a host at the average level of the other three, stricter than the ranges the pick uses, so it is where hosts cost something: the others get
  1 to 3 fewer games, and with 9 others the worst night has less variety. The real roster (hosts on, Mario leaving at 21:00, 500 nights): most in a row 6 to 5, hosts 2.4 games each, uneven 2.6% to 3.8%.
- **Known exception, more visible.** The "avoidable third in a row" counter rises where hosts now step in (rule 4 of `pickFour`, no exact repeats, takes a third in a row for variety, and the
  pool a host joins is within its 6-player limit). Not changed.
- **Not done.** A host is not rotated in when four or more others are rested (they stay on standby, as the setup text and the tests always said).

## Follow-up: small fixes (2026-12-26)

Branch `claude/matchmaking-small-fixes`, from main at `dd8b24a`. Numbers: `docs/qa/scorecard/small-fixes.md` (decisions already made were not reopened: about 10% uneven stays for 10 and 11 players, `BALANCE_WEIGHT` unchanged,
Hard matches and Pair by form on by default, halving for a few new players, the 10-minute wait to mix, the third-in-a-row rule).

- **TC-41, TC-08: a mostly new group counts listed tiers.** `splitPoints` halved a guessed tier all night, so with most of the group new every gap halved too and a 2-point mismatch read as 1.
  `mostlyNew(players)` (half or more of the checked-in non-host players are new) is worked out once in `recomputePlayerStats` and stored on every player as the derived `splitFull`
  (never saved, like `form`); `splitPoints` reads it, so the pick, the split, `regroupFours`, the plan and the warnings all see one answer. Below half nothing changes. `matchLevel` is untouched: a guessed tier is still neither upper nor lower, so
  hard matches still need confirmed tiers. Never confirmed, listed tiers right: 8, 11, 12 and 16 players on 2 courts and 12 on 3 courts at 50% and 100% new went from 7% to 23% uneven to 2% to 9% (all under 10%).
  The "2 newcomers" results and every confirmed column are unchanged. The simulator has an `unconfirmed` scenario (share of the group, confirmed never or after the first match) and the scorecard a table for it.
- **TC-42: the note says uneven when it is.** `suggestionFor` compares the two teams by the tiers on the card (listed, not halved, form left out; a host adapts, see `teamGap`): 2 or more points apart reads
  "Teams are uneven (B+D vs B+B)", otherwise "Teams balanced by tier (...)" as before. A hard, lower or no-D label and the form notes stay as they were. Planned matches, a court's own offer and held offers all come from `suggestionFor`,
  so they say the same. (A plan saved before this keeps the text it was saved with.)
- **TC-43: a finished night shows no behind count.** `buildGamesPlayed(players, playing, nightOver)` returns 0 behind and no warning marks once `nightOver` (ended, or the schedule passed); the average and the list stay.
- **TC-45: a no-D match is made only from a four that splits evenly.** After `pickFour` picks the four for a no-D game, a four with `bestSplitGap` 2 or more, or whose listed tiers cannot be split within one point, is replaced by the best other four that holds the due C (and everyone forced),
  or the game is skipped and the pick is an ordinary match. The listed-tier check matters: form moves a C half a tier, which hid A+C+C+C (16% and 31% still uneven in two rosters without it). No-D matches uneven: 23% to 3%, 19% to 1%, 45% to 0%, 52% to 0% (rosters with 2 to 5 A/B).
- **TC-44: hard matches come every 3rd round for 8 or fewer players with exactly four A/B.** `hardRepeatsSameFour` (hosts left out, confirmed A/B only, here = ready or resting) makes `effectiveHardEvery` 3 whatever the setting says, so the four meet the others
  between hard matches (the first one still comes at the start). Manage says so beside the setting, only while it is on and not already every 3rd round. 8 players, 2 of each tier (scorecard defaults): 10 different groups in 17 matches to 13.1 (target about 16: not met; hard off 16.6),
  A/B players still get 3.0 hard games and carry a C/D at most twice. The organizer chose this over planning none (14 groups, but A/B players carried a C/D up to 7 times and got 1.6 hard games, which broke the existing check "upper players don't keep carrying").
  With 9 to 12 players and four A/B the same four repeat 0.1 to 0.9 times a night; the rule does not apply there.

## Follow-up: Pair by form removed (2026-12-26)

The Manage setting "Pair by form" is gone, and with it the feature: no balance nudge (`FORM_NUDGE`, `formOf`, `withoutForm`, `Player.form`), no "on a streak" note under a match (`copy.reason.form`), no queue tag (`copy.session.formTag`),
no simulator option. Teams are balanced by tier alone (a guessed tier counts as before). Sessions saved with `pairByForm` still open; the value is ignored. Numbers: `docs/qa/scorecard/no-pair-by-form.md`.
Why: the same nights with form off had fewer uneven matches in every case (8 players 4.9% to 0.0%, 12 on 3 courts 6.5% to 0.5%, 10 players 10.3% to 6.1%, 11 players 9.1% to 5.7%) with the same waits and rotation, and form never made matches
less lopsided by more than 0.8 points even when tiers were misjudged. Cost: A with C partnerships up to 3 points more common. The Rankings tab's win/loss dots (`recentForm`) are a different thing and stay.
The three recorded nights in `jointCourts.test.ts` were found with streaks moving points, and no longer showed the problem the shared partition fixes: new nights were searched for (the same four-round 8-player shape) and the tests pass on them and fail with the partition off (10 of 17).

## Follow-up: the same four does not come back (2026-12-26)

After a night on the real Go Badmin roster the organizer pointed out that Wiznu, Mario, Jody and Anrisal played the same four twice with one match between. What is wanted: a/b/c/d, then e/f/g/h, then a mix of both
(a/d against b/f), even if someone plays twice in a row to do it. The pick already counted how often pairs had met (8 per meeting), but a group that had waited longest beat that, and the hard-game pick did not see played fours at all.
`pickFour` now adds `REPEAT_FOUR_COST` (24) to the cost of a four that has already played (the `played` set, also passed to the hard/lower pick). Swept at 0, 10, 16, 24, 48, 96: identical from 10 up. 8 players on one court: 2 repeated fours a night to 0;
the real roster 3.0 to 1.5 (2.3 to 0.9 within the next three matches). The hard rules are untouched, so nobody plays a third in a row while rested players are free. Cost: 0.3 to 1.3 points more uneven matches where the fresh four is a little less even (all
standard cases stay under 5%, except 10 and 11 players as before); waits, games gap and matches per night the same. Not fixed: a court that frees while the others are busy (only its own four are free), and hard matches with only four upper players. Numbers: `docs/qa/scorecard/mix-groups.md`.

