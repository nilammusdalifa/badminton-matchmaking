# Split costs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the owner and the permanent host enter a night's costs, see each person's share, tick who paid and share the list, without players ever seeing it.

**Architecture:** Pure functions in `src/lib/costs.ts` do the sums and the merging. `src/hooks/useCosts.ts` keeps a cost book in its own localStorage key and syncs it to `groups/{groupId}/costs` through its own listener, apart from regulars and past sessions. `useSessionStore` exposes one view model, and one lazy sheet shows it from the final results screen and from Past sessions.

**Tech Stack:** React 18, TypeScript, Vite, CSS Modules, Firebase Realtime Database, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2027-01-01-split-costs-design.md`

## Global Constraints

- Costs, paid marks and payment details never enter `PersistedState`, `sessions/{id}`, a `PastSession`, the live link or the rankings picture.
- Only phones where `canSetup` is true get the buttons and the sheet.
- Whole rupiah only, shown as `Rp 150.000`. Shares round up to the next 1.000.
- A refused or failed cost sync must not affect regulars, past sessions or the live night.
- Don't change matchmaking, scores, rankings, tiers or sign-in.
- All text in `src/lib/copy.ts`: short, plain, sentence case, "match" not "game".
- Controls at least 44 px tall, inputs at least 16 px text. Check 390 and 320 px.
- No new dependencies.
- One commit per task, on a new branch `split-costs`. Don't merge, deploy or publish rules. The owner does that.
- Never use a real PIN, a real session or the live database. Use made-up players and the emulator.

## Review Focus

1. **The rules aren't published yet.** Regulars and past sessions must still say "Saved to your account", and costs stay on the phone. Test in Task 3.
2. **Both phones tick different people with no signal, then reconnect.** Both ticks stay. Tests in Tasks 2 and 3.
3. **Erase results, then play another night on the same link.** The new night starts with no costs, even when an old phone reconnects later. Tests in Tasks 2 and 4.
4. **The night-PIN helper** (not the permanent host) opens the results. No button, no costs in memory. Test in Task 4.
5. **Amounts typed as "150.000", "Rp150,000" or "150 000".** All mean 150000. Test in Task 1.

---

### Task 1: The sums

**Files:**
- Create: `src/lib/costs.ts`, `src/lib/costs.test.ts`
- Modify: `src/lib/locale.ts`

**Interfaces:**
- Produces:

```ts
// locale.ts
export const formatRp: (amount: number) => string;   // 150000 -> "Rp 150.000", with a normal space
export const parseRp: (text: string) => number;      // digits only, empty -> 0, at most 100_000_000

// costs.ts
export type CostMode = "split" | "fixed";
export interface CostDetails { nightId: string; mode: CostMode; court: number; shuttle: number; other: number; price: number; paymentNote: string; clearedAt: number; updatedAt: number }
export interface CostPerson { id: string; name: string; included: boolean; custom: number | null; paid: number | null; moved?: true; updatedAt: number }
export type CostProblem = "custom-over-total" | "nobody-to-split";
export interface CostRow { id: string; name: string; custom: number | null; owes: number; paid: number | null; left: number }
export interface CostResult { total: number; each: number; collected: number; extra: number; rows: CostRow[]; paidCount: number; payerCount: number; left: number; problem: CostProblem | null }
export function calculateCosts(details: CostDetails, people: CostPerson[]): CostResult;
```

Rules the signature doesn't show:
- `rows` has only people who are included and not `moved`, in the order given.
- `left` for a row is `max(0, owes - (paid ?? 0))`, and the result's `left` is their sum.
- `payerCount` is rows with `owes > 0`. `paidCount` is those of them with `paid !== null`.
- In "fixed" mode `total` and `collected` are the sum of `owes`, `each` is `price` and `extra` is 0.
- With a `problem`, `each` is 0, and people without an own amount owe 0. Nothing is ever negative.

- [ ] **Step 1: Write the failing tests** in `src/lib/costs.test.ts`. Use a helper that builds 12 made-up people.

```ts
it("splits and rounds up to the next 1.000", () => {
  const r = calculateCosts(split({ court: 300000, shuttle: 85000 }), people(12));
  expect([r.total, r.each, r.collected, r.extra]).toEqual([385000, 33000, 396000, 11000]);
});
it("takes own amounts off first; Free is an own amount of 0", () => {
  const r = calculateCosts(split({ court: 300000, shuttle: 85000 }), people(12, { 0: { custom: 20000 }, 1: { custom: 0 } }));
  expect([r.each, r.collected, r.extra, r.payerCount]).toEqual([37000, 390000, 5000, 11]);
});
it("adds no rounding when it divides evenly", () => {
  const r = calculateCosts(split({ court: 240000 }), people(12));
  expect([r.each, r.extra]).toEqual([20000, 0]);
});
it("charges the same price each", () => {
  const r = calculateCosts(fixed(35000), people(12, { 0: { custom: 0 }, 1: { custom: 20000 } }));
  expect([r.total, r.collected, r.extra]).toEqual([370000, 370000, 0]);
});
it("says so when own amounts are more than the total", () => {
  const r = calculateCosts(split({ court: 50000 }), people(4, { 0: { custom: 60000 } }));
  expect([r.problem, r.each]).toEqual(["custom-over-total", 0]);
});
it("says so when nobody is left to share the rest", () => {
  expect(calculateCosts(split({ court: 50000 }), people(1, { 0: { custom: 20000 } })).problem).toBe("nobody-to-split");
});
it("keeps someone paid when the amount goes up, and shows what is left", () => {
  const r = calculateCosts(fixed(37000), people(2, { 0: { paid: 33000 } }));
  expect(r.rows[0]).toMatchObject({ owes: 37000, paid: 33000, left: 4000 });
  expect([r.paidCount, r.payerCount, r.left]).toEqual([1, 2, 41000]);
});
it.each(["150.000", "Rp150,000", "150 000", "Rp 150.000"])("reads %s as 150000", (t) => expect(parseRp(t)).toBe(150000));
it("writes rupiah", () => expect([formatRp(0), formatRp(150000), formatRp(1250000)]).toEqual(["Rp 0", "Rp 150.000", "Rp 1.250.000"]));
it("nobody included gives no rows and no error", () => expect(calculateCosts(split({}), []).rows).toEqual([]));
```

- [ ] **Step 2:** Run `npx vitest run src/lib/costs.test.ts`. Expected: FAIL, `calculateCosts` is not defined.
- [ ] **Step 3:** Implement the functions above. Group the digits with a regex, not `Intl`, which adds a non-breaking space.
- [ ] **Step 4:** Run it again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(costs): work out each person's share`.

---

### Task 2: People, merging and moving

**Files:**
- Modify: `src/lib/costs.ts`
- Test: `src/lib/costs.merge.test.ts`

**Interfaces:**
- Consumes: `CostDetails`, `CostPerson` (Task 1); `Regular` from `src/lib/library.ts`.
- Produces:

```ts
export interface NightCosts { details: CostDetails; people: Record<string, CostPerson> }
export type CostBook = Record<string, NightCosts>;   // by night id
export interface CostNight { id: string; players: { id: string; name: string }[]; matches: { status: string; t1: readonly string[]; t2: readonly string[] }[] }

export function blankDetails(nightId: string, book: CostBook): CostDetails;
export function nightPeople(night: CostNight, saved?: NightCosts): { people: CostPerson[]; canAdd: { id: string; name: string }[] };
export function mergeCostBooks(a: CostBook, b: CostBook): CostBook;
export function moveNightCosts(book: CostBook, from: string, to: string | null, now: number): CostBook;
export function applyRegularMerges(book: CostBook, regulars: Regular[], now: number): CostBook;
export interface CostChanges { details: CostDetails[]; people: { nightId: string; person: CostPerson }[]; removeNights: string[]; removePeople: { nightId: string; id: string }[] }
export function reconcileCosts(local: CostBook, remote: CostBook, dropNights: string[]): { book: CostBook; changes: CostChanges };
```

Rules the signatures don't show:
- `blankDetails` copies `mode`, `price` and `paymentNote` from the night with the newest `details.updatedAt`. Costs start at 0, and `updatedAt` and `clearedAt` are 0. Nothing is saved until the first edit.
- `nightPeople`: a saved entry wins. Without one, anyone in a `completed` match is included with `custom: null, paid: null, updatedAt: 0`. Saved people who didn't play stay. Names come from the night when it has them.
- `mergeCostBooks`: details and each person are merged separately, and the newest `updatedAt` wins. At an equal time, the larger `JSON.stringify` with sorted keys wins, so both phones choose the same. `clearedAt` is the larger of the two, and people and details older than it are dropped.
- `moveNightCosts`: `to` gets the details (with the new `nightId`) and the people. `from` keeps its `mode`, `price` and `paymentNote` (so the next night still starts with them), gets costs of 0, `clearedAt` and `updatedAt` set to `now`, and no people. `to: null` only clears. Test that `blankDetails` still gives the payment note after an erase.
- `applyRegularMerges`: when a person's regular has `mergedInto`, follow it to the end, guarding against a loop. The kept person gets `included` if either was, its own `custom` or else the other's, and both `paid` added up. The other becomes `{ included: false, custom: null, paid: null, moved: true }`. Return the same object when there is nothing to do.
- `reconcileCosts` run again on its own result returns no changes.

- [ ] **Step 1: Write the failing tests**, one per rule above, including:

```ts
it("keeps both ticks when two phones mark different people", () => {
  const base = night("ns1", { r1: {}, r2: {} });
  const mine = tick(base, "r1", 33000, 20), theirs = tick(base, "r2", 33000, 21);
  const ab = mergeCostBooks(mine, theirs), ba = mergeCostBooks(theirs, mine);
  expect(ab).toEqual(ba);
  expect([ab.ns1.people.r1.paid, ab.ns1.people.r2.paid]).toEqual([33000, 33000]);
});
it("an old phone can't bring erased costs back", () => {
  const before = tick(night("ns1", { r1: {} }), "r1", 33000, 10);
  const after = moveNightCosts(before, "ns1", "nerased", 50);
  const merged = mergeCostBooks(after, before);
  expect(merged.ns1.people).toEqual({});
  expect(merged.nerased.people.r1.paid).toBe(33000);
});
it("joins two merged regulars once, however often it runs", () => {
  const book = tick(tick(night("ns1", { r1: {}, r2: {} }), "r1", 33000, 5), "r2", 33000, 6);
  const once = applyRegularMerges(book, [regular("r1"), regular("r2", { mergedInto: "r1" })], 50);
  expect(once.ns1.people.r1.paid).toBe(66000);
  expect(once.ns1.people.r2).toMatchObject({ moved: true, paid: null });
  expect(applyRegularMerges(once, [regular("r1"), regular("r2", { mergedInto: "r1" })], 60)).toBe(once);
});
it("includes someone whose only match wasn't counted", () => {
  const { people } = nightPeople({ id: "ns1", players: [{ id: "r1", name: "Ari" }], matches: [{ status: "completed", t1: ["r1", "r2"], t2: ["r3", "r4"] }] });
  expect(people.find((p) => p.id === "r1")?.included).toBe(true);
});
it("leaves out someone who never played, but lets them be added", () => {
  const { people, canAdd } = nightPeople({ id: "ns1", players: [{ id: "r9", name: "Dodi" }], matches: [] });
  expect([people, canAdd]).toEqual([[], [{ id: "r9", name: "Dodi" }]]);
});
```

- [ ] **Step 2:** Run `npx vitest run src/lib/costs.merge.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run src/lib/costs`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(costs): merge two phones' costs person by person`.

---

### Task 3: Saving and syncing

**Files:**
- Create: `src/lib/costsStorage.ts`, `src/lib/costsFirebase.ts`, `src/hooks/useCosts.ts`
- Modify: `database.rules.json` (inside `groups/$groupId`, next to `sessions`)
- Test: `src/lib/costsStorage.test.ts`, `src/hooks/useCosts.test.tsx`, `src/lib/firebase.costs.emulator.test.ts`

**Interfaces:**
- Consumes: Task 2's functions; `safeKey`, `serializeForRemote` (`accountSync.ts`); `loadCohostMeta` (`cohostMeta.ts`).
- Produces:

```ts
// costsStorage.ts   keys: OWN_COSTS_KEY = "smashmatch.costs.v1", HOST_COSTS_KEY = "smashmatch.costs.host.v1"; text: { version: 1, nights: CostBook }
export function readCosts(key: string, storage?: StorageLike): { book: CostBook; writable: boolean };   // never throws; unreadable or a newer version -> writable false
export function writeCosts(key: string, book: CostBook, drop?: string[], storage?: StorageLike): boolean;  // merges with what is on disk, without the dropped nights
export function clearCosts(key: string, storage?: StorageLike): void;
export function parseCostBook(value: unknown): CostBook;   // leaves out what doesn't look right; a missing custom or paid is null

// costsFirebase.ts
export function subscribeCosts(db: Database, groupId: string, onData: (book: CostBook) => void, onError: (code: string) => void): () => void;
export function writeCostChanges(db: Database, groupId: string, changes: CostChanges): Promise<void>;

// useCosts.ts
export type CostsStatus = "phone" | "waiting" | "saved";
export function useCosts(o: { enabled: boolean; role: "owner" | "cohost" | null; groupId: string | null; uidKnown: boolean; connected: boolean; regulars: Regular[] }): {
  book: CostBook; status: CostsStatus;
  update: (change: (book: CostBook) => CostBook) => void;
  drop: (nightIds: string[]) => void; clear: () => void;
};
```

Rules the signatures don't show:
- Key: `HOST_COSTS_KEY` when `loadCohostMeta()` has a seat, otherwise `OWN_COSTS_KEY`. Switch when `role` changes. Remove `HOST_COSTS_KEY` only when `uidKnown && role !== "cohost"`, so a slow start can't delete a host's copy.
- `costs` has its own listener. Don't add it to `subscribeAccount`, which waits for all its parts.
- A refused read or write gives status `"phone"`, keeps the book and doesn't loop. Try again when `connected` turns true or on the next start.
- Each person is written to its own path. Send at most 12 changes per write, as `writeAccountItems` does.

The rule to add. Copy the two long conditions from `sessions` unchanged:

```json
"costs": {
  ".read": "<same as groups/$groupId/sessions/.read>",
  "$nightId": {
    ".write": "<same as groups/$groupId/sessions/$id/.write>",
    "details": {
      ".validate": "newData.hasChildren(['nightId', 'updatedAt']) && newData.child('updatedAt').isNumber() && (!data.exists() || newData.child('updatedAt').val() >= data.child('updatedAt').val())"
    },
    "people": {
      "$personId": {
        ".validate": "newData.hasChildren(['id', 'name', 'updatedAt']) && newData.child('updatedAt').isNumber() && (!data.exists() || newData.child('updatedAt').val() >= data.child('updatedAt').val())"
      }
    },
    "$other": { ".validate": false }
  }
}
```

- [ ] **Step 1: Write the failing storage and hook tests.** Names and what they assert:
  - "a broken save is left alone and the book opens empty": `readCosts` returns `{ book: {}, writable: false }`, and the text on disk is unchanged after `writeCosts`.
  - "another tab's tick is kept": a tick on disk but not in memory is there after `writeCosts`.
  - "a dropped night doesn't come back from disk".
  - "a host's own costs are untouched": with a seat, edits change only `HOST_COSTS_KEY`. After the seat is lost, that key is gone and `OWN_COSTS_KEY` is byte for byte the same.
  - "a slow start doesn't delete the host's copy": with `uidKnown: false` and `role: null`, `HOST_COSTS_KEY` stays.
  - "refused by the rules: status is phone, and nothing else changes": the fake `subscribeCosts` calls `onError("permission-denied")`. Status is `"phone"`, and an edit is still saved on the phone.
- [ ] **Step 2: Write the failing emulator tests** in `firebase.costs.emulator.test.ts`. Use `ownerPhone` and `anonymousPhone` from `src/test/emulator.ts`, and the `EMULATOR_TESTS` switch used by `firebase.removedHost.emulator.test.ts`:
  - The owner and the seated host can read and save.
  - A player, another Google user and a removed host are refused (`/permission.denied/i`) for the whole node, one night and one person, both reading and writing.
  - An older `updatedAt` is refused.
  - Two phones tick different people at once: both `paid` values are there.
  - `deleteAccount` removes the costs.
- [ ] **Step 3:** Run both. Expected: FAIL. For the emulator: `npm run emulators` in one terminal, then `EMULATOR_TESTS=1 npx vitest run src/lib/firebase.costs.emulator.test.ts`.
- [ ] **Step 4:** Implement, and add the rule.
- [ ] **Step 5:** Run them again, then every emulator test: `EMULATOR_TESTS=1 npx vitest run emulator`. Expected: PASS. If the emulator can't run, stop and tell the owner. Don't report the rules as tested.
- [ ] **Step 6:** Commit `feat(costs): keep costs on the phone and in the private group`. Show the owner the `database.rules.json` diff.

---

### Task 4: Connect it to the nights

**Files:**
- Modify: `src/hooks/useSessionStore.ts`, `src/hooks/useBackup.ts`, `src/lib/libraryImport.ts`
- Test: `src/hooks/useSessionStore.costs.test.tsx`, `src/lib/libraryImport.test.ts`

**Interfaces:**
- Consumes: `useCosts`, `calculateCosts`, `nightPeople`, `moveNightCosts`, `mergeCostBooks`, `parseCostBook`.
- Produces:

```ts
// on the store; null when canSetup is false
costs: null | {
  canSplitTonight: boolean;              // the night has a finished match
  openTonight: () => void;
  openNight: (nightId: string) => void;
  sheet: null | {
    title: string; dateLabel: string; status: CostsStatus;
    details: CostDetails; result: CostResult; canAdd: { id: string; name: string }[];
    setMode: (m: CostMode) => void;
    setAmount: (field: "court" | "shuttle" | "other" | "price", text: string) => void;
    setPaymentNote: (text: string) => void;
    setCustom: (id: string, amount: number | null) => void;   // null: the shared amount, 0: Free
    setPaid: (id: string, paid: boolean) => void;             // true records the row's owes now
    setIncluded: (id: string, included: boolean) => void;     // false does nothing while paid
    message: string; onShare: () => Promise<void>;            // filled in by Task 6
    onClose: () => void;
  };
};

// libraryImport.ts
export function buildBackup(lib: Library, now: number, costs?: CostBook): string;   // a top-level "costs"; LIBRARY_VERSION stays the same
// ParsedBackup when ok also has: costs: CostBook
export function sameNameSwap(current: Library, incoming: Library): Map<string, { id: string; name: string }>;  // taken out of alignByName
```

Where to connect:
- Tonight's id is `"n" + state.sessionId`.
- Erase, in `confirmActionRun` for `"reset"`: make the copy's id first with `newId("n", now)` and pass it as `id` to `snapshotNight`. Then call `moveNightCosts(book, "n" + sessionId, thatId, now)`. With no finished match, call it with `null`.
- `rekeyLiveLink`: move from `"n" + old` to `"n" + new`.
- The `drop` and `clear` passed to `useAccount` also drop and clear costs. At start, also drop the nights `useLibrary` purges.
- Restoring a backup renames people with `sameNameSwap`, then uses `mergeCostBooks`. A file with only new costs isn't "nothing to restore".

- [ ] **Step 1: Write the failing tests**, playing a real night through the store with `src/hooks/playNight.testutil.tsx`:
  - "costs entered on the results screen are there in Past sessions after a new session".
  - "erase moves the costs to the saved copy, and the next night on the same link has none".
  - "erase with no finished match leaves no costs for the next night".
  - "reopening keeps the costs and adds someone who plays after".
  - "deleting a night hides its costs, and restoring it brings them back".
  - "someone scoring with tonight's PIN has `costs === null`", and the same for a player.
  - "nothing about costs is sent or saved with the night": after entering a cost, a paid mark and the note `SECRET-NOTE-123`, neither the text in `smashmatch.v1`, nor any fake Firebase push to `sessions/`, nor the saved `PastSession` contains `SECRET-NOTE-123`, `paymentNote` or `"paid"`.
  - "a backup carries costs, and restoring onto a phone with the same people under other ids keeps who paid".
  - "a backup from before costs still restores".
- [ ] **Step 2:** Run `npx vitest run src/hooks/useSessionStore.costs.test.tsx src/lib/libraryImport.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run src/hooks src/lib`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(costs): costs follow a night through erase, reopen, delete and backup`.

---

### Task 5: The sheet

**Files:**
- Create: `src/components/modals/SplitCostsSheet.tsx`, `src/components/modals/SplitCostsSheet.module.css`, `src/components/modals/SplitCostsSheet.test.tsx`
- Modify: `src/App.tsx`, `src/components/ReviewScreen.tsx`, `src/components/PastSessionsScreen.tsx`, `src/lib/copy.ts` (new `costs` block), and the list of parts fetched ahead for `src/lib/warmUp.ts`

**Interfaces:**
- Consumes: `store.costs` (Task 4), `formatRp` (Task 1).
- Produces: `SplitCostsSheet(props: NonNullable<NonNullable<SessionStore["costs"]>["sheet"]>)`; `ReviewScreen` gains `onSplitCosts?: () => void`; `PastSessionsScreen` gains `onSplitCosts?: (nightId: string) => void`.

- [ ] **Step 1: Show the owner a mockup** of the sheet at 390 px with 12 made-up players, and wait for their OK. Top to bottom: way of charging, amounts, "Each pays Rp 33.000, Rp 11.000 extra", progress, one row per person, "Add someone", payment details, and Share fixed at the bottom. Tapping a row opens "Shared amount", "Own amount", "Free" and "Remove".
- [ ] **Step 2: Write the failing tests:**
  - Typing `300000` in Court shows `Rp 300.000`, and each row shows its amount.
  - Ticking a person shows "1 of 12 paid", and the button has `aria-pressed="true"`.
  - Someone who paid less than they owe shows "Paid Rp 33.000, Rp 4.000 left".
  - "Remove" isn't offered for someone who paid. The sheet says to untick them first.
  - Each problem shows its message, and Share is disabled. Share is also disabled while the total is 0.
  - With status `"phone"`, the sheet says "Saved on this phone only."
  - `ReviewScreen` and `PastSessionsScreen` have no "Split costs" button without `onSplitCosts`, nor for a summary-only night.
- [ ] **Step 3:** Run `npx vitest run src/components`. Expected: FAIL.
- [ ] **Step 4:** Build it with the existing `sm-sheet`, `sm-btn` and `sm-panel` classes and `useDialog`, loaded with `lazyPart`. Amount fields use `inputMode="numeric"`. `App` shows the sheet over both the results screen and the tabs, and passes `onSplitCosts` only when `store.costs` isn't null.
- [ ] **Step 5:** Run it again. Expected: PASS.
- [ ] **Step 6:** Check at 390 and 320 px with 12 people and a long name: no sideways scroll, no cut-off amounts, and Share stays visible with the keyboard open.
- [ ] **Step 7:** Commit `feat(costs): split costs sheet on results and past sessions`.

---

### Task 6: The WhatsApp message

**Files:**
- Create: `src/lib/costMessage.ts`, `src/lib/costMessage.test.ts`
- Modify: `src/lib/shareLink.ts`, `src/lib/shareLink.test.ts`, `src/hooks/useSessionStore.ts`, `src/components/modals/SplitCostsSheet.tsx`, `src/lib/copy.ts`

**Interfaces:**
- Produces:

```ts
export function buildCostMessage(o: { name: string; dateLabel: string; result: CostResult; paymentNote: string }): string;
export function shareOrCopyText(text: string): Promise<ShareResult>;   // same outcomes as shareOrCopy, with { text } only
```

- [ ] **Step 1: Write the failing tests:**

```ts
it("writes the whole message", () => {
  expect(buildCostMessage({ name: "Rabu Go Badmin", dateLabel: "Wed, 30 Dec 2026", result, paymentNote: "Bank 123" })).toBe(
    ["*Rabu Go Badmin* · Wed, 30 Dec 2026", "Total: Rp 385.000", "", "1. Ari: Rp 33.000 (paid)", "2. Ayu: Rp 33.000", "3. Dewi: free", "", "Still to pay: Ayu", "", "Pay to:", "Bank 123"].join("\n"),
  );
});
```

  Also: everyone paid and no note leaves out both endings. Someone who paid but owes more reads `Rp 37.000 (paid Rp 33.000, Rp 4.000 left)` and is in "Still to pay". Closing the share menu gives `"cancelled"` and no error. With no share menu, the text is copied.
- [ ] **Step 2:** Run `npx vitest run src/lib/costMessage.test.ts src/lib/shareLink.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Put the words in `copy.costs`. Share first shows the message in the sheet, with "Share" and "Back".
- [ ] **Step 4:** Run it again. Expected: PASS.
- [ ] **Step 5:** Commit `feat(costs): share who owes what`.

---

### Task 7: Final check

- [ ] Run `npx vitest run`, the emulator tests, `npm run lint` and `npm run build`. Report the real numbers, including skipped tests.
- [ ] Use `npm run dev:emulator` with two browsers, an owner and a seated host, and made-up players. Each ticks a different person, and both ticks show on both. Remove the host: their costs are gone.
- [ ] Open the live link as a player. In the browser's stored data and network messages, search for the payment note and "paid". Neither is there.
- [ ] Save 390 px screenshots in `docs/qa/screens-split-costs/`: empty, split, same price, one person's own amount, half paid, paid less than owed, both problems, the message, and the two buttons. Add 320 px for the split view.
- [ ] Set step 1 in `docs/roadmap.md` to "Ready to release".
- [ ] Show the owner the results, then **stop**. The owner releases in this order:
  1. Publish `database.rules.json` in the Firebase console.
  2. Merge and deploy.
  3. Check on two real phones with a test night.
