// Splitting a night's costs. Pure sums only: what each person owes, and how far along the paying is.
//
// Costs, paid marks and payment details are private to the owner and the permanent host. They never go into
// `PersistedState`, a `sessions/{id}` record, a `PastSession`, the live link or the rankings picture.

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
