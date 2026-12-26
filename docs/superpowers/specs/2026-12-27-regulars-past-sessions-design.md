# Regulars, past sessions, confirm tiers, account (phases 1–5)

2026-12-27. Branch `claude/regulars-past-sessions`, from main `a2ce5e2`. Phase 6 (one cohost with a PIN) is not built.
Phases 1–4 are on the phone only; phase 5 (at the end of this note) saves the same data to the owner's Google account.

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

## Left for phase 6, and things to decide

- The library's merge takes the newest whole item (a regular or a past session). If two phones edit the same regular at
  the same time, one edit is lost; a field-level merge would fix that.
- `nightsPlayed` counts saved nights where the person finished a match; an old phone with no saved nights shows 0.
- A summary-only past session has no link and no matches (the old history never kept them).
- Storage full at the switch: the night is kept in memory and in "Save a backup", and the banner says so; it is not
  on disk until space is freed.

## Phase 5: the owner's account

Without signing in nothing changes: phases 1–4 work and save on the phone. Signing in is for the owner's phone only
(not for someone watching or scoring a link) and sits in Manage > Account.

### Signing in

`startGoogleSignIn` links Google to the phone's existing anonymous sign-in (`linkWithPopup`), so the user id stays the
same and the live links this phone already started stay its own. The token is refreshed right after, because the
database rules read "signed in with Google" from it. If that Google account already belongs to another sign-in (the owner's
other phone), nothing changes until the person agrees: the dialog says this phone will switch to the account, and when a
night is going it warns that the live link will change. Agreeing signs in to the existing account
(`signInWithCredential`) and moves tonight to a new link (`rekeyLiveLink`), because the old link belongs to the old
user and can no longer be written. Signing out asks what to do with the data on the phone (keep it, or remove it), signs the
phone in again as a fresh anonymous user so the app keeps working, and moves tonight to a new link for the same reason.

### What is stored

```
userGroups/{uid}            -> "g…"  (write-once pointer; readable only by that user)
groups/{groupId}/ownerUid   -> uid   (write-once; the owner must be signed in with Google)
groups/{groupId}/regulars/{id}   -> a Regular (as in the library)
groups/{groupId}/sessions/{id}   -> a PastSession
sessions/{link}/groupId     -> "g…"  (write-once, by the link's owner; nobody can read it)
```

Only the owner can read or write a group; a player, another Google user, an anonymous phone, or someone with a link
can't. The owner can't hand the group over or make a group for another user. An item is only overwritten by one with
the same or a newer `updatedAt`, so a phone that was offline can't undo a newer change; the owner can delete an item or
the whole group. No email or PIN is stored in the group, and nothing in it is reachable from `sessions/{id}/data`.
The rules only add nodes: every line that was there before is unchanged (the diff is additions only).

### Keeping both sides the same

The phone always keeps a full copy and works offline. After every change on either side `reconcile` runs: it merges the
account's copy into the phone's (newest change per item, a delete stays deleted), makes one person of two entries with the
same name (the one entered first, or the one playing tonight, is kept; the other is merged into it, in the past sessions
too; every phone makes the same choice, so they converge), drops what was deleted more than 30 days ago, and works out
what the account lacks. It is idempotent: run on its own result it finds nothing more to do. Derived numbers
(`nightsPlayed`, `lastPlayedAt`) are never sent as changes. An upload is one write at a time; offline, Firebase holds it and
the status says "Waiting for internet"; after the app is closed it is simply worked out again from the two copies.
Status: "Only on this phone" (not signed in, or cut off), "Waiting for internet" (signed in, not yet in step), "Saved to
your account".

The first sign-in with data on both phones is the same merge. Ids can't clash (they are random) and the same
person entered on both phones under different ids is one person afterwards.

### Recently deleted, delete all, being cut off

A deleted regular or past session is kept, marked deleted, for 30 days: Manage > Recently deleted lists it with the days
left and "Bring back" (refused if someone else has taken the name since). A person merged into another is not listed (they
weren't removed). After 30 days it is dropped from the phone, the disk and the account.
"Delete all saved data" asks first, deletes the group and the pointer, and empties this phone's library. Another phone of
the same account notices that the group is gone, keeps its own copy, says so, and does not start saving again until the
owner chooses "Save this phone's data to your account again" (otherwise it would put the deleted data straight back).

### Tests

| Area | Where |
| --- | --- |
| Merge, one person once, 30 days, what to send, convergence of two phones | `accountSync.test.ts` |
| Sign-in, sign-out, delete all, cut off, status, waiting | `useAccount.test.tsx` |
| Recently deleted | `useSessionStore.deleted.test.tsx` |
| Rules: who can read and write, stale writes, write-once, two phones, first sign-in with data on both, offline edits, deletes | `firebase.account.emulator.test.ts` (mutation-checked: weakening any of four rules fails a test) |
| The real app signed in on the emulator: first sync, merge with the other phone, offline, delete and bring back, delete all, sign out | `useSessionStore.account.emulator.test.tsx` |
| Existing rules unchanged | `scripts/check-database-rules.py` (ALL PASS on the new rules), the phase 4 emulator tests (also pass on the new rules) |

The emulator tests take `EMULATOR_DB_PORT` / `EMULATOR_AUTH_PORT` (default 9000 / 9099).

### Limits and things to decide

- Google sign-in goes by **redirect**, not pop-up: the page goes to Google and comes back, and the answer is read once on
  return (`finishGoogleRedirect`). The dashboard that shares this Firebase project found that phones lose a pop-up's
  sign-in state, and that the auth domain must be the site's own domain, so this app does the same: `public/_redirects`
  serves `/__/auth/*` and `/__/firebase/*` from the site, and the Netlify variable `VITE_FIREBASE_AUTH_DOMAIN` must be the
  site's domain (`gobadmin.netlify.app`). Without that, Google sign-in fails on phones with "missing initial state".
- Before it works for real: the app's domain in Firebase's authorized domains, `https://gobadmin.netlify.app/__/auth/handler`
  as an authorized redirect URI on the project's web OAuth client (Google Cloud console), `VITE_FIREBASE_AUTH_DOMAIN` set on
  Netlify, and the rules deployed. Nothing is deployed from this branch.
- Same Firebase project as the dashboard (`smash-match-80a09`). The dashboard uses Firestore (`sessions`, `venues`), the
  app the Realtime Database, so `database.rules.json` doesn't touch the dashboard's data; but a deploy replaces the whole
  Realtime Database rule set, so compare it with the rules shown in the console first. If the owner already signed in to
  the dashboard with Google, that Google account already exists in the project: the app's first sign-in then takes the
  "use the account you already have" path (switch, and tonight moves to a new link) instead of linking.
- How the two apps' Firebase logic fits (read from `gobadmin-dashboard`, not changed): the dashboard uses Firestore
  (`books/{uid}`, `allowedUsers/{uid}`) and Google sign-in by redirect, no Realtime Database, and its `firebase.json` has no
  `database` key, so a rules deploy from either repo can't touch the other's data. Both key things on the same Firebase user:
  a Google account is one user id in the project whichever site it signs in on, so the dashboard's `allowedUsers/{uid}`
  and this app's `userGroups/{uid}` belong to the same person, in different databases. The dashboard's rules need a
  non-anonymous user (`sign_in_provider != 'anonymous'`); this app's account rules need `google.com`; a Google sign-in meets both.
  Each site keeps its own sign-in (a separate origin), so signing out of one doesn't sign out of the other. Because the
  owner already has a Google user from the dashboard, the app's first sign-in always takes the "use the account you
  already have" path. Any Google user can make a group for themselves here (only their own data); an allow-list like the
  dashboard's is possible if you want one.
- Checked from the live site on 2026-12-27: Google sign-in is enabled for the project; the authorized domains are
  `localhost`, the two Firebase hosts and `gobadmin-dashboard.netlify.app`. The app's own domain `gobadmin.netlify.app` is
  not on the list, so Google's pop-up is refused there until it is added.
- Two nights that happen to share a name and the same date are two nights (they have different ids); only people are joined by name.
