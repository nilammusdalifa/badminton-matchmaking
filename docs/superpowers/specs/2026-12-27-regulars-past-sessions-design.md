# Regulars, past sessions, confirm tiers (phases 1–4)

2026-12-27. Branch `claude/regulars-past-sessions`, from main `a2ce5e2`. Phases 5 (Google account) and 6 (one cohost
with a PIN, database rules) are not built; this note covers what phases 1–4 do and why.

## What changed for the organizer

- **Regulars.** The people who come every week are kept on the phone. Setup step 2 opens with "Who's coming
  tonight?": big tappable chips, most recent first, with search and a count. A regular with a confirmed tier joins
  confirmed; anyone new joins as a guess ("A?") and is saved as a regular. A name typed or pasted that matches a regular
  (case and extra spaces ignored) is that regular, and the app says so. Manage has the same picker under
  "+ Add player", and a Regulars screen (rename, change tier, merge two entries for one person, archive, delete).
- **Confirm tiers.** A card at the top of the Session tab lists every checked-in player whose tier is a guess, with
  A B C D; one tap confirms (even on the tier already shown), "Confirm all as listed" keeps them all. It never
  blocks a match. After a player's first finished match the existing tier check card takes over; nobody is in both.
- **Past sessions.** "+ New session" and "Erase results & restart" keep the night first. Manage > Past sessions
  lists them (date, name, players, matches, winner); opening one shows final rankings and every match, read-only,
  with Copy link and Delete (asks first).
- **A new link for every new session.** The old night keeps its link and shows its final result there. After a
  new session starts, "New link for tonight" (with a copy button) is shown at the top of the Session tab.
- **Backup.** Manage > Backup: "Save a backup" (one JSON file, share sheet or download) and "Restore from backup"
  (checked, previewed, then merged without duplicates).

## Where things are kept

| Data | Where | Sent to Firebase? |
| --- | --- | --- |
| The live night (`PersistedState`) | `smashmatch.v1` | yes, `sessions/{id}/data` |
| The link and PIN | `smashmatch.identity.v1` (and the link also inside `smashmatch.v1`, see below) | PIN and owner to their own paths only |
| Regulars and past sessions | `smashmatch.library.v1` (own key, `version: 1`) | **never** |
| Final copies of old nights waiting to be sent | `smashmatch.outbox.v1` | yes, to the old link, once |
| Last synced copy of the current link | `smashmatch.sync.v1` | no |

`history` (the old summary list) is no longer written to a live session or merged between devices. On the first run
its entries become "summary only" past sessions. It stays in the local save only until the library has really been
saved once, so a full phone can't lose it.

### The library (`src/lib/library.ts`)

Every item has `id`, `updatedAt` and `deletedAt` (a delete keeps the item and marks it), so phase 5 can merge two
copies. `mergeLibraries` takes the newest change per id; at the same instant a delete wins, otherwise the second
argument (the copy being saved) wins. Derived fields (`nightsPlayed`, `lastPlayedAt`) are counted again from the saved
nights and never stamped as a change, so they can't outrank another phone's edit.

Reads never throw and never write. A library that can't be read is copied under another key
(`smashmatch.library.v1.unreadable.<fingerprint>`) before anything is saved; if that copy can't be made, saving is
blocked and the unreadable one is left alone. A library with `version` above ours is left exactly as it is
(read-only, the app says so). An item that doesn't look right is kept in `rejected` and written back untouched.
A save merges with what is on disk first (another tab may have added to it) and reports `full`, `blocked` or
`unavailable`; the change then stays in memory (so a backup still has it) and the banner says what to do.

### Regular ↔ player

`Regular.id` is the `Player.id` in every session they join, so matches from different nights point to the same
person. People already on the phone keep their existing ids when they become regulars. A session action updates the
regular only in the direction it happens: confirm / change tier, rename, host, counted in rankings. Saving other edits
on the same tier does not confirm it, for the regular either. Merging two regulars rewrites their past sessions; it is
refused when they played in the same match (one person can't face themselves) and when the one removed is on
tonight's roster.

## The id switch (phase 4)

The risky part. A night is saved on the phone and sent to its link; starting a new session must move to a new link
without a single byte of the new night reaching the old link or the other way round.

1. **While the wizard is open nothing about the new night is saved or sent.** The roster the wizard builds lives in
   the same fields as before, but `nightState()` makes the phone save and send the night that was put away
   (`setupBackup`). Closing the wizard puts it back. A reload mid-wizard reads the saved old night with its old link. A
   snapshot arriving from the old link while the wizard is open goes into `setupBackup`, not into the draft.
2. **Start** (`finishSetup`), in this order and synchronously: build the night's final copy (ended, as "End &
   see results" ends it); keep it in Past sessions; queue it in the outbox with the base and rev this phone last knew
   for the old link; choose the new link id; save identity; switch state. Then the outbox is sent.
3. **The sync hook resets for the new link** (`useLiveSync`): the last synced copy and rev (from that link's own saved
   sync meta, normally none), the save queue, the save in flight and hydration are all cleared, and an `epoch` goes
   up. A save or snapshot that was on its way for the old link finds the epoch has moved on and does nothing.
   `sendLatest(copy, linkId)` ignores a copy made for another link. The new link is read from the server before
   anything is sent to it.
4. **The outbox** (`smashmatch.outbox.v1`) keeps each old night's final copy until Firebase accepts it, and a copy
   stops waiting only after a read from the server says the night is ended (a save that finds nothing to change can
   answer "ok" before an earlier attempt has landed). It is tried on start, on `online`, and every 30 seconds. A save
   is a merge on top of whatever another phone did meanwhile, so an umpire's phone still on the old link loses nothing.
   If the phone can't store the copy, it is held in memory and still sent.
5. **Two tabs of the app on one phone.** The phone's save carries its link (`sessionId` inside `smashmatch.v1`, never
   sent), so link and night always agree. A tab that sees a save for another link freezes (saves and sends nothing)
   and reloads.
6. **Erase results & restart** saves a copy first when at least one match was finished (the dialog says so), keeps the
   same link, clears "Kept open for 1 more match" and an ended night. That copy is marked `linkMoved`: its link now
   shows later results, so Copy link is not offered for it.

Not saved to Past sessions: a night with no finished match (nothing to keep). The old link still gets its ended copy.

## Tests

| Area | Where |
| --- | --- |
| Storage, merge, regulars, merge of two regulars | `library.test.ts`, `libraryImport.test.ts`, `pastSession.test.ts` |
| First run, bad data, full phone, backup and restore | `useSessionStore.library.test.tsx` |
| Regulars, tier changes reaching the regular, picker, Regulars screen | `useSessionStore.regulars.test.tsx` |
| Confirm tiers (both cards, never both) | `useSessionStore.confirmTiers.test.tsx`, `ConfirmTiersCard.test.tsx` |
| Id switch: wizard closed halfway, reload mid-wizard, offline, late updates from the old link, erase, past sessions | `useSessionStore.pastSessions.test.tsx`, `useLiveSync.link.test.tsx`, `sessionSwitch.test.ts` |
| Nothing private in `sessions/{id}/data` | `useSessionStore.private.test.tsx` |
| Firebase emulator, two phones, offline, wizard closed, reload | `firebase.sessionSwitch.emulator.test.ts`, `useSessionStore.emulator.test.tsx` (real app code) |

The emulator tests run with `EMULATOR_TESTS=1` and `npm run emulators` (Java 21 on the PATH). The rules are
unchanged in phases 1–4.

## Left for phases 5 and 6, and things to decide

- Phase 5 will need the library's per-item merge to become field-level if two phones may edit the same regular at
  once (today the newest whole item wins).
- `nightsPlayed` counts saved nights where the person finished a match; an old phone with no saved nights shows 0.
- A summary-only past session has no link and no matches (the old history never kept them).
- Storage full at the switch: the night is kept in memory and in "Save a backup", and the banner says so; it is not
  on disk until space is freed.
