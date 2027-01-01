// Splitting a night's costs. Pure sums only: what each person owes, and how far along the paying is.
//
// Costs, paid marks and payment details are private to the owner and the permanent host. They never go into
// `PersistedState`, a `sessions/{id}` record, a `PastSession`, the live link or the rankings picture.

import type { Regular } from "./library";

export type CostMode = "split" | "fixed";

/** What the night cost and how it is charged. One per night. */
export interface CostDetails {
  nightId: string;
  mode: CostMode;
  court: number;
  shuttle: number;
  other: number;
  /** The amount each person pays in "fixed" mode. */
  price: number;
  /** Where to pay (a bank or e-wallet number), as typed. */
  paymentNote: string;
  /** Anything older than this is dropped when two copies merge (set when the night's costs are moved away). */
  clearedAt: number;
  updatedAt: number;
}

/** One person's line for a night. Saved on its own so two phones can tick different people at once. */
export interface CostPerson {
  id: string;
  name: string;
  included: boolean;
  /** Their own amount instead of the shared one; 0 is Free. Null: the shared amount. */
  custom: number | null;
  /** What they paid, recorded when ticked. Null: not paid. */
  paid: number | null;
  /** Set when this person was merged into another regular: their costs moved there. */
  moved?: true;
  updatedAt: number;
}

export type CostProblem = "custom-over-total" | "nobody-to-split";

export interface CostRow {
  id: string;
  name: string;
  custom: number | null;
  owes: number;
  paid: number | null;
  /** What is still to pay. Never negative. */
  left: number;
}

export interface CostResult {
  total: number;
  /** The shared amount per person (0 when there is a problem). */
  each: number;
  collected: number;
  /** Collected on top of the total, from rounding up. */
  extra: number;
  rows: CostRow[];
  paidCount: number;
  payerCount: number;
  left: number;
  problem: CostProblem | null;
}

const ROUND_TO = 1000;

const whole = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);

export function calculateCosts(details: CostDetails, people: CostPerson[]): CostResult {
  const included = people.filter((p) => p.included && !p.moved);
  const customOf = (p: CostPerson): number | null => (p.custom === null ? null : whole(p.custom));

  let each = 0;
  let problem: CostProblem | null = null;
  let total: number;

  if (details.mode === "fixed") {
    each = whole(details.price);
    total = 0; // the sum of what everyone owes, worked out below
  } else {
    total = whole(details.court) + whole(details.shuttle) + whole(details.other);
    const customSum = included.reduce((sum, p) => sum + (customOf(p) ?? 0), 0);
    const sharers = included.filter((p) => customOf(p) === null).length;
    const rest = total - customSum;
    if (rest < 0) problem = "custom-over-total";
    else if (rest > 0 && sharers === 0) problem = "nobody-to-split";
    else if (sharers > 0) each = Math.ceil(rest / sharers / ROUND_TO) * ROUND_TO;
  }

  const rows: CostRow[] = included.map((p) => {
    const custom = customOf(p);
    const owes = custom ?? each;
    const paid = p.paid;
    return { id: p.id, name: p.name, custom, owes, paid, left: Math.max(0, owes - (paid ?? 0)) };
  });

  const collected = rows.reduce((sum, r) => sum + r.owes, 0);
  const payers = rows.filter((r) => r.owes > 0);
  if (details.mode === "fixed") total = collected;
  return {
    total,
    each,
    collected,
    extra: details.mode === "fixed" ? 0 : Math.max(0, collected - total),
    rows,
    paidCount: payers.filter((r) => r.paid !== null).length,
    payerCount: payers.length,
    left: rows.reduce((sum, r) => sum + r.left, 0),
    problem,
  };
}

// ---------------------------------------------------------------------------------------------------------
// People, merging and moving

/** One night's costs: how it is charged, and each person's line. */
export interface NightCosts {
  details: CostDetails;
  people: Record<string, CostPerson>;
}
/** Every night's costs on a phone (or in the account), by night id. */
export type CostBook = Record<string, NightCosts>;

/** What the costs need to know about a night: who was on it and which matches were played. */
export interface CostNight {
  id: string;
  players: { id: string; name: string }[];
  matches: { status: string; t1: readonly string[]; t2: readonly string[] }[];
}

/** JSON with the keys in order, so two phones compare and choose the same copy. */
function stable(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v,
  );
}

/** The newer of two copies of the same thing. At the same time, the larger text wins, so the answer doesn't depend on the order. */
function newest<T extends { updatedAt: number }>(a: T, b: T): T {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  return stable(a) >= stable(b) ? a : b;
}

/** The details a night starts with: no costs yet, and the way of charging, the price and the payment note of the
 * night that was changed last. Nothing is saved until the first edit. */
export function blankDetails(nightId: string, book: CostBook): CostDetails {
  let last: CostDetails | null = null;
  for (const n of Object.values(book)) last = last === null ? n.details : newest(last, n.details);
  return {
    nightId,
    mode: last?.mode ?? "split",
    court: 0,
    shuttle: 0,
    other: 0,
    price: last?.price ?? 0,
    paymentNote: last?.paymentNote ?? "",
    clearedAt: 0,
    updatedAt: 0,
  };
}

/** The people on a night's costs, and the night's players who could still be added. What was saved for a person
 * wins. Without it, everyone in a finished match is included (also when the result wasn't counted). */
export function nightPeople(night: CostNight, saved?: NightCosts): { people: CostPerson[]; canAdd: { id: string; name: string }[] } {
  const played = new Set<string>();
  for (const m of night.matches) if (m.status === "completed") for (const id of [...m.t1, ...m.t2]) played.add(id);
  const savedPeople = saved?.people ?? {};
  const people: CostPerson[] = [];
  const listed = new Set<string>();
  for (const pl of night.players) {
    const s = savedPeople[pl.id];
    if (s) people.push({ ...s, name: pl.name });
    else if (played.has(pl.id)) people.push({ id: pl.id, name: pl.name, included: true, custom: null, paid: null, updatedAt: 0 });
    else continue;
    listed.add(pl.id);
  }
  for (const s of Object.values(savedPeople)) if (!listed.has(s.id)) people.push(s);
  const canAdd = night.players
    .filter((pl) => {
      const p = people.find((x) => x.id === pl.id);
      return !(p && (p.included || p.moved));
    })
    .map((pl) => ({ id: pl.id, name: pl.name }));
  return { people, canAdd };
}

/** The newer of two copies of a night's details. At the same time, the one that cleared the night wins, so a copy that
 * was made in the same moment as an erase can't bring the old costs back. */
function newestDetails(a: CostDetails, b: CostDetails): CostDetails {
  if (a.updatedAt === b.updatedAt && a.clearedAt !== b.clearedAt) return a.clearedAt > b.clearedAt ? a : b;
  return newest(a, b);
}

function mergeNight(a: NightCosts | undefined, b: NightCosts | undefined): NightCosts | undefined {
  if (!a) return b;
  if (!b) return a;
  const clearedAt = Math.max(a.details.clearedAt, b.details.clearedAt);
  const people: Record<string, CostPerson> = {};
  for (const id of new Set([...Object.keys(a.people), ...Object.keys(b.people)])) {
    const pa = a.people[id], pb = b.people[id];
    const p = pa && pb ? newest(pa, pb) : (pa ?? pb);
    // a line made at or before the moment the night was cleared belongs to the night that was cleared
    if (clearedAt === 0 || p.updatedAt > clearedAt) people[id] = p;
  }
  return { details: { ...newestDetails(a.details, b.details), clearedAt }, people };
}

/** Two copies of the costs, joined night by night and person by person: the newest copy of each wins, and
 * nothing older than a night's `clearedAt` comes back. Two phones that ticked different people keep both ticks. */
export function mergeCostBooks(a: CostBook, b: CostBook): CostBook {
  const out: CostBook = {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const n = mergeNight(a[id], b[id]);
    if (n) out[id] = n;
  }
  return out;
}

/** Moves a night's costs to another id (the erased copy, or the new link) and leaves the old id empty, keeping only
 * how it was charged, so the next night on it starts with the same price and payment note. The old id is marked
 * cleared, so a phone that hasn't heard yet can't bring the old costs back. With `to: null` it only clears. */
export function moveNightCosts(book: CostBook, from: string, to: string | null, nowMs: number): CostBook {
  if (to === from) return book;
  const src = book[from];
  if (!src) {
    // Nothing here to move, but another phone may hold this night's costs and not have reached the account yet: the
    // mark says this night was cleared now, so what it sends later (stamped before) is left out of the next night.
    return { ...book, [from]: { details: { ...blankDetails(from, book), clearedAt: nowMs, updatedAt: nowMs }, people: {} } };
  }
  // The clear is made after everything it clears, even when edits made in a quick run were stamped a little ahead of the clock.
  const now = Math.max(nowMs, src.details.updatedAt + 1, ...Object.values(src.people).map((p) => p.updatedAt + 1));
  const out: CostBook = {
    ...book,
    [from]: { details: { ...src.details, court: 0, shuttle: 0, other: 0, clearedAt: now, updatedAt: now }, people: {} },
  };
  if (to !== null) {
    const moved: NightCosts = { details: { ...src.details, nightId: to, clearedAt: 0, updatedAt: now }, people: src.people };
    out[to] = mergeNight(book[to], moved) ?? moved;
  }
  return out;
}

/** Follows "merged into" to the last regular. Null when there is none, or the chain runs in a circle. */
function mergeTarget(id: string, byId: Map<string, Regular>): string | null {
  let cur = id;
  const seen = new Set([id]);
  for (;;) {
    const next = byId.get(cur)?.mergedInto;
    if (!next) break;
    if (seen.has(next)) return null;
    seen.add(next);
    cur = next;
  }
  return cur === id ? null : cur;
}

/** When two regulars were merged into one, joins their lines in every night: what both paid is added up. The
 * returned book is the same object when there is nothing to do, so running it again changes nothing. */
export function applyRegularMerges(book: CostBook, regulars: Regular[], now: number): CostBook {
  const byId = new Map(regulars.map((r) => [r.id, r]));
  let out = book;
  for (const [nightId, night] of Object.entries(book)) {
    let people = night.people;
    for (const p of Object.values(night.people)) {
      if (p.moved || !(p.included || p.custom !== null || p.paid !== null)) continue;
      const target = mergeTarget(p.id, byId);
      if (!target) continue;
      const kept = people[target] ?? { id: target, name: byId.get(target)?.name ?? p.name, included: false, custom: null, paid: null, updatedAt: 0 };
      people = {
        ...people,
        [target]: {
          ...kept,
          included: kept.included || p.included,
          custom: kept.custom ?? p.custom,
          paid: kept.paid === null && p.paid === null ? null : (kept.paid ?? 0) + (p.paid ?? 0),
          updatedAt: now,
        },
        [p.id]: { ...p, included: false, custom: null, paid: null, moved: true, updatedAt: now },
      };
    }
    if (people !== night.people) out = { ...out, [nightId]: { ...night, people } };
  }
  return out;
}

/** What to write to the account so it matches the merged costs. */
export interface CostChanges {
  details: CostDetails[];
  people: { nightId: string; person: CostPerson }[];
  removeNights: string[];
  removePeople: { nightId: string; id: string }[];
}

/** Joins the phone's costs with the account's, without the nights to drop, and says what the account is missing.
 * Run again on its own result, it finds nothing to change. */
export function reconcileCosts(local: CostBook, remote: CostBook, dropNights: string[]): { book: CostBook; changes: CostChanges } {
  const drop = new Set(dropNights);
  const book: CostBook = {};
  for (const [id, n] of Object.entries(mergeCostBooks(local, remote))) if (!drop.has(id)) book[id] = n;
  const changes: CostChanges = { details: [], people: [], removeNights: [...drop].filter((id) => remote[id]), removePeople: [] };
  for (const [nightId, n] of Object.entries(book)) {
    const r = remote[nightId];
    if (!r || stable(r.details) !== stable(n.details)) changes.details.push(n.details);
    for (const [id, person] of Object.entries(n.people)) {
      const rp = r?.people[id];
      if (!rp || stable(rp) !== stable(person)) changes.people.push({ nightId, person });
    }
    for (const id of Object.keys(r?.people ?? {})) if (!n.people[id]) changes.removePeople.push({ nightId, id });
  }
  return { book, changes };
}

/** Whether two books hold the same costs, whatever order their keys are in. */
export function sameCostBook(a: CostBook, b: CostBook): boolean {
  return a === b || stable(a) === stable(b);
}
