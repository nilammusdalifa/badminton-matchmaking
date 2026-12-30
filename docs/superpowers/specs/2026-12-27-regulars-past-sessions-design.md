# Regulars, past sessions, confirm tiers, account, cohost (phases 1–6)

2026-12-27. Branch `claude/regulars-past-sessions`, from main `a2ce5e2`. Phases 1–4 are on the phone only; phase 5 saves the same
data to the owner's Google account; phase 6 (the last section) adds one cohost with a PIN.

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

## Phase 6: one host with a PIN (called "cohost" in the code)

On screen the role is called **Host** (the owner's helper); in the code, tests and this note's rules text it is still `cohost`, to keep it
apart from a *player* marked as host on standby, which the app has always called a host.

### Roles

| Who | How they get in | Can do |
| --- | --- | --- |
| Owner | Google sign-in (phase 5) | everything |
| Cohost (one at a time) | the group's 6-digit PIN, once; the seat is tied to their anonymous user | everything except: change the PIN, remove the cohost, delete saved data, sign in or out of the account |
| Player | the live link | watch only |
| An old link's umpire | that link's own PIN (links made before groups) | what they could do before |

The join screen reads "Watch" and "Cohost · PIN needed". For a link made by a group the PIN is the group's; for an older link (no
group on it) the same button asks for that link's own PIN, as before. There is no separate umpire role for new nights.

### The PIN and the seat

`groups/{id}/pin` (6 digits, made when the group is, readable by the owner only), `groups/{id}/cohostUid` (anyone signed in can read
whether it is taken, which is how "This session already has a cohost." is told), and `groups/{id}/claim/{attempts,tries}`, the
same try counting a session has: 5 tries per phone, 20 per group, then 10 minutes. Taking the seat is one write that the rules
allow only while the seat is empty, only for the writer's own uid, and only when the PIN that phone just counted as its guess is
the group's PIN. The owner empties the seat and writes a new PIN in one update (`removeCohost`): from that write on the rules refuse
every write of the old cohost, on live nights too, because every write of a group's night is checked against the seat as it is now.
A cohost with a new phone or a cleared browser has a new anonymous user, so the owner removes the old seat and they take it again
with the new PIN. Nights made by a group carry no PIN of their own (`pushSessionOwnership` doesn't write one), so an old app can't
claim the old way on them.

### One current session

`groups/{id}/currentSessionId` is the night both phones are on. Owner and cohost run it from their own phones in the same way (both
are "host" phones of that link, so the existing merge keeps both phones' edits). Starting a new session first makes the new night
current with one transaction that succeeds only if the current one is still the one this phone is on (`claimCurrentSession`); when both
start at once exactly one wins, and the other phone follows the winner and says so. The old night is saved to Past sessions under an
id made from its link (so both phones saving it keep one) and a final copy goes to its link. Starting needs a connection (two phones
starting without one could end on nights of their own); it says so. A phone that finds the group's current session is not the one it is
on (the other phone started a night while it was closed) saves its own night the same way and takes the new one.
A phone that has no night of its own in a group (a cohost's first time) only takes what is on the link: it never sends an empty night
(`adoptOnly`). The group's regulars and past sessions sync to both phones through the phase 5 mechanism.

### Rules summary (what phase 6 adds, and what changes from phase 5)

- Group parts have their own read rules instead of one rule for the whole group: owner and cohost read regulars, past sessions
  and the current session; only the owner reads the PIN; anyone signed in reads who holds the seat. Writing the PIN, emptying the seat
  and deleting the group are the owner's alone, and the owner must be signed in with Google.
- `sessions/{id}/data` can also be written by the owner and the cohost of the group named in `sessions/{id}/groupId`. The rest of that
  rule is unchanged, so links with no group work as before.
- `sessions/{id}/groupId` is now readable by anyone signed in (it was unreadable in phase 5): the PIN screen reads it to know whose PIN
  to ask for. It is still written once, by the link's owner, and knowing it gives no access.
- Nothing else is loosened. The existing rules script and the earlier emulator tests pass on the new rules.

### Every use of the old `isOwner`

Every use (about sixty, in the store and the Manage screen) meant "this phone runs the night itself". They are now `canSetup` (the owner's and the cohost's phones, and not a phone
whose seat was just taken away), and the three things only the owner may do use `canManageAccess`:

| Where | Needs |
| --- | --- |
| Courts, add/remove, closing times, plan lock, hard-match settings, points to | `canSetup` |
| Roster: add, edit, remove, rest, check in, host and rankings flags | `canSetup` |
| Tiers: confirm, change, watch, "Confirm tiers" card | `canSetup` |
| Start a new session, end the session, erase results | `canSetup` |
| Regulars, past sessions, recently deleted, backup | `canSetup` |
| Rankings edit controls, partner requests, "Next match" etc. | `canSetup` |
| Account panel (sign in/out, delete all saved data), PIN, remove cohost | `canManageAccess` |
| A player on a link, or an old link's umpire | neither (as before) |

### Tests

| Area | Where |
| --- | --- |
| Who can read and write the group, the seat, wrong PIN and lockout, second person with the right PIN, removed cohost, only the owner changes the PIN; owner and cohost scoring together, starting at once, offline and back, removal mid-night, cohost starting alone, strangers refused, old links unchanged | `firebase.cohost.emulator.test.ts` (15 tests; seven rule changes were each caught by a failing test) |
| The real app as the cohost's phone: PIN, remembered seat, taking the group's night, editing, following the owner's new night, starting alone, being removed | `useSessionStore.cohost.emulator.test.tsx` |
| Join screen, claim results, role gating, following, starting with the group (win, lose, offline), permissions | `useSessionStore.cohost.test.tsx` (six store changes were each caught by a failing test) |
| Account hook for a cohost's phone and the owner's actions | `useAccount.test.tsx` |
| A phone joining a night only takes it | `useLiveSync.link.test.tsx` |

## After phase 6: the 30 Dec audit (branch `fix/audit-2026-12-30`)

### TC-56: a removed host keeps no access to the nights they started (rules)

A night is **locked** once its `groupId` is set and that group has an `ownerUid`. For a locked night, `data`, `live/{matchId}` and
`pin` can be written only by the group's owner and its current cohost (`groups/{id}/cohostUid` as it is now). The night's own
`ownerUid`, its own PIN and `editorClaims` (including ones made before the removal) no longer count there. A night with no group,
or whose group has no owner, is **not** locked and works as before. `groupId` itself was already write-once and is unchanged;
`editorClaims`, `attempts` and `tries` are untouched (they only matter for an unlocked night).

What this means in practice:

- A host who started a night and is then removed can no longer write, delete, score, set a PIN or claim one on it. The owner still can.
- Starting a night still works: the app writes `ownerUid`, then `groupId`, then saves; until `groupId` lands the night is not locked.
  If the stamp never lands (the phone is offline), the night stays unlocked: the old rules apply to it, which is the limit of this fix.
- **"Host for tonight"** (the night's own PIN, no group): if the owner then signs in on the same account mid-session,
  `pushSessionOwnership` stamps the night with the account's group, the night becomes locked, and the PIN holder loses write access
  to it at once. "Use an existing account" moves tonight to a new link instead, so the old link stays unstamped and keeps working.
- **Delete all saved data** removes the group, so the night is no longer locked and the legacy rules apply again: the owner who
  started the night can still run it; a night a removed host started would get its `ownerUid` access back (a corner case).
- The app version live before this change keeps working with the new rules (its emulator tests pass against them).

Test: `firebase.removedHost.emulator.test.ts` (5 tests; putting any of the three rules back makes one fail).

### TC-57: a host's own player list stays apart from the group's (the phone)

When a phone becomes the group's **host** (cohost), `useAccount` first sets the phone's own library aside (`hostStash.ts`,
`smashmatch.library.ownCopy.v1`): a byte-for-byte copy of `smashmatch.library.v1`, saved and read back before the library is
cleared. Only then does the group's library come down, and nothing of the host's own goes up (`sync()` waits until the set-aside is
done). When the host is removed, or the account is gone, the group's copy is deleted from the phone and the own library is written
back and checked before the stash is removed. The same happens on the next open online if the host was removed while the phone was
off. If anything fails halfway the stash stays, a broken stash is never overwritten, and giving back can be run again.
Limit: a second browser tab on the host's phone could merge old data back into the library; if setting aside fails, that phone
syncs nothing at all.

Tests: `hostStash.test.ts` (10), `useAccount.test.tsx` (8 more), `useSessionStore.cohost.emulator.test.tsx` (end to end).

### TC-58: Manage, setup, sharing and the picture library open without signal

`ManageTab`, `SetupWizardModal`, `ShareRankingsModal` and `html2canvas` are fetched in the background 1.5 s after the app opens
(`warmUp.ts`, one part at a time, when the browser is idle, again when it comes back online). Viewers (no Manage, no setup) only
fetch the sharing parts. `React.lazy` remembers a failure, so each part is a `lazyPart` that can be tried again alone: the
failure panel has **Try again** (only that part is fetched again) and **Reload** only while the browser says it is online.
No service worker. A first run (empty storage) opens the wizard at once, so it cannot be fetched ahead of time.

### Wording and screens

- TC-59: the Confirm tiers hint says "Teams use the tier shown until you confirm it." only while `mostlyNew()` is true (the same
  function matchmaking uses), otherwise "A guessed tier counts as half until you confirm it."
- TC-62: Edit match shows each player's tier ("B", "A?"), and under the teams both sides' tiers and whether they are balanced
  or uneven, from one function (`balanceNoteFor`) shared with the court card, so the words cannot drift apart.
- TC-48: when the listed tiers are 2 or more points apart and only a standby host makes the match even, the card says
  "Even if the standby player plays easier (A+C vs A+A)".
- Confirm tiers is one row a player; "Who's coming tonight?" shows a check mark on those who are coming; a new session left
  unnamed takes last session's name (the name box shows it as its hint).

### TC-50: not done

Letting the longest run sit out first was built and measured, and not applied: see `docs/qa/scorecard/tc50-longest-run.md`.
