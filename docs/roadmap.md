# GoBadmin roadmap

Written 1 January 2027, from `main` at `7cd83c0`. Build one step at a time, with a real night between each, so a problem is easy to trace.

| Step | What the organizer gets | Size | Status |
| --- | --- | --- | --- |
| 0. Check on real phones | TC-61 (Google sign-in and the permanent host on two phones), TC-67 (the screen stays on while scoring), then one real night | No code | To do |
| 1. Split costs | Enter the costs, see each person's share, tick who paid, send it to WhatsApp | Medium | Ready to release, see below |
| 2. Open with no signal | The app opens even after a reload at a court with weak signal | Small | Idea |
| 3. Sign-up list | Paste the WhatsApp list, set a limit, and the rest go on a waiting list | Medium | Idea |
| 4. Indonesian | A language switch for the organizer and the players | Medium | Idea |
| 5. Monthly rankings | "Best of the month" from the saved nights | Medium | After 4 or more saved nights |

## Step 1: Split costs

- Design: `docs/superpowers/specs/2027-01-01-split-costs-design.md`
- Plan: `docs/superpowers/plans/2027-01-01-split-costs.md`

## Notes for the later steps

Each step gets its own design and plan when it is next.

- **2. Open with no signal.** There is no service worker today, so a reload without a connection may not load. The work is caching the app's own files. Two things must hold: a new release still reaches every phone, and live scores are never served from the cache.
- **3. Sign-up list.** Start with pasting, not a public sign-up page: a page would let anyone with the link write to the database. Today each pasted line is used as typed, so "1. Budi" would not match the regular Budi. Remove list numbers first, then add a limit and a waiting list.
- **4. Indonesian.** All text is already in `src/lib/copy.ts`. Dates are in `src/lib/locale.ts` (`en-GB`). The WhatsApp messages need translating too.
- **5. Monthly rankings.** Past sessions already hold every match. Decide first how many nights someone must play to be ranked.

## Not planned

Chat, payments inside the app, tournaments, an LLM for ratings, and a "your turn" sound (phones often block sound when the screen is off).

Tier suggestions from several saved nights are on hold. Build them only if matches often feel uneven after 3 to 5 real nights.
