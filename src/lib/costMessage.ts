// The message a night's costs are shared as (WhatsApp reads *bold* and line breaks). Only names and amounts go in it.

import { copy } from "./copy";
import type { CostResult } from "./costs";
import { formatRp } from "./locale";

export function buildCostMessage(o: { name: string; dateLabel: string; result: CostResult; paymentNote: string }): string {
  const m = copy.costs.message;
  const { result } = o;
  const name = o.name.trim();
  const lines: string[] = [name ? `*${name}* · ${o.dateLabel}` : o.dateLabel, m.total(formatRp(result.total)), ""];

  result.rows.forEach((r, i) => {
    let what: string;
    if (r.custom === 0) what = m.free;
    else if (r.paid === null) what = formatRp(r.owes);
    else if (r.left > 0) what = `${formatRp(r.owes)} (${m.paidPart(formatRp(r.paid), formatRp(r.left))})`;
    else what = `${formatRp(r.owes)} (${m.paid})`;
    lines.push(`${i + 1}. ${r.name}: ${what}`);
  });

  const owing = result.rows.filter((r) => r.left > 0).map((r) => r.name);
  if (owing.length > 0) lines.push("", m.stillToPay(owing.join(", ")));
  const note = o.paymentNote.trim();
  if (note) lines.push("", m.payTo, note);
  return lines.join("\n");
}
