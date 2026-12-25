# UI Redesign (evolve the current look) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every SmashMatch screen faster to scan and safer to tap on a phone, for host, umpire and watching players, without changing the look's palette or the store/sync logic.

**Architecture:** Shared control classes (`sm-btn`, `sm-panel`, `sm-chip`, `sm-sheet`) live in `src/styles/organic.css` and are used from components next to their CSS Modules. Components keep rendering view models; the only new data is passed through `App` from `store.remote` / `store.manage`. Copy changes go through `src/lib/copy.ts`.

**Tech Stack:** React 18, TypeScript, Vite, CSS Modules, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-25-ui-redesign-design.md`

## Global Constraints
- Do not touch `src/hooks/useLiveSync.ts`, `src/lib/firebaseSync.ts`, `database.rules.json`, matchmaking logic, or `src/lib/shareCard.ts`.
- `src/hooks/useSessionStore.ts` changes only if a screen truly needs new data (none planned).
- Copy: plain, short sentences that say why; sentence case; "match" not "game"; "umpire" for whoever edits.
- Every control stays ≥ 44px tall; inputs stay 16px (iOS zoom).
- Never type the umpire PIN into the live site; use `dev:emulator` (port 5174) for gate/umpire/viewer checks.
- Component tests change only where markup or copy intentionally changed.

## Review Focus
1. Long names (e.g. 14-char names, two per team) on a 360px court card / scorekeeper half: must ellipsize, never push the +1 or Start button off screen.
2. A sheet taller than the viewport (wizard step 2 with 20+ roster chips, edit match with 16 players): body scrolls, footer stays visible.
3. Keyboard open on iOS over a bottom sheet (wizard name field, PIN): field must stay visible; bottom sheet uses `max-height: 100dvh`-based sizing.
4. Viewer with no name picked vs picked, and session ended: header tag and "you" card render without the removed banner.
5. Desktop ≥ 1024px with 1 court and with 4 courts: two-column Session layout must not leave an empty column or squash cards.

---

### Task 1: Foundation — shared classes, sheets, toast, nav

**Files:** Modify `src/styles/organic.css`, `src/styles/theme.css`, `src/index.css`, `src/components/Toast.module.css`, `src/components/BottomNav.module.css`, `src/App.module.css`.

**Produces:** global classes `sm-btn` + modifiers `sm-btn--primary | --secondary | --ghost | --danger | --sm | --block`; `sm-panel`, `sm-panel-title`, `sm-chip`; `sm-backdrop` + `sm-sheet` (+ `sm-sheet-head`, `sm-sheet-body`, `sm-sheet-foot`): bottom-anchored full-width sheet below 640px, centered 440px card at ≥ 640px, `max-height: min(92dvh, 760px)`, body scrolls, foot pinned. Tokens `--sm-radius-card: 20px`, `--sm-maxw: 1100px`.

- [ ] Add classes and tokens; toast moves to `bottom: calc(84px + env(safe-area-inset-bottom))`, single line with ellipsis-free wrapping at max 90vw; nav inner max-width 560px.
- [ ] `npx tsc -b && npx vitest run` — unchanged pass count.
- [ ] Commit `style: shared buttons, panels, sheets; toast above the nav`.

### Task 2: Dialogs as sheets — Confirm, EditMatch, Wizard, Scorekeeper, Share

**Files:** Modify the five modal `.tsx` + `.module.css` in `src/components/modals/`; `src/App.tsx` (wizard finish → Session tab); `src/lib/copy.ts` (`setup.consequence`).

- [ ] Each modal's backdrop/dialog uses `sm-backdrop`/`sm-sheet`; footers in `sm-sheet-foot`.
- [ ] Scorekeeper: each team half becomes one `<button>` (label, names, big score, "+1" hint) calling `addT1`/`addT2`; the typed-score `<input>` stays, beside it, labelled as today (`copy.scorekeeper.scoreFor`). "Match over" uses a status style. Serve block keeps a min-height so the footer doesn't jump.
- [ ] Wizard: in `App`, pass `finish={() => { store.setup.finish(); store.tabs.setActiveTab("session"); }}`. `copy.setup.consequence(n)` → present tense: `Starts fresh. The last session (${n} matches) is saved to history. Close this to go back to it.` (0 matches: `Starts fresh. Close this to go back to the last session.`).
- [ ] Update tests that assert old copy (`ScorekeeperSheet.test.tsx`, `dialogs.a11y.test.tsx` if selectors change). Run `npx vitest run src/components`.
- [ ] Commit `feat(ui): dialogs open as bottom sheets; bigger +1 targets`.

### Task 3: Header and viewer identity

**Files:** `src/components/Header.tsx/.module.css`, `src/App.tsx`, `src/App.module.css`, `src/lib/copy.ts` (`header.live`, `header.umpire`, `header.watching`), `src/components/tabs/SessionTab.tsx` ("you" card).

**Interfaces:** `Header` gains `mode: "host" | "hostLive" | "umpire" | "watching"`; App computes it from `remote.isRemoteMode`, `remote.role`, `store.manage.shareEnabled`.

- [ ] Test (new `src/components/Header.test.tsx`): renders "Watching" for `mode="watching"`, "Umpire" for `umpire`, "Live" for `hostLive`, no tag for `host`.
- [ ] Implement; remove the `readOnlyBanner` in App (keep `copy.banner.viewOnly` used as the tag's `title`/aria description so the meaning isn't lost). Header inner width = main column width.
- [ ] SessionTab: the "Who are you?" status renders in a highlighted card.
- [ ] Commit `feat(ui): header shows Live / Umpire / Watching`.

### Task 4: Session tab and court card

**Files:** `src/components/CourtCard.tsx/.module.css`, `src/components/tabs/SessionTab.tsx/.module.css`, `TierCheckCard.module.css`, `ScoresToAddCard.module.css`, `src/lib/copy.ts`.

- [ ] Court card: single head row (number badge, name, closes-at, state badge, pause/resume as small `sm-btn--ghost` in head when `onTogglePause` and not readOnly). Remove the "Court is open" line when a suggestion or the need-more note is shown (the badge says Available). Tighter body padding. Keep all existing button labels.
- [ ] Session: replace the "Live session" h1 hero with a compact stats strip (keep an `h1` for a11y, visually smaller). Queue rows: initials in body font; tighter rows. ≥ 1024px: grid `courts | side column (planned, scores to add, tier check, queue)`, results & fewest-matches below.
- [ ] Update `CourtCard.test.tsx` / `SessionTab.test.tsx` only where they assert removed text.
- [ ] Commit `feat(ui): compact court cards and queue; two columns on desktop`.

### Task 5: Matches and Rankings

**Files:** `src/components/tabs/MatchesTab.tsx/.module.css`, `RankingsTab.tsx/.module.css`, tests.

- [ ] Matches: completed rows show "Edit" only (delete stays in the scorekeeper via "Delete instead"); the live row keeps "Cancel match" as a ghost button. Test in `MatchesTab.test.tsx`: no "Delete match" button on a completed row; "Edit score" calls `onEdit`.
- [ ] Rankings: one-line collapsed row (rank/medal, avatar, name + tier, record `3–0`, W/L dots, score); stats line in body font; expanded details unchanged.
- [ ] Commit `feat(ui): quieter match list; compact ranking rows`.

### Task 6: Manage

**Files:** `src/components/tabs/ManageTab.tsx/.module.css`, `PlayerAddForm.module.css`, `LevelPicker.module.css`, tests.

- [ ] Order: Live sharing (when `shareEnabled`) → Roster → Partner requests → Courts & rules → Session. Remove the separate "Add a walk-in player" panel. Roster actions on one row (wrap allowed). Session panel: New session (secondary), End & see results (secondary), a divider, Erase results & restart (`sm-btn--danger` outlined).
- [ ] Update `ManageTab.test.tsx` / `ManageTab.addPlayer.test.tsx` to open the roster's "+ Add player" first.
- [ ] Commit `feat(ui): Manage puts sharing first, one add-player form`.

### Task 7: Join gate and review

**Files:** `src/components/RemoteGate.tsx/.module.css`, `ReviewScreen.tsx/.module.css`, `src/lib/copy.ts` (`gate.pinTitle`, `gate.pinBody`), tests.

- [ ] Test in `RemoteGate.test.tsx`: on the PIN step, title is `copy.gate.pinTitle`; typing 6 digits and pressing Enter calls `submitPin`.
- [ ] Gate: app mark above the title; PIN step in a `<form onSubmit>`; `pinTitle: "Enter the umpire PIN"`, `pinBody: "Ask the umpire running the night. It lets you enter scores."`.
- [ ] Review: app background, podium for medals 1–3, rows styled like Rankings, unranked rank shows "–".
- [ ] Commit `feat(ui): clearer PIN step; review matches the app`.

### Task 8: Verify

- [ ] Phone (375×812) and desktop (1280×800) screenshots of every screen on `dev` and `dev:emulator` (host, umpire, viewer).
- [ ] `npx tsc -b`, `npx eslint src`, `npm run build`, `npx vitest run` all clean.
- [ ] Final commit with per-screen summary.
