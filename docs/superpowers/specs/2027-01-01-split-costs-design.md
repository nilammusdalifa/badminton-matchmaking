# Split costs: design

2027-01-01. From `main` `7cd83c0`. Step 1 of `docs/roadmap.md`. Not built yet.

## Goal

After a night, the organizer enters what it cost, sees what each person owes, ticks who has paid, and sends the list to WhatsApp. The app only keeps track. It never handles money.

## Who sees it

The owner and the permanent host: the phones where `canSetup` is true in `useSessionStore.ts`. Not players, and not someone scoring with tonight's PIN.

## What it does

- **Where.** A "Split costs" button on the final results screen and inside each night in Past sessions. Both open the same sheet for the same night. Shown when the night has at least one finished match; never for a summary-only night.
- **How to charge.**
  - "Split the total": court, shuttle and an optional other cost.
  - "Same price each": one amount per person.
  - Amounts are whole rupiah, shown as `Rp 150.000`.
- **Who pays.** Everyone with at least one finished match that night, including a match whose result wasn't counted. Anyone else on the night's player list can be added. Anyone who hasn't paid can be removed.
- **One person's amount.** A person can have their own amount, or be Free (an own amount of 0).
- **Rounding.** When splitting, own amounts come off the total first. The rest is shared equally, and each share is rounded up to the next Rp 1.000. The extra collected is shown.
- **Paid.** One large button per person. Ticking records the amount they owe at that moment. If the amounts change later, they stay paid, and the row shows what they paid and the difference.
- **Progress.** "8 of 12 paid, Rp 200.000 left". Free people aren't counted.
- **Payment details.** An optional text box, such as a bank account or e-wallet number. It starts with the last one used, as do the way of charging and the price.
- **Share.** Shows the message first, then opens the phone's share menu, or copies it where there is none.

### Worked examples

| Night | Each pays | Collected | Extra |
| --- | --- | --- | --- |
| 300.000 + 85.000, 12 people | 33.000 | 396.000 | 11.000 |
| The same, one person pays 20.000 and one is Free | 37.000 (10 people) | 390.000 | 5.000 |
| 240.000, 12 people | 20.000 | 240.000 | 0 |
| Same price 35.000, 12 people, one Free, one pays 20.000 | 35.000 (10 people) | 370.000 | 0 |
| 50.000, 4 people, one pays 60.000 | No share: "Own amounts are more than the total" | | |
| 50.000, 1 person, who pays 20.000 | No share: "Nobody is left to share the rest" | | |

### The message

```
*Rabu Go Badmin* · Wed, 30 Dec 2026
Total: Rp 385.000

1. Ari: Rp 33.000 (paid)
2. Ayu: Rp 33.000
3. Dewi: free

Still to pay: Ayu

Pay to:
<payment details, as typed>
```

"Still to pay" and "Pay to" are left out when empty. Someone who paid but now owes more shows as `Rp 37.000 (paid Rp 33.000, Rp 4.000 left)` and is in "Still to pay".

## Privacy

Amounts, who paid and payment details are private. They never go into `PersistedState`, `sessions/{id}`, the live link, the rankings picture or a `PastSession`. They leave the phone in three ways only: to the group's private place in Firebase, in a backup file the organizer saves, and in the message the organizer shares.

## Where it is kept

| Data | Where |
| --- | --- |
| Costs on the owner's phone, or with no account | `smashmatch.costs.v1` |
| Costs on a permanent host's phone (the group's) | `smashmatch.costs.host.v1`, removed when they stop being the host |
| Costs in the account | `groups/{groupId}/costs/{nightId}/details` and `.../people/{personId}` |

- **Its own record, not part of the past session.** The two phones can tick different people at the same moment. Each person is saved separately, so both ticks stay. In a past session, the newest copy of the whole night would win and one tick would be lost.
- **The night's id** is `"n" + sessionId`, the id the night gets in Past sessions. Costs can be entered before the night is saved there.
- **Two keys instead of setting the host's own costs aside.** The host's own costs are never touched, and there is nothing to give back.

## When nights and people change

- **Erase results** keeps the link, so the next night would get the same id. The costs move to the erased copy's id. The old id is marked `clearedAt`, and anything older than that is dropped when copies merge. So an old phone can't bring last night's costs into the new night. If no match was finished, nothing is saved and the old id is only cleared.
- **The link changes** because the phone signs in as a different user: the costs move to the new id.
- **Reopening** a night keeps its costs. Anyone who plays after that is added.
- **Merging two regulars** joins their costs in one person. What both paid is added up.
- **Deleting a night** hides its costs, and restoring it brings them back. They go for good with the night, after 30 days.
- **Signing out and removing the data**, and **Delete all saved data**, remove the costs too.
- **Backup and restore** include the costs. An older version of the app ignores them.

## Firebase rules

This adds one node to `groups/$groupId` in `database.rules.json`, with the same readers and writers as `groups/$groupId/sessions`. The owner publishes it by hand **before** the release. It only adds access, so the current app isn't affected.

The exact rule was run on 1 January 2027 in a rules simulator (`targaryen`) against the rules in `7cd83c0`:

| Who | Read | Save | Save an older copy |
| --- | --- | --- | --- |
| Owner | Yes | Yes | Refused |
| Permanent host | Yes | Yes | Refused |
| Removed host, player, other Google user, signed out | Refused | Refused | Refused |

It still has to pass on the real emulator.

Until the rule is published, saving costs to the account is refused. That must never stop regulars and past sessions from syncing. Costs then stay on the phone, and the sheet says so.

## Left out

Payments, QR codes, partial payments typed by hand, several currencies, a running balance between nights, and reminders.
