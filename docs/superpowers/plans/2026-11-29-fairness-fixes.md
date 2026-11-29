# Fairness Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Warn the host when a hand-changed match is less fair than the app's pick, let late arrivals take turns instead of catching up, halve the tier step in rankings, and stop roster order deciding true ties.

**Architecture:** All rules are pure functions in `src/lib/session.ts` (the project's existing home for matchmaking rules), unit-tested in `src/lib/session.test.ts` and checked by the whole-night simulations in `src/lib/matchmaking.sim.test.ts` / `src/lib/rankings.sim.test.ts`. `src/hooks/useSessionStore.ts` only calls them and passes their result to the edit sheet's view model.

**Tech Stack:** React 18 + TypeScript + Vite, Vitest (+ Testing Library for components), Firebase Realtime Database for sync.

**Spec:** `docs/superpowers/specs/2026-11-29-fairness-fixes-design.md`

## Global Constraints

- Firebase rejects `undefined` values: optional keys are left out, never set to `undefined`.
- Sessions saved before this change (no `creditGames`) must load and behave as 0.
- Every existing simulation assertion must still pass. Never loosen a floor or ceiling without the user's say-so.
- All user-facing strings go in `src/lib/copy.ts`.
- Node lives at `/opt/homebrew/bin`; prefix commands with `export PATH="/opt/homebrew/bin:$PATH" &&`.
- Fast unit run: `./node_modules/.bin/vitest run src/lib/session.test.ts`. The two sim files take about 3.5 minutes; run them with a 10-minute timeout.
- Work on branch `fairness-fixes` (already created; the spec is committed there).

## Review Focus

1. **The sheet opened empty** (too few players for a suggestion), so there's no app pick to compare against. Expected: warnings use absolute rules (anyone who waited longer, anyone at 3 in a row, any split worse than the best). Test: `handPickWarnings … with no baseline` (Task 1).
2. **Auto-fill or Shuffle inside the sheet.** Expected: the new pick becomes the baseline, so the app's own pick never warns. Test: `same teams as the baseline → no warnings` (Task 1), plus the browser check in Task 5.
3. **Editing a planned match that includes someone on court now.** Expected: that player isn't counted as "waiting", and is warned about only if they'd hit 3 in a row. Test: `on-court players are not waiting` (Task 1).
4. **Check In All partway through the night for several people at once.** Expected: each newcomer is credited against the people already in the rotation, not against each other. Test: `joinRotation … batch` (Task 2).
5. **A player who rested one match and comes back** while already at or above the fewest. Expected: no credit. Test: `joinRotation … no credit when not behind` (Task 2).

---

### Task 1: Hand-change warnings (rules)

**Files:**
- Modify: `src/types.ts` (add `HandPick`, `HandPickWarning`)
- Modify: `src/lib/session.ts` (add `handPickWarnings` near `bestSplitGap`)
- Modify: `src/lib/copy.ts` (`editMatch` block: `warnTitle`, `warnWaited`, `warnInARow`, `warnUneven`)
- Test: `src/lib/session.test.ts`, `src/lib/copy.test.ts`

**Interfaces:**
- Produces:
  - `type HandPick = { t1: [string, string]; t2: [string, string] }`
  - `type HandPickWarning = { kind: "waited"; people: { name: string; waited: number }[]; more: number } | { kind: "inARow"; names: string[] } | { kind: "uneven"; chosen: [number, number]; even: [number, number] }`
  - `handPickWarnings(players: Player[], matches: Match[], chosen: HandPick, baseline: HandPick | null): HandPickWarning[]`, where `players` are live (games recomputed). Results come in the order waited, inARow, uneven, each at most once.
  - `copy.editMatch.warnTitle: string`, `warnWaited(people, more): string`, `warnInARow(names): string`, `warnUneven(chosen, even): string`

Rules (`four` = the chosen ids, `base4` = the baseline ids):
- Fewer than 4 distinct ids, or chosen equals baseline as a matchup (either team order, either player order): `[]`.
- **waited**: candidates are players with `status === "ready"`, `!isHost`, `!skipNextRound`, `!isPlaying(id, matches)`, not in `four`, and with `skipped` greater than the lowest `skipped` in `four`. With a baseline, only candidates in `base4` count. Sort by `skipped` descending, then name. `people` = the first 2, `more` = the count of the rest.
- **inARow**: players in `four` with `consecutiveGames >= MAX_CONSECUTIVE` and not in `base4`, in team order.
- **uneven**: `gap` = |tier points t1 − t2| (use `tierPointsOf`). The threshold is the baseline's gap when the baseline has the same four (as a set), otherwise `bestSplitGap(four)`. Warn when `gap > threshold`. `chosen` = the two team totals, higher first. `even` = the baseline's team totals when it has the same four, otherwise those of `pickBalancedFoursome(four)` (no maps), higher first.

- [ ] **Step 1: Write the failing tests** in `session.test.ts`, `describe("handPickWarnings")`, using `makeBlankPlayer` with explicit levels and `skipped` / `consecutiveGames` overrides:
  - `same teams as the baseline → no warnings`: chosen `{t1:[b,a], t2:[d,c]}` vs baseline `{t1:[c,d], t2:[a,b]}` → `[]`.
  - `names a longer waiter the app had picked`: baseline four includes `w` (skipped 2); chosen swaps `w` for `x` (skipped 0) → `[{kind:"waited", people:[{name:"W", waited:2}], more:0}]`.
  - `a waiter the app also left out is not named`: `z` (skipped 3) is in neither four → no `waited` warning.
  - `with no baseline, names the two longest waiters and counts the rest`: four waiters with skipped 3, 2, 2, 1, the chosen four all at 0 → people `[{3},{2 (alphabetically first)}]`, `more: 2`.
  - `on-court players are not waiting`: a player in an in-progress match with skipped 5, not chosen → not named.
  - `3 in a row only for players the app didn't pick`: a chosen player with `consecutiveGames: 2` not in the baseline → `{kind:"inARow", names:["R"]}`; the same player in the baseline → none.
  - `uneven split of the same four`: levels A, B, B, C; baseline A+C v B+B (4 v 4); chosen A+B v B+C → `{kind:"uneven", chosen:[5,3], even:[4,4]}`.
  - `different four: compared with its own best split`: no baseline, A+A v C+C → `{kind:"uneven", chosen:[6,2], even:[4,4]}`; A+C v A+C → none.
- [ ] **Step 2: Run them to see them fail.** Run: `./node_modules/.bin/vitest run src/lib/session.test.ts -t handPickWarnings`. Expected: FAIL, `handPickWarnings` is not exported.
- [ ] **Step 3: Add the types to `src/types.ts` and implement `handPickWarnings` in `src/lib/session.ts`**, following the rules above.
- [ ] **Step 4: Write the failing copy tests** in `copy.test.ts`, exact strings:
  - `warnWaited([{name:"Arief",waited:1}],0)` → `"Arief has waited 1 match"`; `waited:2` → `"Arief has waited 2 matches"`
  - `warnWaited([{name:"Arief",waited:2},{name:"Dadang",waited:1}],0)` → `"Arief (2) and Dadang (1) have waited longer"`
  - `warnWaited([{name:"Arief",waited:2},{name:"Dadang",waited:1}],3)` → `"Arief (2), Dadang (1) and 3 more have waited longer"`
  - `warnInARow(["Rifaldi"])` → `"Rifaldi would play 3 in a row"`; `["A","B"]` → `"A & B would play 3 in a row"`
  - `warnUneven([5,3],[4,4])` → `"Teams 5 v 3 on tiers (even split: 4 v 4)"`
  - `warnTitle` → `"Less fair than the app's pick"`
- [ ] **Step 5: Implement the copy functions, then run** `./node_modules/.bin/vitest run src/lib/session.test.ts src/lib/copy.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit** with message `feat: hand-change warnings — who it skips, 3 in a row, uneven split`.

### Task 2: Late arrivals take turns (rules)

**Files:**
- Modify: `src/types.ts` (`Player.creditGames?: number`, with a doc comment: rotation only, never shown, left out when 0)
- Modify: `src/lib/session.ts`: add `rotationGames` and `joinRotation`. Use `rotationGames` in `priorityScore`, `groupCost` (spread), `pickFour` (`minGames`) and `isBehind`. Delete `creditGames` in `resetPlayersForNewSession`.
- Modify: `src/lib/queueReasons.ts:59` (`minGames` via `rotationGames`, so the reasons match the picker)
- Modify: `src/lib/matchmaking.sim.test.ts`: late arrivals and hosts checked in by hand join through `joinRotation`, plus a new `lateExtra` metric
- Test: `src/lib/session.test.ts`, `src/lib/rankingSort.test.ts` (isBehind)

**Interfaces:**
- Produces:
  - `rotationGames(p: Pick<Player, "games" | "creditGames">): number`, which returns `games + (creditGames ?? 0)`
  - `joinRotation(players: Player[], matches: Match[], ids: readonly string[], now: number): Player[]`, which applies `markReady(p, now)` to every player in `ids` and sets the credit. Every other player is returned unchanged.
  - `isBehind(p: Pick<Player, "status" | "games" | "isHost" | "creditGames">, most: number)` compares `most - rotationGames(p)`. `mostMatchesPlayed` is unchanged (real games).

Credit rule in `joinRotation`:
- Real games for every player = the number of completed matches listing them (counted or not, as `recomputePlayerStats` counts `games`).
- Reference = players with `status === "ready"`, `!isHost`, and not in `ids`.
- If the reference is empty, or the joining player is a host, there is no credit change.
- Otherwise `target = min(real games + creditGames)` over the reference. For a joining player with `own = real games + (creditGames ?? 0) < target`, set `creditGames = (creditGames ?? 0) + target − own`. Credit is never lowered, and the key is never written when the credit stays 0.

- [ ] **Step 1: Write the failing tests** in `session.test.ts`, `describe("joinRotation")`. Build the matches with completed `Match` objects so real games come from them, not from `games`:
  - `a late arrival joins level with the fewest-games player`: others have 3, 4 and 4 games; the newcomer has 0 → `creditGames: 3`, `status: "ready"`, `idleSince: now`, `skipped: 0`.
  - `no credit at the start of the night`: nobody has played → no `creditGames` key (`"creditGames" in p === false`).
  - `no credit when not behind`: someone who rested has 4 while the fewest is 3 → no key.
  - `credit is never lowered`: existing `creditGames: 2`, own total 5, target 3 → still 2.
  - `batch: newcomers are credited against the people already here, not each other`: two newcomers at 0 joining together, the rotation's fewest is 2 → both credited 2.
  - `hosts are left out`: a host in the rotation with 0 games doesn't lower the target, and a joining host gets no credit.
  - `priorityScore and the picker read credited games`: a credited newcomer (0 games, credit 3) versus a regular with 3 games and an equal wait → equal `priorityScore`.
  - `resetPlayersForNewSession clears the credit` → no `creditGames` key.
- [ ] **Step 2: Add to `rankingSort.test.ts`**: `isBehind counts credited games`: games 1 + credit 3, most 5 → false; games 1, no credit, most 5 → true.
- [ ] **Step 3: Run them to see them fail.** Run: `./node_modules/.bin/vitest run src/lib/session.test.ts src/lib/rankingSort.test.ts -t "joinRotation|credited"`. Expected: FAIL.
- [ ] **Step 4: Implement** `rotationGames` and `joinRotation`, and switch the call sites listed under Files. `recomputePlayerStats` already keeps unknown fields through `...p`; check that `creditGames` survives it.
- [ ] **Step 5: Run** `./node_modules/.bin/vitest run src/lib/session.test.ts src/lib/rankingSort.test.ts src/lib/queueReasons.test.ts`. Expected: PASS.
- [ ] **Step 6: Add a sim metric and assertion first, and check it fails.** In `matchmaking.sim.test.ts`, use `joinRotation` for the late check-in at line ~170 and the hosts' hand check-in at line ~173 (as the store will). Add the night metric `lateExtra`: over matches started at or after `arriveAt`, the most any late player played minus the fewest any regular in the rotation played. Then:
  - in `describe("whole evenings, 2 courts …")` → `it("16 players with 4 arriving at 20:00")`, add `expect(r.lateExtra).toBeLessThanOrEqual(1)`;
  - first, run it with `joinRotation` replaced by plain `markReady` to confirm it fails today, then restore `joinRotation`. Report both numbers in the commit message.
- [ ] **Step 7: Run both sims** (10-minute timeout): `./node_modules/.bin/vitest run src/lib/matchmaking.sim.test.ts src/lib/rankings.sim.test.ts`. Expected: all PASS. If an existing assertion fails, stop and report the numbers; don't loosen it.
- [ ] **Step 8: Commit** with message `feat: late arrivals join level with the fewest-games player and take turns`.

### Task 3: Store wiring for warnings and joining

**Files:**
- Modify: `src/hooks/useSessionStore.ts`:
  - state gets `editBaseline: HandPick | null` (default `null`; local UI state, not synced)
  - `openEdit` / `openEditQueue` set the baseline to the prefilled teams (`null` when the sheet opens empty)
  - every successful `autoFillEdit` fill sets the baseline to the filled teams
  - `closeEdit` and the start/save paths clear it
  - `editMatch` view model gets `warnings: string[]`, a `useMemo` over `handPickWarnings(livePlayers, state.matches, chosen, state.editBaseline)` mapped through the copy functions (empty unless all 4 pickers hold distinct ids)
  - `checkIn`, `checkInAll` (ids = every `expected` player), `resumePlayer` (then `pauseReason: null, consecutiveGames: 0` as now), `rejoinPlayer`, `addPlayer` (ready) and `addPlayers` (ready) go through `joinRotation(players, s.matches, ids, now)` instead of `markReady`; drop the `markReady` import if it becomes unused
- Modify: `src/types.viewmodel.ts` (if the `editMatch` type lives there, add `warnings: string[]`)
- Modify: `src/components/modals/EditMatchModal.tsx` + `EditMatchModal.module.css`: when `warnings.length > 0`, render `<div role="status">` between the grid and the footer, holding `copy.editMatch.warnTitle` and a `<ul>` with one `<li>` per warning. Use the existing warning colour tokens from `src/styles/theme.css` (the same ones the "behind" warning uses). Start stays enabled.
- Test: create `src/components/modals/EditMatchModal.test.tsx` (follow `CourtCard.test.tsx` / `src/test/renderText.ts`)

**Interfaces:**
- Consumes: `handPickWarnings` and the `copy.editMatch.warn*` functions (Task 1), `joinRotation` (Task 2), and the `HandPick` type
- Produces: `editMatch.warnings: string[]`

- [ ] **Step 1: Write the failing component tests:** `shows each warning under the title` (two warnings → the title text, both strings, and `role="status"` present); `shows nothing when there are no warnings` (no `role="status"`).
- [ ] **Step 2: Run them to see them fail.** Run: `./node_modules/.bin/vitest run src/components/modals/EditMatchModal.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement the modal rendering and the store wiring** described under Files.
- [ ] **Step 4: Run** `./node_modules/.bin/vitest run` (the whole suite, 10-minute timeout), then `npm run lint` and `npm run build`. Expected: all pass with no type errors.
- [ ] **Step 5: Commit** with message `feat: edit sheet warns before a less fair match; check-ins credit late arrivals`.

### Task 4: Gentler tier step and the roster-order tie-break

**Files:**
- Modify: `src/lib/session.ts`: `TIER_STEP` from `0.1` to `0.05`, and the `playerPriority` final tie-break
- Modify: `src/lib/copy.ts:279` (`expectedUmpire`: "adds 0.1" / "takes 0.1 off" → 0.05)
- Modify: `src/lib/session.test.ts:273-278` (`expectedValue` test) and the Check In All tie-break test at ~`1110`
- Modify: `src/lib/rankings.sim.test.ts` header comment (record the new measured numbers)

**Interfaces:**
- Produces: `playerPriority(pool)`. The order is unchanged except for full ties after `idleSince`, which are now ordered by `tieHash(p.id + ":" + (p.idleSince ?? ""))` ascending. `tieHash(s: string): number` is a private 32-bit FNV-1a. Salting with `idleSince` means the same person doesn't win ties every week (ids carry over between sessions), while staying deterministic.

- [ ] **Step 1: Measure before changing anything.** Run `./node_modules/.bin/vitest run src/lib/rankings.sim.test.ts` and write down each scenario's within-tier and draw-luck numbers (temporarily `console.log` `res` in the test, and remove it afterwards). Then set `TIER_STEP = 0.05` and run again. If any floor or ceiling fails, **stop and report both sets of numbers to the user**: halving the step trades less sensitivity to a wrong label for more reward for easy draws, and that call is theirs.
- [ ] **Step 2: Update the `expectedValue` test** to `expectedValue(5,4) ≈ 0.55`, `(3,4) ≈ 0.45`, `(6,2) ≈ 0.7`, `(2,6) ≈ 0.3`, `(4,4) = 0.5`, `(6,0) = 0.8` (the bounds still hold), and rename it `"… 0.05 more per tier point …"`. Run it and see it pass with the new step.
- [ ] **Step 3: Update the copy and the sim header comment** with the measured numbers.
- [ ] **Step 4: Write the failing tie-break tests:** `full ties don't follow roster order`. Two players with equal score and equal `idleSince` give the same order whichever way the input lists them. The Check In All test at ~1110 changes to assert that the order is the same for both input orders (instead of roster order), and that equal `idleSince` values with different salts can order differently (pick ids where they do).
- [ ] **Step 5: Implement the tie-break, then run** `./node_modules/.bin/vitest run src/lib/session.test.ts`. Expected: PASS.
- [ ] **Step 6: Run both sims** (10-minute timeout). Expected: PASS. If one fails (round-1 picks no longer follow roster order), stop and report the failing assertion and numbers.
- [ ] **Step 7: Commit** with message `feat: tier step 0.05 in rankings; true ties no longer go by roster order`.

### Task 5: Verify on the real night and in the browser

**Files:**
- Read only: the replay script used in review, `/private/tmp/claude-501/-Users-nilammusdalifa-Projects-badminton-matchmaking/d34019c5-19aa-4532-8571-c8c25878186e/scratchpad/replay2.ts`, and the session data `…/scratchpad/session.json` (re-download from the public `sessions/s1790691035421/data.json` if it's gone)

- [ ] **Step 1: Replay `s1790691035421`, picking the app's choice at every match** (feed each pick forward instead of the real match), and report final games per player. Expected: the most and fewest games among players in the rotation all night differ by at most 1 (Nilam rested and Arria arrived late, so report them separately).
- [ ] **Step 2: Report rankings for the real matches with `TIER_STEP` 0.05**: the order, and each player's score with their tier one step up and down. Expected: one step moves a score about 3–4 points (it was 6–8).
- [ ] **Step 3: Browser check** with `preview_start {name: "dev"}`, in a local session. Add 10 players, start a match, open the edit sheet on the free court, swap in someone who just played twice in a row, and confirm the warning lists appear. Press Auto-fill and confirm they disappear. Check in a new player after 3 matches and confirm they aren't picked for the next two matches in a row. Take a screenshot of the warning.
- [ ] **Step 4: Run** `./node_modules/.bin/vitest run`, `npm run lint` and `npm run build` one last time. Expected: all pass.
