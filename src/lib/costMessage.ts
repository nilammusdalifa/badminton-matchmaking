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
    const over = r.paid !== null ? r.paid - r.owes : 0;
    let paidNote = "";
    if (r.paid !== null) paidNote = r.left > 0 ? m.paidPart(formatRp(r.paid), formatRp(r.left)) : over > 0 ? m.paidOver(formatRp(r.paid), formatRp(over)) : m.paid;
    const amount = r.custom === 0 ? m.free : formatRp(r.owes);
    const what = paidNote ? `${amount} (${paidNote})` : amount;
    lines.push(`${i + 1}. ${r.name}: ${what}`);
  });

  const owing = result.rows.filter((r) => r.left > 0).map((r) => r.name);
  if (owing.length > 0) lines.push("", m.stillToPay(owing.join(", ")));
  const note = o.paymentNote.trim();
  if (note) lines.push("", m.payTo, note);
  return lines.join("\n");
}
