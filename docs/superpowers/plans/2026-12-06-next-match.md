# Next Match Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the organizer start the next match on a court that is still running by tapping the four names called, with the old match kept as "score later", and add those scores afterwards from a "Scores to add" strip.

**Architecture:** The rules are small pure functions in `src/lib/session.ts` (close a running match score-later, finish a match, slot picking), tested in `src/lib/session.test.ts`. `src/hooks/useSessionStore.ts` only wires them: a `scorePending` flag on `Match`, a "next match" mode of the existing edit sheet, and a strip view model. The edit sheet's four dropdowns become tap buttons. Rankings are untouched: a pending match is `counted: false`, which `recomputePlayerStats` already ignores.

**Tech Stack:** React 18 + TypeScript + Vite, Vitest + Testing Library, Firebase Realtime Database.

**Spec:** `docs/superpowers/specs/2026-12-06-next-match-design.md`

## Global Constraints

- `Match.scorePending` is only ever `true` or absent; never `undefined` (Firebase rejects it). Absent means not pending, so old data loads unchanged.
- All user-facing strings go in `src/lib/copy.ts`.
- Works at phone width (375 px); the repo's style tests in `src/styles.test.ts` (text at least 14 px, spacing) apply to the new CSS.
- Rankings math, matchmaking and the simulations are unchanged; every existing test and simulation must still pass.
- Never enter the umpire PIN anywhere; verify in a local session only.
- Node: `export PATH="/opt/homebrew/bin:$PATH" &&` before commands. Unit run: `./node_modules/.bin/vitest run --exclude "**/*.sim.test.ts"` (about 2 s). Full run: `./node_modules/.bin/vitest run` (about 4 min; use a 10-minute timeout).
- Branch `next-match` (created; spec committed). Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- The store hook has no tests of its own, so every rule it relies on lives in a tested pure function; the wiring is checked by the type check and the browser run in Task 6.

## Review Focus

1. **A match with points already on the board** (live scorekeeper in use) closed by Next match. Expected: the points are kept, the scorekeeper sheet closes if it was open on that match. Test: `endRunningMatch keeps the points on the board` (Task 1); the sheet closing is part of Task 3's store step and checked in Task 6.
2. **The organizer plays on** (a finishing player is in the new four) and two courts end together. Expected: after Court 1 is closed its four are free, so they can be picked for Court 2 or the same court. Test: `endRunningMatch frees the four for the next match` (Task 1).
3. **A finishing player who chose "rest after this match" or "leave".** Expected: not offered. Test: `finishingPlayers leaves out…` (Task 1).
4. **Tapping a name twice, or with four slots full.** Expected: the second tap clears it; a fifth name is ignored. Test: `pickIntoSlots …` (Task 1).
5. **Ending the night with matches still unscored.** Expected: the confirmation says how many; Rankings leave them out. Test: `endPending` copy and `pendingScores` (Tasks 1 and 5).

---

### Task 1: Rules for closing "score later"

**Files:**
- Modify: `src/types.ts` (add `Match.scorePending?: true` with a doc comment: closed with no result yet, kept out of Rankings until scored; only `true` or absent)
- Modify: `src/lib/session.ts` (add the five functions below, next to `applyAfterMatch`)
- Test: `src/lib/session.test.ts`

**Interfaces:**
- Produces (all in `session.ts`):
  - `endRunningMatch(players: Player[], matches: Match[], courtId: string, now: number): { players: Player[]; matches: Match[]; closedId: string } | null`. Returns `null` when the court has no `in_progress` match. For `resultMode` "none" the match becomes `{ …m, s1: 0, s2: 0, status: "completed" }` with no `counted` or `scorePending` key (like `quickFinish`). For "score" and "winner" (missing mode means "score") it becomes `status: "completed", counted: false, scorePending: true` with its current `s1`, `s2` kept. In both cases the `serve` key is removed. The four players go through `applyAfterMatch(players, match, now)`.
  - `finishMatch(m: Match, s1: number, s2: number, mode: "final" | "early"): Match`. Sets the scores and `status: "completed"`, removes `serve` and `scorePending`; `"early"` sets `endedEarly: true, counted: false`; `"final"` removes `endedEarly` and `counted`. (This is the per-match part of the store's `skSaveFinal`, extracted.)
  - `scoreWinnerLater(matches: Match[], matchId: string, winner: "t1" | "t2"): Match[]`. Only for a match with `scorePending`: sets 1–0 or 0–1 and removes `counted` and `scorePending`; any other match, or an unknown id, is returned unchanged.
  - `pendingScores(matches: Match[]): Match[]`: completed matches with `scorePending`, in list order.
  - `finishingPlayers(players: Player[], match: Match): Player[]`: the match's four who are `status === "ready"` and have no `afterMatch`, in team order.
  - `pickIntoSlots(slots: readonly [string, string, string, string], id: string): [string, string, string, string]`: slots are `[t1A, t1B, t2A, t2B]`, `""` is empty. If `id` is already placed, that slot is cleared; else it goes in the first empty slot; if all four are full the slots are returned unchanged.

- [ ] **Step 1: Write the failing tests** in a new `describe("score later")` in `session.test.ts` (use `makeBlankPlayer`, and a `live(id, court, mode)` helper building an `in_progress` match for p1–p4 with `s1: 15, s2: 12`):
  - `endRunningMatch closes score-later in score mode`: result match has `status "completed"`, `counted === false`, `scorePending === true`, `s1 15`, `s2 12`, no `serve` key; `closedId` is the match id; all four players have `idleSince === now`; a player with `afterMatch: "rest"` is `paused` with no `afterMatch`.
  - `endRunningMatch keeps the points on the board` (Review Focus 1): a match with `s1 29, s2 27` keeps them.
  - `winner mode closes score-later too`: same flags with `resultMode: "winner"`.
  - `none mode closes like a finished match`: `s1 0, s2 0`, `"counted" in m` is false, `"scorePending" in m` is false.
  - `returns null when the court has no running match`, and `leaves another court's match running`.
  - `endRunningMatch frees the four for the next match` (Review Focus 2): after closing, `isPlaying("p1", result.matches)` is false and `readyPool(result.players, result.matches)` contains p1.
  - `finishMatch final removes the flags`: from a pending match, `finishMatch(m, 21, 17, "final")` has no `counted`, `endedEarly`, `scorePending` keys, `s1 21`, `s2 17`, status completed. `finishMatch early keeps it uncounted`: `counted === false`, `endedEarly === true`, no `scorePending`.
  - `scoreWinnerLater sets the winner and clears the flags`: `"t1"` gives `s1 1, s2 0`, no `counted` or `scorePending`; `"t2"` gives `0, 1`. `scoreWinnerLater ignores a match that isn't pending` returns the same array contents.
  - `pendingScores lists pending completed matches in order`: with one running, one scored and two pending matches it returns the two pending ones in list order.
  - `finishingPlayers leaves out anyone resting or leaving after this match` (Review Focus 3): a player with `afterMatch: "left"` and one with `status: "paused"` are not returned.
  - `pickIntoSlots fills A1, A2, B1, B2 in order`, `tapping a placed name clears it` (Review Focus 4), `a full set of slots ignores another name`.
- [ ] **Step 2: Run them to see them fail.** Run `./node_modules/.bin/vitest run src/lib/session.test.ts -t "score later"`. Expected: FAIL (functions not exported).
- [ ] **Step 3: Implement** the type and the six functions as specified above.
- [ ] **Step 4: Run the unit suite.** Run `./node_modules/.bin/vitest run --exclude "**/*.sim.test.ts"` and `./node_modules/.bin/tsc -b`. Expected: all pass, no type errors.
- [ ] **Step 5: Commit** with message `feat: rules for closing a running match score later`.

### Task 2: Tap picker in the edit sheet

**Files:**
- Modify: `src/components/modals/EditMatchModal.tsx`, `EditMatchModal.module.css`, `EditMatchModal.test.tsx`
- Modify: `src/hooks/useSessionStore.ts` (the `editMatch` view model, `editablePlayers`)
- Modify: `src/types.viewmodel.ts` (`EditablePlayerOption`: add `finishing?: boolean`; add `export type EditSlot = "t1A" | "t1B" | "t2A" | "t2B"`)

**Interfaces:**
- Consumes: `pickIntoSlots` (Task 1).
- Produces: the `editMatch` view model drops `onT1AChange`, `onT1BChange`, `onT2AChange`, `onT2BChange` and gains `onPickPlayer: (id: string) => void` and `onClearSlot: (slot: EditSlot) => void`. `editablePlayers` is now in queue order: `playerPriority` of the pool (after de-duplicating), mapped to `{ id, name }`, instead of alphabetical.

- [ ] **Step 1: Write the failing tests** in `EditMatchModal.test.tsx` (update the `props()` fixture: remove the four change handlers, add `onPickPlayer`, `onClearSlot`, and `editablePlayers` of Ana, Bayu, Citra, Dewi, Eko):
  - `shows four labelled slots and the names to tap`: text contains "Team A", "Team B", every player name; four elements with `aria-label` "Team A, player 1" … "Team B, player 2" (check with `renderToStaticMarkup`).
  - `a placed name shows as selected and fills its slot`: with `t1A: "ana"` the Ana name button has `aria-pressed="true"` and the first slot's text is "Ana"; others `aria-pressed="false"`.
  - `empty slots invite a pick`: an empty slot's text is `copy.editMatch.choose`.
  - Keep the existing two warnings tests.
  Tapping is covered by `pickIntoSlots` (Task 1); add one interaction test with `@testing-library/react` (`render`, `fireEvent.click`): clicking the "Citra" name button calls `onPickPlayer("citra")` once; clicking the first slot calls `onClearSlot("t1A")`.
- [ ] **Step 2: Run them to see them fail.** Run `./node_modules/.bin/vitest run src/components/modals/EditMatchModal.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement the modal.** Replace the four `<select>`s with a two-column slot grid (Team A, Team B), each slot a `<button type="button">` labelled with `copy.editMatch.slotLabel(team, n)` that shows the placed player's name or `copy.editMatch.choose` and calls `onClearSlot`; below it a wrapping list of name buttons (`aria-pressed`, `onClick={() => onPickPlayer(id)}`). Keep the header, hint, Auto-fill, warnings and footer as they are. Style tap targets at least 40 px high, text at least 14 px.
- [ ] **Step 4: Wire the store.** `onPickPlayer` and `onClearSlot` update `editT1A…editT2B` through `pickIntoSlots` and a plain clear; remove the four select handlers; sort `editablePlayers` with `playerPriority`.
- [ ] **Step 5: Run** the unit suite, `./node_modules/.bin/tsc -b`, `npm run lint`. Expected: all pass.
- [ ] **Step 6: Commit** with message `feat: tap names instead of four dropdowns when picking a match`.

### Task 3: Next match on a running court

**Files:**
- Modify: `src/hooks/useSessionStore.ts`, `src/types.viewmodel.ts` (`CourtViewModel.onNextMatch?: () => void`), `src/components/CourtCard.tsx` and `.module.css`, `src/components/modals/EditMatchModal.tsx`, `src/lib/copy.ts`
- Test: `src/components/CourtCard.test.tsx`, `src/components/modals/EditMatchModal.test.tsx`

**Interfaces:**
- Consumes: `endRunningMatch`, `finishingPlayers` (Task 1); the Task 2 picker.
- Produces: `court.onNextMatch` on a court card with a running match (set only when the session has not ended); the `editMatch` view model gains `endsRunningNote: string | null`, `finishingLabel: string | null`, `showAutoFill: boolean`; picker options gain `finishing: true` for the court's four. New copy: `editMatch.titleNext(court: string)` → `Next match – Court ${court}`; `editMatch.endsRunning(court: string)` → `Court ${court} is still playing. Starting this match ends it; add its score later.`; `editMatch.endsRunningNoScore(court: string)` → `Court ${court} is still playing. Starting this match ends it.`; `editMatch.finishingOn(court: string)` → `Finishing on Court ${court}`; `court.nextMatch` → `Next match`.

- [ ] **Step 1: Write the failing tests.**
  - `CourtCard.test.tsx`, `a running court shows Next match to the organizer, never to a watcher`: a court with `state: "playing"`, a `match`, and `onNextMatch` set contains "Next match" when rendered normally, and not when `readOnly`; the same court without `onNextMatch` shows no such button; a `scoreNeeded` court with `onNextMatch` shows it too.
  - `EditMatchModal.test.tsx`: `the next-match sheet says what starting does and groups the finishing four`: with `endsRunningNote` set, `finishingLabel: "Finishing on Court 1"` and options `{ id: "x", name: "Xena", finishing: true }` after the others, the text contains the note and the label, and "Xena" appears after "Eko"; `Auto-fill is hidden when showAutoFill is false`.
- [ ] **Step 2: Run them to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement the card and the sheet.** The card adds a secondary "Next match" button under the result buttons when `!readOnly && court.onNextMatch`. The sheet shows `endsRunningNote` under the hint when set, renders the options with `finishing` after the others under a small `finishingLabel` heading, and hides Auto-fill when `showAutoFill` is false.
- [ ] **Step 4: Wire the store.**
  - New state `editEndsRunning: boolean` (default `false`), cleared by `closeEdit` and when a match starts.
  - `openNextMatch(courtId)` sets `editCourtId = courtId`, `editEndsRunning = true`, empty slots, `editBaseline = null`. `courtsVM` sets `onNextMatch: () => openNextMatch(court.id)` for a court with a running match unless `state.sessionEnded`.
  - `startMatchWithPlayers(courtId, ids1, ids2, endRunning = false)`: when `endRunning`, validate against the matches and players as they would be after `endRunningMatch(state.players, state.matches, courtId, Date.now())`, then inside the same `setState` run `endRunningMatch` on the live `s`, build the counter snapshot and the new match from its result, add 1 to `completedCount`, and set `scorekeeperMatchId: null` when it pointed at the closed match. On any validation failure nothing changes. `onEditStart` passes `state.editEndsRunning`.
  - `editablePlayers` in this mode adds `finishingPlayers(livePlayers, runningMatch)` flagged `finishing: true`; the view model sets `endsRunningNote` (the `endsRunningNoScore` text when the running match's `resultMode` is "none"), `finishingLabel`, `showAutoFill: !state.editEndsRunning`, and the title via `titleNext`.
- [ ] **Step 5: Run** the unit suite, `./node_modules/.bin/tsc -b`, `npm run lint`, `npm run build`. Expected: all pass.
- [ ] **Step 6: Commit** with message `feat: Next match on a running court, closing the old match score later`.

### Task 4: "Scores to add" strip and scoring later

**Files:**
- Create: `src/components/ScoresToAddCard.tsx`, `ScoresToAddCard.module.css`, `ScoresToAddCard.test.tsx`
- Modify: `src/hooks/useSessionStore.ts`, `src/types.viewmodel.ts`, `src/components/tabs/SessionTab.tsx`, `src/components/tabs/SessionTab.test.tsx`, `src/lib/copy.ts`

**Interfaces:**
- Consumes: `pendingScores`, `scoreWinnerLater`, `finishMatch` (Task 1); the store's `openScorekeeper`.
- Produces: `ScoreToAddEntry = { id: string; courtName: string; t1Names: string; t2Names: string; resultMode: "score" | "winner"; onAddScore: () => void; onWinT1: () => void; onWinT2: () => void }` in `types.viewmodel.ts`; the Session view model gains `scoresToAdd: ScoreToAddEntry[]` (empty unless `runsSession`, and "none"-mode matches never appear). Copy: `scoresToAdd.title` → `Scores to add`; `scoresToAdd.addScore` → `Add score`; `scoresToAdd.won(names: string)` → `${names} won`.

- [ ] **Step 1: Write the failing tests.**
  - `ScoresToAddCard.test.tsx`: `a score-mode row offers Add score`; `a winner-mode row offers each team's names as the buttons` (text contains "Fikri & Monyta won" and "Anrisal & Rifaldi won", and not "Add score"); `nothing is drawn when there is nothing to add`; clicking "Add score" calls `onAddScore` once.
  - `SessionTab.test.tsx`: `the strip shows to the organizer and never to a watcher` (props with one entry: contains "Scores to add" normally, not with `readOnly`).
- [ ] **Step 2: Run them to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement the card** (style like `TierCheckCard`), render `{!readOnly && <ScoresToAddCard rows={scoresToAdd} />}` in `SessionTab.tsx` above the queue panel, below the tier card.
- [ ] **Step 4: Wire the store.** Build `scoresToAdd` from `pendingScores(state.matches)` when `runsSession`, excluding "none" mode; each row's `resultMode` is the match's own (`m.resultMode ?? "score"`), not the session's current mode. `onAddScore` is `openScorekeeper(id)`; the winner buttons set `matches: scoreWinnerLater(s.matches, id, "t1" | "t2")` and toast `copy.toast.resultSaved`. In `skSaveFinal` replace the inline per-match edit with `finishMatch(m, s.scorekeeperT1, s.scorekeeperT2, mode)`; behaviour is otherwise unchanged (still no `completedCount` change when `wasCompleted`).
- [ ] **Step 5: Run** the unit suite, `tsc -b`, `npm run lint`. Expected: all pass.
- [ ] **Step 6: Commit** with message `feat: Scores to add strip, and scoring a closed match later`.

### Task 5: Pending matches everywhere else

**Files:**
- Modify: `src/types.viewmodel.ts` (`MatchLogEntry` and `RecentResultEntry` gain `scorePending: boolean`), `src/types.ts` (`TierCheck` match entries gain `scorePending: boolean`), `src/lib/session.ts` (`buildTierChecks`), `src/hooks/useSessionStore.ts` (log, recent results, end confirmation), `src/components/tabs/MatchesTab.tsx`, `src/components/tabs/SessionTab.tsx`, `src/components/TierCheckCard.tsx`, `src/lib/copy.ts`
- Test: `src/lib/session.test.ts`, `src/lib/copy.test.ts`, `src/components/TierCheckCard.test.tsx`, `src/components/tabs/MatchesTab.test.tsx` (new)

**Interfaces:**
- Produces: `copy.confirm.endPending(n: number): string`; the exact strings are in the first test below (1 and 2).

- [ ] **Step 1: Write the failing tests.**
  - `copy.test.ts`: `endPending(1)` is `"1 match still needs a score. It won't count in Rankings."`; `endPending(2)` is `"2 matches still need a score. They won't count in Rankings."`.
  - `session.test.ts` (`buildTierChecks`): `a pending match is listed with no verdict and flagged`: an unconfirmed player in a match with `scorePending: true, counted: false` gives one entry whose match has `scorePending: true` and `verdict: null`.
  - `TierCheckCard.test.tsx`: `a pending match reads "Score needed" in place of the score` (text contains "With Ulfa vs Setyo & Mario · Score needed", not "0–0").
  - `MatchesTab.test.tsx`: with one pending `MatchLogEntry` (`scorePending: true, notCounted: true, score: "–"`) the text contains "Score needed" and not "Ended early"; a normal early-ended entry still shows "Ended early".
- [ ] **Step 2: Run them to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement.** In the log and recent-results view models, a pending match has `score: "–"` (score mode), `scorePending: true`, and no winner. `MatchesTab` and the Session tab's recent list show `copy.court.scoreNeeded` as the tag when `scorePending`, else the existing tags. `buildTierChecks` copies `scorePending`; `TierCheckCard` shows `copy.court.scoreNeeded` where it would show the result. The end confirmation body gets the `endPending` line (a space-separated sentence after the existing body) when `pendingScores(state.matches).length > 0`.
- [ ] **Step 4: Run** the unit suite, `tsc -b`, `npm run lint`, `npm run build`. Expected: all pass.
- [ ] **Step 5: Commit** with message `feat: show a score-later match as Score needed, and warn when ending with scores missing`.

### Task 6: Verify as the organizer would use it

- [ ] **Step 1:** `preview_start {name: "dev"}`, then in a local session (it has no Firebase) create a session with **2 courts** and "Final score", add 10 players, check them in, and start a match on each court.
- [ ] **Step 2: Next match on both courts** at a phone width (375 px, `resize_window` mobile): tap Next match on Court 1, tap four names, Start; repeat on Court 2 with one of Court 1's finishing players. Check: the old matches appear under "Scores to add", the queue and "Sat out" counts are right at once, and the Matches tab shows "Score needed" and a dash. Also once with the scorekeeper sheet open on the running match in score mode: Next match must close it. Take a screenshot of the sheet and of the strip.
- [ ] **Step 3: Add the scores** from the strip (open the scorekeeper, save), and check Rankings change only then. Repeat once in a "Winner only" session, and check the names on the winner buttons.
- [ ] **Step 4:** End the session with one match still pending and check the confirmation line. Reset the viewport to desktop.
- [ ] **Step 5:** Run `./node_modules/.bin/vitest run` (10-minute timeout), `npm run lint`, `npm run build`. Expected: everything passes.
