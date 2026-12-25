# UI redesign: evolve the current look — design

## Why
SmashMatch is used on a phone at the side of a court. Three people use it: the **host** running the
night (often holding a racket), a remote **umpire** who joins with a PIN to enter scores, and **players**
who join to watch. A walkthrough at 375×812 and 1280×800 (findings in the side-session notes,
`ui-redesign-walkthrough.md`) found the app slow to scan and easy to mis-tap: one court per screen,
dialogs that move under the thumb, red delete buttons on every match, live sharing buried at the bottom
of Manage, and a viewer experience built around what players *can't* do.

## Goals
1. More on one screen: all courts and the start of the queue with little scrolling.
2. Nothing moves under the thumb: on a phone, dialogs are bottom sheets with actions pinned at the bottom.
3. The main action is big; risky actions are out of the way.
4. Everyone sees who they are on this screen: host (Live), Umpire, or Watching.
5. One set of buttons, panels, chips and type sizes.

## Non-goals / anti-goals
- No new palette, no new brand, no light theme. The dark Organic look and Caprasimo headings stay.
- No change to the sync code (`useLiveSync`, `firebaseSync`), `database.rules.json`, or matchmaking logic.
- The GoBadmin share image (`shareCard.ts`, the card in `ShareRankingsModal`) keeps its own look.
- "Umpire" stays the word for whoever edits (house style in `copy.ts`).
- Failure even if it works: a host can no longer find a control they used last week.

## Approaches
- **A. Evolve the current look (picked).** Same tokens and type; fix layout, density and interaction;
  replace per-module button/panel styles with shared classes. Familiar to weekly users; few test changes.
- B. New visual language (lighter, high-contrast for bright halls). Bigger, riskier, changes the brand.
- (Dropped) A + optional light theme toggle: scope creep for this pass.

## Design, per screen
- **Foundation** (`organic.css`, `theme.css`, `index.css`): shared `.sm-btn` variants (primary,
  secondary, ghost, danger, sizes), `.sm-panel`, `.sm-chip`, `.sm-sheet` (bottom sheet on phone, centered
  card ≥ 640px, pinned footer, max-height with inner scroll). Mono only for scores and timers. Toast sits
  above the bottom nav instead of over the header.
- **Header**: compact one-line brand + session line; a status tag: "Live" (host, when sharing is on),
  "Umpire", or "Watching". Content width matches the main column on desktop. Data comes from
  `store.remote` and `store.manage.shareEnabled` via `App`; no store change.
- **Bottom nav**: capped width on desktop, centered.
- **Session**: no "Live session" hero; counts move into a compact strip. Court cards: one head row
  (court number, name, state), no duplicate "Court is open", pause becomes a small secondary button in
  the head. Queue rows: tighter, sans-serif initials. Desktop ≥ 1024px: courts left, queue right.
- **Scorekeeper**: each team half is one big +1 button (name, score, "+1"); score is still editable by
  typing. "Match over" is a status line, not a button look. Serve area keeps a fixed height.
- **Edit match, confirm, wizard, share**: bottom sheets on phone. Wizard: after "Start session" go to the
  Session tab. Wizard review copy no longer says the old session "was cleared" in past tense.
- **Matches**: rows are compact; tap "Edit" to open the scorekeeper, where "Delete instead" already
  lives. No red delete on the list. The live match keeps "Cancel match" as a quiet button.
- **Rankings**: one compact line per player (rank/medal, avatar, name + tier, record, W/L dots, score);
  tap to expand details as today.
- **Manage**: order is Live sharing → Roster → Partner requests → Courts & rules → Session. The second
  walk-in form is removed (the roster's "+ Add player" stays). On-court roster actions fit one row.
  "Erase results & restart" is an outlined danger button, separated from the others.
- **Join gate**: app mark on the card; PIN step has its own title and a hint ("Ask the umpire running
  the night for the PIN."); Enter submits (a form).
- **Viewer**: "View only" banner removed (the header says "Watching"). "Who are you?" shows the status
  as a highlighted card.
- **Review**: same background as the app, podium for the top 3, rows match Rankings, unranked rows show
  "–" instead of an empty rank.

## Left to the builder
Exact spacing values, icon choices, and wording within the house style. Component tests change only
where markup or copy intentionally changed.

## As built (changes from the design above)
- **Scorekeeper**: the +1 is a 76px button under the typed score, not the whole half as one
  button (an input can't sit inside a button).
- **Manage**: the roster stays first (an earlier, tested decision: walk-ins happen all night).
  Sharing moved up anyway: a "Copy live link" button beside the Manage title, and the Live
  sharing panel (link + PIN) right after the roster.
- **Matches**: winner-only and no-score matches keep a quiet Delete on the row, since they
  have no score sheet to delete from.
- **Session**: the tier check shows two players and "Show N more players", so a night with
  many new players doesn't push the queue off the screen.
- **Copy**: on-court roster buttons read "Rest after" / "Leave after" (they sit beside
  "On court"); the court note reads "Some players here are in the match after next".
