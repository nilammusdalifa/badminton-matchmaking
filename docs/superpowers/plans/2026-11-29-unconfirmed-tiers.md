# Unconfirmed Tiers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new player's tier starts unconfirmed. Matchmaking counts them halfway between their listed tier and D so their first match stays fair, and after it a Session-tab card lets the umpire keep or change the tier in one tap.

**Architecture:** One optional player flag (`tierUnconfirmed`) and three pure helpers in `src/lib/session.ts` / `src/lib/hardGames.ts` (`splitPoints`, `matchLevel`, `tierLabel`), which every team-balance and hard-game read goes through. `buildTierChecks` (pure) feeds a new `TierCheckCard` on the Session tab through the store's view model. Rankings keep the listed tier.

**Tech Stack:** React 18 + TypeScript + Vite, Vitest, Firebase Realtime Database.

**Spec:** `docs/superpowers/specs/2026-11-29-unconfirmed-tiers-design.md`

## Global Constraints

- Firebase rejects `undefined`: `tierUnconfirmed` is only ever `true` or absent (deleted when cleared).
- Missing flag means confirmed: every existing roster player and every sim player is confirmed.
- Rankings (`recomputePlayerStats`, `expectedValue`) keep using the listed tier.
- No automatic tier changes or named-tier suggestions.
- All user-facing strings in `src/lib/copy.ts`. Tiers are never shown in the read-only player view (`hideTiers` / `readOnly`).
- Every existing simulation assertion must still pass; never loosen one without the user's OK.
- Node: `export PATH="/opt/homebrew/bin:$PATH" &&` before commands. Unit run: `./node_modules/.bin/vitest run --exclude "**/*.sim.test.ts"` (~2 s); full run `./node_modules/.bin/vitest run` (~4 min, 10-minute timeout).
- Branch `unconfirmed-tiers` (created; spec committed).

## Review Focus

1. **Picking the same tier in the picker** (an "A?" set to A). Expected: this confirms them. Test: `setTier with the same level confirms` (Task 3).
2. **A match cancelled while still on court.** Expected: it doesn't count as their first match, so no card. Test: `in-progress and cancelled matches don't count` (Task 4).
3. **Winner-only nights (scores stored as 1–0) and no-score nights.** Expected: winner-only still gets a verdict; no-score gets the match line with no verdict. Test: `verdicts on winner-only and none` (Task 4).
4. **An unconfirmed player listed A or B when hard games are on.** Expected: never put into an all-A/B match, never counted as carrying or carried, and a relief match that would leave them waiting to the must-play line waits. Test: `unconfirmed players are left out of relief games` (Task 1).
5. **An unconfirmed D.** Expected: the same as a confirmed D for splits (0 points), but still shown as "D?" and still offered in the card. Test: `splitPoints` cases (Task 1) and `buildTierChecks` includes D (Task 4).

---

### Task 1: The flag and the halfway rule in matchmaking

**Files:**
- Modify: `src/types.ts` (`Player.tierUnconfirmed?: true`, doc comment: a guessed tier, counted halfway to D by matchmaking until the umpire keeps or changes it; missing means confirmed)
- Modify: `src/lib/hardGames.ts` (add `matchLevel`; use it for every tier read: the `level` maps in `carriesSinceHard` / `dCarriesSinceRelief`, the `carries` seeding, and `upperPick` / `midPick`)
- Modify: `src/lib/session.ts` (add `splitPoints`; switch every team-balance tier read to it; switch every hard-game / A-with-C tier read to `matchLevel`)
- Test: `src/lib/session.test.ts`, `src/lib/hardGames.test.ts`

**Interfaces:**
- Produces:
  - `matchLevel(p: Pick<Player, "level" | "tierUnconfirmed">): SkillLevel | undefined` (hardGames.ts), which returns `undefined` when unconfirmed, so the player is neither upper nor lower and no match holding them is "hard" or "D-free".
  - `splitPoints(p: Pick<Player, "level" | "tierUnconfirmed">): number` (session.ts), which returns `tierPointsOf(level)` when confirmed and `tierPointsOf(level) / 2` when unconfirmed (A 1.5, B 1, C 0.5, D 0).

Switch to `splitPoints`: `unevenPlayers` (build an id→player map rather than id→level), `pickBalancedFoursome` (sort and `skillGap`), `freshSplits`, `bestSplitGap`, the `points` helper in `pickFour`, `pickFillers`, and `handPickWarnings`'s uneven rule. Switch to `matchLevel`: `groupCost`'s `mixesAC`, and the `level` maps in `buildSuggestion`, `planQueue` (`staleHard`) and `courtSuggestions` (`hardPlanned`). In `upperPick` / `midPick`, a player is "left out" exactly when they're not a candidate: `!isUpper(matchLevel(p))` for upper, `!["A","B","C"].includes(matchLevel(p))` for mid. That predicate drives both the `mustPlay` block and `nearDue`. Leave `recomputePlayerStats` on `tierPointsOf(p.level)`.

- [ ] **Step 1: Write the failing tests**
  - `splitPoints counts an unconfirmed player halfway to D`: A→1.5, B→1, C→0.5, D→0 when `tierUnconfirmed: true`; A→3 … D→0 without it.
  - `an unconfirmed A who is really a D gets a fair split`: four players `A?`, B, B, C → `pickBalancedFoursome` pairs the `A?` with a B against B+C (points 3.5 v 3), not with the C.
  - In `hardGames.test.ts`, `unconfirmed players are left out of relief games`:
    - `isHardMatch` on a match with an unconfirmed B is false (via `matchLevel`).
    - `carriesSinceHard` gives an unconfirmed B no entry and doesn't count them as a carried C.
    - `hardGamePick` with 4 confirmed A/B due players plus an unconfirmed B who has waited `waitLimit − 1` → `null`.
- [ ] **Step 2: Run them to see them fail.** Run `./node_modules/.bin/vitest run src/lib/session.test.ts src/lib/hardGames.test.ts -t "unconfirmed|splitPoints"`. Expected: FAIL (not exported / wrong split).
- [ ] **Step 3: Implement** as listed under Files.
- [ ] **Step 4: Run the unit suite.** Expected: PASS, with no existing test changed (every existing player is confirmed).
- [ ] **Step 5: Commit** with message `feat: matchmaking counts an unconfirmed tier halfway to D and keeps it out of hard games`.

### Task 2: Proof on simulated rosters

**Files:**
- Modify: `src/lib/matchmaking.sim.test.ts`: new `describe("unconfirmed newcomers")`

**Interfaces:**
- Consumes: `splitPoints`, `buildSuggestion`, and the sim's seeded `rng`.

- [ ] **Step 1: Write the test** `a claimed A who plays like a D gets a first match within 2 tier points`. Over 200 seeded rosters of 11 confirmed players (random tiers A–D) plus one newcomer listed A whose true tier is D, with `skipped: 3` so the newcomer is in the first pick: build the first suggestion with the newcomer `tierUnconfirmed: true` and measure the true gap (newcomer counted as D = 0). Assert the worst gap is ≤ 2. In the same test, build it with the flag off and assert the worst gap there is ≥ 3, which proves the change matters.
- [ ] **Step 2: Run it** (this file alone, 10-minute timeout). Expected: PASS. If the worst gap is above 2, stop and report the distribution; don't change the bar.
- [ ] **Step 3: Run the full suite** (10-minute timeout). Expected: every existing assertion still passes.
- [ ] **Step 4: Commit** with message `test: unconfirmed overclaimers get a fair first match on simulated rosters`.

### Task 3: Set, clear and show the flag

**Files:**
- Modify: `src/lib/session.ts`: add `tierLabel` and `setTier`; use `tierLabel` in `buildSuggestion`'s `levels` (balance note) and `pickFillers`'s `tiers`
- Modify: `src/hooks/useSessionStore.ts`:
  - `addPlayer` / `addPlayers` set `tierUnconfirmed: true` on new players.
  - `setPlayerTier` uses `setTier`.
  - `updatePlayer` uses `setTier` when the level changed.
  - New `confirmTier(id)`, which is `setTier` with the player's current level and the toast `copy.toast.tierKept`.
  - The queue row view model's `level` becomes `tierLabel(p)`.
- Modify: `src/types.viewmodel.ts`: the queue row's `level` type widens from `SkillLevel` to `string` (if TypeScript needs it)
- Modify: `src/lib/copy.ts`: `toast.tierKept: "Tier kept"`
- Test: `src/lib/session.test.ts`

**Interfaces:**
- Produces:
  - `tierLabel(p: Pick<Player, "level" | "tierUnconfirmed">): string`, e.g. `"A"` or `"A?"`.
  - `setTier(players: Player[], id: string, level: SkillLevel): Player[]`, which sets the level and deletes `tierUnconfirmed` for that player only.
  - Store: `confirmTier(id: string): void`.

- [ ] **Step 1: Write the failing tests**
  - `tierLabel marks a guess`: `"A?"` vs `"A"`.
  - `setTier with the same level confirms`: on an unconfirmed B, `setTier(…, "B")` → level B, `"tierUnconfirmed" in p === false`, and other players untouched.
  - `setTier to another level confirms`: A? → C.
  - `balance notes show a guessed tier`: `buildSuggestion` on a roster with an unconfirmed A → `balanceNote` contains `"A?"`.
- [ ] **Step 2: Run them to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement** the helpers and the store wiring described under Files.
- [ ] **Step 4: Run** the unit suite, then `./node_modules/.bin/tsc -b`. Expected: PASS, no type errors.
- [ ] **Step 5: Commit** with message `feat: new players start with an unconfirmed tier, shown as "A?"; any tier change confirms it`.

### Task 4: The "check new players' tiers" card

**Files:**
- Modify: `src/types.ts`: `TierCheck`
- Modify: `src/lib/session.ts`: `buildTierChecks`
- Create: `src/components/TierCheckCard.tsx`, `TierCheckCard.module.css`, `TierCheckCard.test.tsx`
- Modify: `src/hooks/useSessionStore.ts`: Session view model gets `tierChecks`, built only for the umpire (`isOwner`), else `[]`, with `onKeep` → `confirmTier` and `onSetLevel` → `setPlayerTier`
- Modify: `src/components/tabs/SessionTab.tsx`: render the card when `!readOnly && tierChecks.length > 0`, above the queue
- Modify: `src/lib/copy.ts`: `tierCheck` block
- Test: `src/lib/session.test.ts`, `src/components/TierCheckCard.test.tsx`

**Interfaces:**
- Consumes: `tierLabel`, `confirmTier`, `setPlayerTier`, `gameValue`, `expectedValue`, and the `LevelPicker` component.
- Produces:
  - `TierCheck = { id: string; name: string; level: SkillLevel; matches: { partner: string; opponents: [string, string]; own: number; opp: number; verdict: "below" | "about" | "above" | null }[] }`
  - `buildTierChecks(players: Player[], matches: Match[]): TierCheck[]` returns unconfirmed players with at least one **completed** match, in roster order, each with their completed matches in play order. `verdict` = `gameValue(own, opp) − expectedValue(listed team tier points, listed opponent tier points)`: ≤ −0.15 → `"below"`, ≥ 0.15 → `"above"`, otherwise `"about"`. It's `null` when the match's `resultMode === "none"` or `counted === false`.
  - Copy: `tierCheck.title: "Check new players' tiers"`, `tierCheck.hint: "First match done. Keep the tier or change it."`, `tierCheck.keep: (tier: string) => \`Keep ${tier}\``, `tierCheck.verdict: { below: "Below what this tier predicts", about: "About what this tier predicts", above: "Above what this tier predicts" }`, `tierCheck.match: (partner: string, o1: string, o2: string, own: number, opp: number) => \`With ${partner} vs ${o1} & ${o2} · ${own}–${opp}\``.

- [ ] **Step 1: Write the failing tests** (`describe("buildTierChecks")`):
  - `lists an unconfirmed player after their first completed match`: one row, with partner, opponents and score.
  - `in-progress and cancelled matches don't count`: only an in-progress match → `[]`.
  - `confirmed players never appear`.
  - `verdicts on winner-only and none`: an unconfirmed A with a B partner losing 0–1 to B+B (winner-only) → `"below"`; the same with `resultMode: "none"` → `null`.
  - `an unconfirmed D is included`.
  - Component (`TierCheckCard.test.tsx`, renderText style as in `CourtCard.test.tsx`): `shows each player with their tier, match line, verdict and a Keep button`.
- [ ] **Step 2: Run them to see them fail.** Expected: FAIL.
- [ ] **Step 3: Implement** `buildTierChecks`, the card (a row per player: name + `tierLabel`, match lines with verdict, a `Keep {tier}` button and a `LevelPicker`; styled like the Session tab's `healthStrip`), and the store and tab wiring.
- [ ] **Step 4: Run** the unit suite, `npm run lint` and `npm run build`. Expected: all pass.
- [ ] **Step 5: Commit** with message `feat: Session tab asks the umpire to confirm a new player's tier after their first match`.

### Task 5: Verify in the browser

- [ ] **Step 1:** `preview_start {name: "dev"}`, then in a local session add 8 confirmed-style players and confirm them, and add one newcomer listed A (unconfirmed). Check that the queue row reads "Tier A?" and the court card's balance note shows "A?".
- [ ] **Step 2:** Play the newcomer's first match (winner-only), and check that the card appears with their match line and a verdict. Press "Keep A", which should confirm them: the card disappears and the label becomes "A". Repeat with a second newcomer, using the picker to change the tier.
- [ ] **Step 3:** Run the full suite, `npm run lint` and `npm run build` one last time. Expected: all pass; then take a screenshot of the card.
