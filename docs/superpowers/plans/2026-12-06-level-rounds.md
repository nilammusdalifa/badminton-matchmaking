# Level Rounds Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every N-th round the plan is a hard game for four free upper players plus a lower game for four lower players, with the fairest pairs in each; the organizer sees which is which, can fill the Next match sheet from a planned match, and can change N.

**Architecture:** The rhythm and the game kinds live in `src/lib/hardGames.ts` as small pure functions (`hardDue`, `lowerSinceHard`, a reworked `hardGamePick`); `buildSuggestion`, `planQueue` and `courtSuggestions` in `src/lib/session.ts` call them. The old trigger (an A or B who carried a C or D twice) is replaced; the "no-D" relief stays. The rhythm is worked out from the matches, so nothing new is stored except `lower?: true` on planned items and `hardEvery` on the session. Tags reuse the existing balance-note prefix ("Hard match · …").

**Tech Stack:** React 18 + TypeScript + Vite, Vitest + Testing Library, Firebase Realtime Database.

**Spec:** `docs/superpowers/specs/2026-12-06-level-rounds-design.md`

## Global Constraints

- All strings in `src/lib/copy.ts`; works at phone width (375 px); the repo's style tests in `src/styles.test.ts` apply to new CSS.
- Firebase rejects `undefined`: `lower` is only `true` or absent; `hardEvery` is only 1, 2 or 3, and missing (older sessions) means 2.
- Rhythm thresholds, matches started since the last hard game (companion lower game included): N = 1: 0, 1, 2; N = 2: 1, 3, 5; N = 3: 2, 5, 8, for 1, 2 and 3 open courts, i.e. `N × courts − 1`. Due also when no hard game has started.
- Upper is A or B, lower is C or D (confirmed tiers only; `matchLevel` makes a guessed tier neither). "Free" means ready, not on court, not skipping, not a host on standby; a player on one game in a row is free, on two is not.
- **Hard checkpoint:** after Task 2, run every simulation. If any existing assertion fails, STOP and report the numbers to the organizer; do not rewrite an assertion. Unit tests that encode only the old carry trigger may be rewritten, each named in the commit message.
- Stop and report if on the roster run the games gap exceeds 2, anyone plays three in a row, or the longest wait grows by more than one match.
- Node: `export PATH="/opt/homebrew/bin:$PATH" &&` before commands. Unit run: `./node_modules/.bin/vitest run --exclude "**/*.sim.test.ts"`; full run (about 4 minutes, 10-minute timeout): `./node_modules/.bin/vitest run`.
- Never enter the umpire PIN anywhere. Branch `level-rounds` (created; spec committed). Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Staggered courts:** the hard game is still playing when the other court frees. Expected: that court gets the lower game; if it frees after the hard game ended, a mixed match. Test: `the lower game goes to the court that frees while the hard game is playing` (Task 2).
2. **An all-upper match picked by hand.** Expected: it counts as the last hard game and the next pick is the lower game. Test: Task 2.
3. **Only three upper players waiting, one more just off court.** Expected: the one just off court (one game in a row) completes the four; a player on two in a row does not. Test: Task 2.
4. **A must-play player whose tier is a guess.** Expected: holds the hard game back until they play, never forever. Test: Task 2.
5. **A session saved before this change, or the setting changed mid-night.** Expected: missing `hardEvery` reads as 2; the plan follows a change at once. Tests: `hardEveryOf` (Task 1); the setting (Task 3) and the browser run (Task 6).

---

### Task 1: The rhythm, as pure rules

**Files:**
- Modify: `src/lib/hardGames.ts`
- Test: `src/lib/hardGames.test.ts`

**Interfaces:**
- Produces (all exported from `hardGames.ts`; `levelOf` is `(id: string) => SkillLevel | undefined`, built with `matchLevel` as the callers already do):
  - `type HardEvery = 1 | 2 | 3`
  - `hardEveryOf(value: number | undefined): HardEvery`: 1 or 3 only when exactly those, otherwise 2.
  - `isLowerMatch(m: Pick<Match, "t1" | "t2">, levelOf): boolean`: all four known and `isLower`.
  - `matchesSinceHard(matches: Match[], levelOf): number | null`: how many matches come after the last `isHardMatch` match in list order (any status); `null` when there is none.
  - `lowerSinceHard(matches: Match[], levelOf): boolean`: an `isLowerMatch` match comes after the last hard match.
  - `hardDue(matches: Match[], levelOf, openCourts: number, every: HardEvery): boolean`: `matchesSinceHard` is `null` or `≥ every × openCourts − 1`.

- [ ] **Step 1: Write the failing tests** (a `describe("level rounds: the rhythm")`; build matches with the file's `M(id, t1, t2, status)` helper and a roster of A, B, C, D players):
  - `hardEveryOf reads a missing or odd value as 2`: `[undefined, 0, 4, 2.5]` give 2; `1` gives 1; `3` gives 3.
  - `matchesSinceHard counts every match after the last all-upper match, running ones too, and is null when there is none`.
  - `an all-upper match picked by hand counts as the last hard game` (the list order decides, not who made it).
  - `hardDue at the thresholds`: for every `[every, courts, threshold]` in `[[1,1,0],[1,2,1],[1,3,2],[2,1,1],[2,2,3],[2,3,5],[3,1,2],[3,2,5],[3,3,8]]`, a list of one hard match followed by `threshold` mixed matches is due and one with `threshold − 1` is not (skip the second check when `threshold` is 0). No hard match at all is due.
  - `lowerSinceHard sees an all-lower match after the last hard match, not one before it`.
  - `isLowerMatch is false when a tier is a guess`.
- [ ] **Step 2: Run them to see them fail.** Run `./node_modules/.bin/vitest run src/lib/hardGames.test.ts -t "level rounds"`. Expected: FAIL (not exported).
- [ ] **Step 3: Implement** the type and five functions as specified.
- [ ] **Step 4: Run** the unit suite and `./node_modules/.bin/tsc -b`. Expected: all pass.
- [ ] **Step 5: Commit** with message `feat: the rhythm for hard and lower games, as pure rules`.

### Task 2: The planner makes level rounds

**Files:**
- Modify: `src/types.ts` (`QueueItem.lower?: true`, `Suggestion.lower?: true`, documented like `hard`)
- Modify: `src/lib/hardGames.ts` (`hardGamePick` reworked)
- Modify: `src/lib/session.ts` (`SuggestionOptions`, `buildSuggestion`, `planQueue`, `courtSuggestions`, `suggestionFromItem`)
- Modify: `src/lib/copy.ts` (`reason.lowerMatch: "Lower match"`)
- Test: `src/lib/hardGames.test.ts`, `src/lib/session.test.ts`

**Interfaces:**
- Consumes: Task 1's functions.
- Produces:
  - `hardGamePick(args: { pool: Player[]; mustPlay: Player[]; dCarries?: Map<string, number>; enabled: boolean; hardActive: boolean; rhythmDue: boolean; lowerFollows: boolean; lowerSeats: number; waitLimit?: number }): { forced: Player[]; candidates: Player[]; due: Player[]; kind: "upper" | "mid" | "lower" } | null`. `carries` is gone. Order: not `enabled` gives null; while `hardActive`, only `kind: "lower"` is possible, and only when `lowerFollows`; when not `hardActive`: `upper` when `rhythmDue`, else the existing `mid` (no-D) pick. `upper`: candidates are the upper players in `pool` (already without anyone on two in a row), needs 4; `forced` are the must-play upper players; `due` is `[]`. Held back when a must-play player is neither upper nor lower, when more must-play or near-due lower players than `lowerSeats` (the lower players at `skipped + 1 >= waitLimit`), as today's `nearDue`. `lower`: candidates are the lower players in `pool`, needs 4; `forced` are the must-play lower players; returns null unless every must-play player is lower (and at most 4), so anyone at the line plays now in a mixed match.
  - `SuggestionOptions` gains `hardEvery?: HardEvery` (default 2), `openCourts?: number` (default 1) and `lowerPlanned?: boolean`. `courtSuggestions(…, hardGames = false, hardEvery: HardEvery = 2)` and `planQueue({ …, hardEvery })` pass them; `planQueue` passes `open.length`; `courtSuggestions` passes the number of open courts and sets `lowerPlanned` from the queue and from lower suggestions it hands out, as it does for `hardPlanned`.
  - `buildSuggestion` computes `rhythmDue = hardDue(matches, levelOf, openCourts, hardEvery)` and `lowerFollows = hardActive && !lowerSinceHard(matches, levelOf) && !lowerPlanned`, passes `lowerSeats = openCourts > 1 ? 4 : 0`, and for `kind "lower"` sets `lower: true` and the note prefix `copy.reason.plain(copy.reason.lowerMatch)`; `upper` always uses `plain(hardMatch)` (the "carried" wording goes). `planQueue`'s stale check also drops a kept `lower` item when the switch is off or a tier change leaves a non-lower player in it.

- [ ] **Step 1: Write the failing tests.**
  - `hardGames.test.ts` (rewrite the upper-pick tests that used `carries`; keep the `mid` ones): `an upper pick needs the rhythm and four free upper players`; `held back by a must-play player whose tier is a guess` (Review Focus 4); `held back when more than four lower players are at the line, but not four` (with `lowerSeats: 4`), and `with one court (lowerSeats 0) any lower player at the line holds it`; `a lower pick only while a hard game is active and none has followed, and only when every must-play player is lower`.
  - `session.test.ts`, with a 14-player roster (5 A, 1 B, 7 C, 1 D), 2 open courts, everyone ready, `hardGames: true`:
    - `the first plan is a hard game then a lower game`: `planQueue` returns two items, the first `hard: true` with four A/B, the second `lower: true` with four C/D, each with the evenest split (`pickBalancedFoursome`).
    - `after them come mixed matches until the threshold, then a hard game again`: start those two, finish them, plan again: neither item is hard or lower; after two more matches have started the next plan's first item is hard again (N = 2, 2 courts: 3 matches since).
    - `the lower game goes to the court that frees while the hard game is playing` (Review Focus 1): with the hard game in progress and the lower slot's court free, `courtSuggestions` returns a `lower` suggestion; with the hard game completed and no lower started, it returns a mixed one.
    - `an all-upper match picked by hand starts the rhythm and the next pick is the lower game` (Review Focus 2).
    - `three upper players waiting plus one who just came off court make the hard game; one on two in a row does not` (Review Focus 3): `consecutiveGames: 1` is picked, `consecutiveGames: 2` is not.
    - `with the switch off nothing here applies`: `hardGames: false` plans no hard or lower item.
    - `a kept lower game goes stale when a tier change puts a non-lower player in it`.
    - `a locked mixed match is kept even when a hard game is due`.
- [ ] **Step 2: Run them to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement** the types, `hardGamePick`, the options and the three planner functions as specified. Update any other test that encodes only the old carry trigger; name each in the commit message.
- [ ] **Step 4: Run** the unit suite and `tsc -b`. Expected: all pass.
- [ ] **Step 5: CHECKPOINT. Run the full suite** (10-minute timeout) and read the failures. If every existing simulation assertion passes, continue. If any fails (likely candidates: "every A/B gets hard games", `maxCarries`, the A-with-C overlap, "Cs wait at most one match longer"), STOP: write the numbers (old limit, new value, and which scenario) and report to the organizer before anything else. Do not edit an assertion.
- [ ] **Step 6: Commit** with message `feat: the plan makes a hard game and a lower game every second round`.

### Task 3: The how-often setting

**Files:**
- Modify: `src/lib/persistence.ts` (`PersistedState.hardEvery?: number`), `src/hooks/useSessionStore.ts`, `src/components/tabs/ManageTab.tsx` and `.module.css`, `src/lib/copy.ts`
- Test: `src/components/tabs/ManageTab.test.tsx` and `ManageTab.addPlayer.test.tsx` (update their props fixtures), `src/lib/hardGames.test.ts`

**Interfaces:**
- Consumes: `HardEvery`, `hardEveryOf` (Task 1); the `hardEvery` parameters of `planQueue` and `courtSuggestions` (Task 2).
- Produces: store state `hardEvery: HardEvery` (default 2), saved and synced next to `hardGames` (mirror every place `hardGames` appears in `useSessionStore.ts` and `persistence.ts`: state, default, the saved payload, hook dependency lists, loading through `hardEveryOf`); every `planQueue` and `courtSuggestions` call in the store passes it; `setHardEvery(n: HardEvery): void` (owner only, like `toggleHardGames`); the manage view model gains `hardEvery: HardEvery` and `onSetHardEvery: (n: HardEvery) => void`. Copy: `manage.hardEveryTitle: "How often"`, `manage.hardEvery(n: HardEvery)` → `Every round` / `Every 2nd round` / `Every 3rd round`; `manage.hardHint` becomes: `A hard match for the A and B players, and a match among the C and D players next to it, every few rounds. Never when it would leave someone waiting too long. A C who has carried a D twice still gets a match with no D.`

- [ ] **Step 1: Write the failing tests.** `ManageTab.test.tsx`: `the three how-often choices show only while Hard matches is on` (text contains all three labels with `hardGames: true`, none with `false`); `tapping a choice calls onSetHardEvery with its number` (with `@testing-library/react`; the selected one has `aria-pressed="true"`). Update the file's props fixture with `hardEvery: 2` and `onSetHardEvery`.
- [ ] **Step 2: Run them to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement** the Manage control (three buttons in a group under the switch, 44 px tall, text at least 14 px, wrapping at 375 px) and the store wiring above.
- [ ] **Step 4: Run** the unit suite, `tsc -b`, `npm run lint`, `npm run build`. Expected: all pass.
- [ ] **Step 5: Commit** with message `feat: choose how often level rounds happen`.

### Task 4: "Use planned match" in the sheet

**Files:**
- Modify: `src/lib/session.ts` (`plannedChoices`), `src/hooks/useSessionStore.ts`, `src/types.viewmodel.ts`, `src/components/modals/EditMatchModal.tsx` and `.module.css`, `src/lib/copy.ts`
- Test: `src/lib/session.test.ts`, `src/components/modals/EditMatchModal.test.tsx`

**Interfaces:**
- Produces: `plannedChoices(plan: QueueItem[], players: Player[], matches: Match[], runningHere: Match | null, current: HandPick | null): PlannedChoice[]` in `session.ts` with `PlannedChoice = { index: number; kind: "hard" | "lower" | "noD" | null; names: string; team1: [string, string]; team2: [string, string]; disabled: boolean }` (type in `types.viewmodel.ts`): `names` is the four as "A & B vs C & D"; `disabled` when any of its four is on a running match other than `runningHere`; an item whose four equals `current`'s four is left out. The `editMatch` view model gains `plannedChoices: (PlannedChoice & { onUse: () => void })[]`; `onUse` sets the four slots to the item's teams and `editBaseline` to the same teams (so no warnings). Copy: `editMatch.plannedTitle: "Planned matches"`, `editMatch.plannedKind(kind)` → `Hard match` / `Lower match` / `No-D match`, `editMatch.plannedBusy: "Players still on another court"`.

- [ ] **Step 1: Write the failing tests.** `session.test.ts`: `plannedChoices lists the planned matches with their kind and names`; `…dims one with a player on another court's match, but not one using this court's own four`; `…leaves out the match the sheet already shows`. `EditMatchModal.test.tsx`: `lists the planned matches under a title, tags them, and dims a busy one` and `tapping one calls its onUse` (the dimmed one is `disabled`).
- [ ] **Step 2: Run them to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement** the function, the view model (from the store's existing `plan`; `runningHere` is `editRunning` or null; `current` is the sheet's baseline) and the section (a list of buttons under the name buttons).
- [ ] **Step 4: Run** the unit suite, `tsc -b`, `npm run lint`, `npm run build`. Expected: all pass.
- [ ] **Step 5: Commit** with message `feat: fill the match sheet from a planned match`.

### Task 5: Measure it on the 2 December roster

**Files:**
- Modify: `src/lib/matchmaking.sim.test.ts`

**Interfaces:**
- Consumes: `Scenario.levels` with four counts (`[5, 1, 7, 1]` is 5 A, 1 B, 7 C, 1 D). Produces: `Scenario.hardEvery?: 1 | 2 | 3` passed to `planQueue` and `courtSuggestions` in `playNight`; new per-night metrics `farPairs` (share of pairs two or more tier steps apart), `hardMatches` and `lowerMatches` (counts), averaged in `summarize`.

- [ ] **Step 1: Write the failing test** `describe("level rounds on the 2 December roster")`: with `{ players: 14, levels: [5, 1, 7, 1], courts: twoCourts, planAhead: true, hardGames: true }` for N = 2 against the same with `hardGames: false`: `on.farPairs < off.farPairs`; `on.gap <= 2`; `on.inARow <= 2`; `on.maxWaitMin <= off.maxWaitMin + ONE_MATCH_MIN`; `on.hardMatches > 0` and `on.lowerMatches > 0`; and for N = 1 and N = 3, `hardMatches` is higher and lower respectively than at N = 2. (It fails until the metrics exist.)
- [ ] **Step 2: Run it to see it fail**, then add the metrics and the `hardEvery` scenario field.
- [ ] **Step 3: Run it** (10-minute timeout) and the report test (`SIM_REPORT=1 ./node_modules/.bin/vitest run src/lib/matchmaking.sim.test.ts -t report`, with the roster row added). Expected: pass. If a stop condition in Global Constraints trips, STOP and report the numbers.
- [ ] **Step 4: Run the full suite.** Expected: pass.
- [ ] **Step 5: Commit** with message `test: level rounds on the 2 December roster`, putting the before and after numbers (pairs two or more steps apart, games gap, longest wait, hard and lower counts for N = 1, 2, 3) in the body.

### Task 6: Verify as the organizer would use it

- [ ] **Step 1:** `preview_start {name: "dev"}`; in the local app write a session with the 2 December roster into `localStorage["smashmatch.v1"]` with `javascript_tool` (14 players: Anita D, Luke C, Wiznu A, Monyta C, Rifaldi C, Setyo C, Fikri B, Anrisal C, Dery C, Maxi A, Raden A, Nilam A, Arif A, Febri C; all `status: "expected"`, zeroed stats; Raden and Nilam `inRankings: false`; 2 courts without closing times; `hardGames: true`, `planAhead: true`; "Final score"), reload at 375 px, "Check in all".
- [ ] **Step 2:** The plan's Up next is a hard game and Then is a lower game, each with its "Hard match ·" or "Lower match ·" note. Start them (Start match on each court), then end both with Next match and "Use planned match": the next plan is mixed; after two more matches it is a hard game and a lower game again. Check the dimmed planned match when a player is on the other court.
- [ ] **Step 3:** In Manage, change "How often" to every round and to every 3rd round and check the plan follows at once; switch "Hard matches" off and check the plan has no hard or lower item. Take screenshots of the plan, the sheet and the setting. Reset the viewport to desktop.
- [ ] **Step 4:** Run `./node_modules/.bin/vitest run`, `npm run lint`, `npm run build`. Expected: all pass.
