# Tiers That Follow How People Play: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Suggest tier changes from results, let the organizer mark players to watch, nudge tonight's pairs by form, and keep upper players from playing only hard games.

**Architecture:** Form and the new rules are pure functions in `src/lib/session.ts` and `src/lib/hardGames.ts`. Form is derived on every `recomputePlayerStats` and read by `splitPoints`, so every team-balancing path agrees. The store passes planners players with form stripped when "Pair by form" is off. The existing new-player `TierCheckCard` grows two more kinds (suggestion, watch).

**Tech Stack:** React 18, TypeScript, Vite, Vitest (+ Testing Library via `// @vitest-environment jsdom`), Firebase RTDB (rejects `undefined`).

**Spec:** `docs/superpowers/specs/2026-12-06-tier-from-play-design.md`

## Global Constraints

- All strings in `src/lib/copy.ts`; works at 375 px; text at least 14 px and 44 px targets (the repo's style tests apply to new CSS).
- Firebase: optional keys only when true or meaningful, never `undefined`: `watch?: true`, `tierSince?: number` (absent = 0), `suggestHiddenAt?: number`; `pairByForm` missing means true.
- Form (tonight's pairing): last four counted finished matches since the tier was set, ties removed first, at least three; on a streak = won 3+, struggling = lost 3+; a match with no winner (result mode "none") does not count. Nudge is +0.5 / -0.5 on `splitPoints`, no clamping. Never stored (derived), never changes `isUpper`, `isLower`, `matchLevel` or `tierPointsOf`.
- Suggestion: confirmed tier, at least 3 scored matches (result mode "score", counted, not pending) since the tier was set with a known verdict, at least 2 clearly above (one tier up) or at least 2 clearly below (one tier down), none the other way; never above A or below D; "Not yet" hides it until `rankGames` is `suggestHiddenAt + 2`.
- Hard-game share: an A or B player joins a hard game only while `hard × 2 ≤ played` (matches on court, planned in the plan's look-ahead, and finished); a must-play upper player still plays.
- "Since the tier was set" counts in the player's own counted finished matches (`tierSince` = that count when the tier was last set or confirmed).
- Every existing simulation assertion must still pass; if one fails, STOP and report the numbers to the organizer, never edit an assertion on your own.
- Do not enter the umpire PIN anywhere; verify in a local session only.
- Commands: `export PATH="/opt/homebrew/bin:$PATH"`; unit `./node_modules/.bin/vitest run --exclude "**/*.sim.test.ts"`; full `./node_modules/.bin/vitest run` (about 4 min); `./node_modules/.bin/tsc -b`; `npm run lint`; `npm run build`.

## Review Focus

1. **A tier change right after a streak or a run of scores.** Expected: the player has no form tag and no suggestion until three matches at the new tier (no double counting). Test: Task 1 (`changeTier` resets) and Task 3.
2. **Only ties, "none"-mode matches or unscored matches.** Expected: no form, no suggestion, no crash. Test: Task 1, Task 3.
3. **A "Winner only" night.** Expected: no suggestion cards; watch cards still show. Test: Task 3.
4. **A session saved before this change** (no `pairByForm`, `tierSince`, `watch`). Expected: switch on, no cards, nothing undefined sent to Firebase. Test: Task 1 (fields only set when meaningful), Task 4 (persistence).
5. **Must-play upper player whose hard share is over half.** Expected: still plays (the must-play rule wins). Test: Task 2.

---

### Task 1: Form and the data it needs

**Files:**
- Modify: `src/types.ts` (Player), `src/lib/session.ts`, `src/lib/copy.ts`, `src/hooks/useSessionStore.ts` (pass matches to `changeTier`)
- Test: `src/lib/session.test.ts`

**Interfaces:**
- Produces in `session.ts`:
  - `FORM_NUDGE = 0.5`, `FORM_WINDOW = 4`, `FORM_MIN = 3` (named constants with the reasoning beside them).
  - `countedMatchesOf(id: string, matches: Match[]): Match[]` — completed, `counted !== false`, containing `id`, in order.
  - `matchesSinceTier(id: string, tierSince: number | undefined, matches: Match[]): Match[]` — completed matches (counted or not) containing `id` that come after the `tierSince`-th counted one (all when 0 or absent).
  - `formOf(id: string, tierSince: number | undefined, matches: Match[]): "streak" | "struggling" | undefined`.
  - `withoutForm(players: Player[]): Player[]` — copies without the `form` key.
  - `setTier(players, id, level, matches: Match[] = [])` and `changeTier(players, queue, id, level, matches: Match[] = [])`: also set `tierSince = countedMatchesOf(id, matches).length` (deleted when 0) and delete `watch` and `suggestHiddenAt`.
  - `splitPoints` adds `+FORM_NUDGE` for `form === "streak"` and `-FORM_NUDGE` for `"struggling"` (after the guessed-tier halving); its parameter type gains `form`.
- Produces in `types.ts` Player: `watch?: true; tierSince?: number; suggestHiddenAt?: number; form?: "streak" | "struggling"` (`form` derived only).
- `recomputePlayerStats` returns `form` only when defined (no `undefined` key).
- `copy.reason.form(name: string, kind: "streak" | "struggling"): string` → "Dery on a streak" / "Dery struggling"; `copy.session.formTag(kind)` → "on a streak" / "struggling".

- [ ] **Step 1: Write the failing tests** in `session.test.ts`, `describe("form")`. Use a helper that builds completed matches with scores:
  - `formOf` is "streak" for W,W,W; for L,W,W,W; "struggling" for L,L,L and W,L,L,L; undefined for W,W (two), W,W,L,L, W,L,W,L; ties and 0–0 matches are skipped before taking the last four (W,T,W,W → streak; W,W,T → undefined).
  - With `tierSince = 2`, W,W,L,L,L → struggling (only the last three count); with `tierSince = 3` it is undefined.
  - `recomputePlayerStats` gives the player `form: "streak"` and no `form` key for a player without form.
  - `splitPoints({level:"C"}) = 1`; with `form:"streak"` = 1.5; `form:"struggling"` = 0.5; a guessed-tier B (`tierUnconfirmed`) with a streak = 1.5.
  - `pickBalancedFoursome`: A, B, C, C where one C is `form: "streak"` — the streak C is paired with the weaker partner than without form (assert the team that holds the A+C differs from the no-form split or, if unchanged, assert `splitPoints` totals).
  - `changeTier` with matches sets `tierSince` to the player's counted match count, deletes `watch` and `suggestHiddenAt`; with 0 counted matches there is no `tierSince` key.
  - `buildSuggestion` with a streak player in the four: `balanceNote` contains `copy.reason.form("Dery","streak")`; without form it does not.
- [ ] **Step 2: Run them to see them fail.** Run: `./node_modules/.bin/vitest run src/lib/session.test.ts -t form`. Expected: FAIL (functions missing).
- [ ] **Step 3: Implement** the Interfaces above in `session.ts`/`types.ts`/`copy.ts`; derive `form` in `recomputePlayerStats` from `formOf(p.id, p.tierSince, matches)`; extend `buildSuggestion`'s note with the names of form players among the four; update the three `changeTier` call sites in `useSessionStore.ts` (about lines 1357, 1369, 1448) to pass `s.matches` (or `prev.matches`).
- [ ] **Step 4: Run** the unit suite, `tsc -b`, `npm run lint`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: form from recent results, and the data it needs`.

### Task 2: Hard-game share

**Files:**
- Modify: `src/lib/hardGames.ts`, `src/lib/session.ts` (`buildSuggestion`)
- Test: `src/lib/hardGames.test.ts`, `src/lib/session.test.ts`

**Interfaces:**
- Produces in `hardGames.ts`: `hardShareBlocked(matches: Match[], levelOf: (id: string) => SkillLevel | undefined): Set<string>` — ids of A/B players with `hard × 2 > played` (played = all matches containing them, any status; hard = `isHardMatch`); players with 0 played are never in it. `hardGamePick` gains optional `hardBlocked?: Set<string>`; `upperPick` drops blocked players from `candidates` but keeps must-play upper players in `forced`.
- `buildSuggestion` passes `hardBlocked: hardShareBlocked(matches, levelOf)`.

- [ ] **Step 1: Write the failing tests:** `hardShareBlocked` — one hard match of one played → blocked; 1 of 2 → not blocked; 1 of 3 → not; 2 of 3 → blocked; a C is never in the set; no matches → empty. `hardGamePick`: six upper free, two blocked → still a hard game from the other four; three blocked → `null` (round stays mixed); a blocked must-play upper player is still `forced`. In `session.test.ts` (`describe("level rounds in the plan")` fixtures): at `hardEvery: 1` after a hard game and its lower game, the next plan is mixed for those four (they alternate), and a hard game comes after one mixed match.
- [ ] **Step 2: Run** them: `./node_modules/.bin/vitest run src/lib/hardGames.test.ts src/lib/session.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** as in Interfaces.
- [ ] **Step 4: Run** the unit suite, `tsc -b`, lint. Expected: pass. Existing level-round tests that assumed back-to-back hard games at `hardEvery: 1` are re-checked: if one fails only because of the new rule, STOP and report (it is a spec consequence the organizer should see).
- [ ] **Step 5: Commit** `feat: upper players alternate hard and mixed matches`.

### Task 3: Suggestions and the watch mark (rules)

**Files:**
- Modify: `src/types.ts` (`TierCheck`), `src/lib/session.ts` (`buildTierChecks`)
- Test: `src/lib/session.test.ts`

**Interfaces:**
- Produces: `TierCheck` gains `kind: "new" | "suggest" | "watch"` and `suggested?: SkillLevel` (set for `"suggest"`). `buildTierChecks(players, matches)` (signature unchanged) returns, per player, at most one entry in roster order: a watched player (`watch`) → `"watch"` with their completed matches since the tier was set (needs at least one); else a guessed tier (`tierUnconfirmed`) → `"new"` exactly as today; else a suggestion per the Global Constraints → `"suggest"` listing the matches since the tier was set. The per-match verdict code is shared by all three kinds (extract it).

- [ ] **Step 1: Write the failing tests** (`describe("tier suggestions and the watch mark")`): three scored matches, two "above" and one "about" → suggest one tier up with `suggested`; two "above" and one "below" → none; one above → none; two matches only → none; a Winner-only night with three wins → none, but the same player watched → a `"watch"` entry; tier A never suggested up and D never down; after `suggestHiddenAt = rankGames` the suggestion is hidden until two more counted matches; after `changeTier` (tierSince set) earlier matches do not count; unscored (`scorePending`) matches give no verdict and no suggestion; a watched player with a guessed tier appears once, as `"watch"`; with no watched or guessed players and no clear results the list is empty.
- [ ] **Step 2: Run** `./node_modules/.bin/vitest run src/lib/session.test.ts -t "tier suggestions"`. Expected: FAIL.
- [ ] **Step 3: Implement** in `session.ts`; update existing `buildTierChecks` tests only where `kind: "new"` is now present.
- [ ] **Step 4: Run** the unit suite, `tsc -b`, lint. Expected: pass.
- [ ] **Step 5: Commit** `feat: tier suggestions and the watch mark, as rules`.

### Task 4: "Pair by form" setting and store plumbing

**Files:**
- Modify: `src/lib/persistence.ts`, `src/hooks/useSessionStore.ts`, `src/types.viewmodel.ts`, `src/components/tabs/ManageTab.tsx` and `.module.css` (reuse the existing switch markup), `src/lib/copy.ts`
- Test: `src/components/tabs/ManageTab.test.tsx`, `src/components/tabs/ManageTab.addPlayer.test.tsx` (fixtures), `src/lib/persistence.test.ts`

**Interfaces:**
- Produces: `PersistedState.pairByForm?: boolean` (missing = true); `AppState.pairByForm: boolean` (default true), saved in the persisted/Firebase payload and its dependency list like `hardGames`. In the store `pairPlayers = pairByForm ? livePlayers : withoutForm(livePlayers)` and every planner and warning call that today takes `livePlayers` (`planQueue`, `courtSuggestions`, `buildSuggestion`, `handPickWarnings`, the autofill) takes `pairPlayers`; lists shown to the user keep `livePlayers`. `togglePairByForm()` (owner only) flips it and sets `queue: []`. Store actions (owner only): `toggleWatch(id)` (sets `watch: true` or deletes it), `hideSuggestion(id)` (sets `suggestHiddenAt` to `countedMatchesOf(id, matches).length`). Manage VM: `pairByForm`, `onTogglePairByForm`. Copy: `manage.pairByForm: "Pair by form"`, `manage.pairByFormHint` (one line saying a player on a winning run is paired more demandingly and one on a losing run more kindly, never more than half a tier).

- [ ] **Step 1: Write the failing tests:** `ManageTab`: the "Pair by form" checkbox is shown, reflects `pairByForm`, and calls `onTogglePairByForm` when tapped. `persistence.test.ts`: a saved state without `pairByForm` loads with `pairByForm` true after the store's `{...initialState(), ...persisted}` merge (test through the exported loader and `initialState` default) and a saved `false` stays false.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** as in Interfaces; update both ManageTab test fixtures.
- [ ] **Step 4: Run** the unit suite, `tsc -b`, lint, `npm run build`. Expected: pass.
- [ ] **Step 5: Commit** `feat: the Pair by form switch and store actions`.

### Task 5: The card, tags and the watch toggle

**Files:**
- Modify: `src/components/TierCheckCard.tsx` and `.module.css`, `src/components/tabs/SessionTab.tsx` and `.module.css`, `src/types.viewmodel.ts`, `src/hooks/useSessionStore.ts` (`tierChecksVM`, `waitingVM`), `src/lib/copy.ts`
- Test: `src/components/TierCheckCard.test.tsx`, `src/components/tabs/SessionTab.test.tsx`

**Interfaces:**
- Consumes: Task 3 `TierCheck.kind/suggested`; Task 4 `toggleWatch`, `hideSuggestion`.
- Produces: `TierCheckEntry` gains `onMoveTo(level: SkillLevel): void`, `onNotYet(): void`, `onDoneWatching(): void` (the card uses the ones its kind needs). `WaitingEntry` gains `form?: "streak" | "struggling"`, `watching: boolean`, `onToggleWatch(): void`. Copy under `copy.tierCheck`: titles/hints per kind, `moveTo(level)` ("Move to B"), `notYet`, `doneWatching`, `suggestion(name, from, to)`; `copy.session.keepWatching` / `stopWatching`; `copy.session.formTag(kind)` from Task 1.
- Behavior: `"new"` renders as today. `"suggest"`: the match list, one primary button "Move to {suggested}" (`onMoveTo(suggested)`) and "Not yet" (`onNotYet`). `"watch"`: the match list (verdict shown where known) and "Move to {tier above}" / "Move to {tier below}" buttons where they exist, and "Done watching". Queue rows show the form tag beside the name; the waiting-row actions get a "Keep an eye on" / "Stop watching" button next to Skip and Rest.

- [ ] **Step 1: Write the failing tests:** `TierCheckCard`: a suggest entry shows "Move to B" and "Not yet" and tapping them calls `onMoveTo("B")` and `onNotYet`; a watch entry of a B shows "Move to A", "Move to C" and "Done watching"; an A has no "Move to" above; the new-player entry is unchanged. `SessionTab`: a waiting entry with `form: "streak"` shows the tag text; opening a row's actions shows "Keep an eye on" (or "Stop watching" when `watching`) and tapping calls `onToggleWatch`; none of this appears with `readOnly`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement**; the VM callbacks are owner-gated as `tierChecksVM` already is (`isOwner`).
- [ ] **Step 4: Run** the unit suite, `tsc -b`, lint, `npm run build`. Expected: pass.
- [ ] **Step 5: Commit** `feat: suggestion and watch cards, form tags, keep an eye on`.

### Task 6: Simulations with results that follow skill

**Files:**
- Modify: `src/lib/matchmaking.sim.test.ts`

**Interfaces:**
- Consumes: `Scenario.skill` (hidden true skill, `lopsided` metric). Produces: `Scenario.skillResults?: true` — team 1 wins with probability `1 / (1 + exp(-0.62 × (sum of team 1 true skill − sum of team 2)))` and the score is 21 against a random 0–19 (the loser's), replacing the fixed "team 1 wins"; `Scenario.pairByForm?: boolean` — when not true the planner gets `withoutForm(live)` (existing scenarios therefore keep today's behavior); `playNight`/`summarize` return the existing metrics plus `maxHardOver` (worst over all nights of an upper player's hard matches minus half their matches played, at the end of the night).

- [ ] **Step 1: Write the failing test** `describe("pair by form")`: on `{ players: 14, levels: [5,1,7,1], courts: twoCourts, planAhead: true, hardGames: true, skill: { tiers: 4, misjudge: 0.4 }, skillResults: true }`, form on vs off over the same 60 nights: `on.lopsidedShare <= off.lopsidedShare + 0.01`; `on.gap <= off.gap`, `on.inARow <= 2`, `on.maxWaitMin <= off.maxWaitMin + 20`; and for `hardEvery: 1` with hard games on, no upper player's hard share exceeds half by more than one match (assert `maxHardOver ≤ 1`). (Fails until the options exist.)
- [ ] **Step 2: Run it to see it fail**, then add the options and metrics.
- [ ] **Step 3: Run** `./node_modules/.bin/vitest run src/lib/matchmaking.sim.test.ts` (10-minute timeout) and the report test (`SIM_REPORT=1 ./node_modules/.bin/vitest run src/lib/matchmaking.sim.test.ts -t report`) with rows for the roster with form on and off, hard share on. Expected: pass. If an existing assertion fails (the share rule changes who plays hard games at `hardEvery` 1 and 2), STOP and report the numbers to the organizer.
- [ ] **Step 4: Run the full suite.** Expected: pass.
- [ ] **Step 5: Commit** `test: pair by form and the hard-game share`, with before/after numbers (lopsided share, games gap, longest wait, hard games a night, `maxHardOver`) in the body.

### Task 7: Verify as the organizer would use it

- [ ] **Step 1:** `preview_start {name: "dev"}`; write the 2 December roster into `localStorage["smashmatch.v1"]` as in the level-rounds run (14 players, 2 courts, `hardGames: true`, `planAhead: true`, "Final score"), reload at 375 px, "Check in all".
- [ ] **Step 2:** Play and score (Add score / enter scores) several matches so one player wins three of four: the queue row shows "on a streak" and the next match's note names them; score one player clearly above prediction three times: the suggestion card appears, "Move to" applies it and the card goes; "Not yet" hides a card. Mark a waiting player "Keep an eye on": the watch card appears with Move to buttons and "Done watching".
- [ ] **Step 3:** Switch "Pair by form" off in Manage: tags stay, notes stop naming form. Take screenshots; reset the viewport to desktop and stop the server.
- [ ] **Step 4:** `./node_modules/.bin/vitest run`, `npm run lint`, `npm run build`. Expected: all pass.
