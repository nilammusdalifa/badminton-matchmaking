import { Fragment, useId, useState } from "react";
import { useDialog } from "../../hooks/useDialog";
import type { SessionStore } from "../../hooks/useSessionStore";
import { copy } from "../../lib/copy";
import type { ShareResult } from "../../lib/shareLink";
import type { CostRow } from "../../lib/costs";
import { formatRp, parseRp } from "../../lib/locale";
import styles from "./SplitCostsSheet.module.css";

type SheetProps = NonNullable<NonNullable<SessionStore["costs"]>["sheet"]>;

/** The digits of an amount as typed in a field: "300.000", or nothing for 0. */
const grouped = (n: number): string => (n > 0 ? formatRp(n).slice(3) : "");

function AmountField({ label, value, onChange }: { label: string; value: number; onChange: (text: string) => void }) {
  const id = useId();
  return (
    <div className={styles.fieldBlock}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <div className={styles.field}>
        <span className={styles.rp} aria-hidden="true">
          {copy.costs.rp}
        </span>
        <input id={id} className={styles.input} inputMode="numeric" autoComplete="off" placeholder="0" value={grouped(value)} onChange={(e) => onChange(e.target.value)} />
      </div>
    </div>
  );
}

/** What a row says under the name. */
function rowNote(r: CostRow): string {
  const parts: string[] = [];
  if (r.paid !== null) {
    const over = r.paid - r.owes;
    parts.push(r.left > 0 ? copy.costs.paidPart(formatRp(r.paid), formatRp(r.left)) : over > 0 ? copy.costs.paidOver(formatRp(r.paid), formatRp(over)) : copy.costs.paid);
  }
  if (r.custom !== null && r.custom > 0) parts.push(copy.costs.ownAmount);
  return parts.join(" · ");
}

/** One person's line: the shared amount, their own, free, or off the list. */
function PersonMenu({ row, each, onClose, setCustom, remove, payRest }: { row: CostRow; each: number; onClose: () => void; setCustom: (amount: number | null) => void; remove: () => void; payRest: () => void }) {
  const { ref, titleId } = useDialog(true, onClose);
  const choice = row.custom === null ? "shared" : row.custom === 0 ? "free" : "own";
  // Choosing "Own amount" starts from what they would pay anyway. The field stays while it is being typed over; empty means Free once they are done.
  const [own, setOwn] = useState(choice === "own");
  const ownSelected = own || choice === "own";
  const radio = (name: string, selected: boolean, onPick: () => void, hint?: string) => (
    <button type="button" role="radio" aria-checked={selected} className={`${styles.option} ${selected ? styles.optionOn : ""}`} onClick={onPick}>
      <span className={styles.dot} aria-hidden="true" />
      <span className={styles.optionName}>{name}</span>
      {hint && <span className={styles.optionHint}>{hint}</span>}
    </button>
  );
  return (
    <div className={`sm-backdrop ${styles.menuBackdrop}`}>
      <div className="sm-sheet" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="sm-sheet-head">
          <div className={styles.headText}>
            <div className="sm-sheet-title" id={titleId}>
              {row.name}
            </div>
            <div className={styles.sub}>{copy.costs.personOwes(formatRp(row.owes))}</div>
          </div>
          <button type="button" className="sm-close" aria-label={copy.costs.close} onClick={onClose}>
            ×
          </button>
        </div>
        <div className="sm-sheet-body">
          <div role="radiogroup" aria-label={row.name} className={styles.options}>
            {radio(copy.costs.sharedAmount, choice === "shared" && !own, () => {
              setOwn(false);
              setCustom(null);
            }, formatRp(each))}
            {radio(copy.costs.ownAmountOption, ownSelected, () => {
              setOwn(true);
              if (row.custom === null || row.custom === 0) setCustom(each > 0 ? each : 1000);
            })}
            {ownSelected && (
              <div className={styles.ownRow}>
                <span className={styles.rp} aria-hidden="true">
                  {copy.costs.rp}
                </span>
                <input
                  className={styles.input}
                  aria-label={copy.costs.ownAmountField}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="0"
                  value={row.custom ? grouped(row.custom) : ""}
                  onChange={(e) => setCustom(parseRp(e.target.value))}
                />
              </div>
            )}
            {radio(copy.costs.freeOption, choice === "free" && !ownSelected, () => {
              setOwn(false);
              setCustom(0);
            })}
          </div>
          {row.paid !== null && row.left > 0 && (
            <button type="button" className="sm-btn sm-btn-secondary sm-btn-block" onClick={payRest}>
              {copy.costs.paidRest}
            </button>
          )}
          {row.paid !== null ? (
            <div className={styles.hint}>{copy.costs.removePaid}</div>
          ) : (
            <button type="button" className="sm-btn sm-btn-danger sm-btn-block" onClick={remove}>
              {copy.costs.remove}
            </button>
          )}
        </div>
        <div className="sm-sheet-foot">
          <button type="button" className="sm-btn sm-btn-primary sm-btn-block" onClick={onClose}>
            {copy.costs.done}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A night's costs: how it is charged, what each person owes, who has paid. Shown only on the phones that run the night. */
export function SplitCostsSheet({ title, dateLabel, status, details, result, canAdd, setMode, setAmount, setPaymentNote, setCustom, setPaid, setIncluded, message, onShare, onClose }: SheetProps) {
  const { ref, titleId } = useDialog(true, onClose);
  const noteId = useId();
  const [menuId, setMenuId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // Share shows the message first; what the phone said about sending it is shown under it.
  const [previewing, setPreviewing] = useState(false);
  const [outcome, setOutcome] = useState<ShareResult | null>(null);
  const [sending, setSending] = useState(false);
  const menuRow = result.rows.find((r) => r.id === menuId) ?? null;
  const fixed = details.mode === "fixed";
  const empty = result.rows.length === 0;
  const blocked = result.problem !== null || result.total <= 0 || empty;
  const paidAmount = Math.max(0, result.collected - result.left);

  const statusText = status === "unsaved" ? copy.costs.statusUnsaved : status === "phone" ? copy.costs.statusPhone : status === "saved" ? copy.costs.statusSaved : copy.costs.statusWaiting;

  return (
    <div className="sm-backdrop">
      <div className="sm-sheet" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="sm-sheet-head">
          <div className={styles.headText}>
            <div className="sm-sheet-title" id={titleId}>
              {copy.costs.title}
            </div>
            <div className={styles.sub}>{[title, dateLabel].filter(Boolean).join(" · ")}</div>
          </div>
          <button type="button" className="sm-close" aria-label={copy.costs.close} onClick={onClose}>
            ×
          </button>
        </div>

        {/* each view has its own key, so the message opens at its top and the list at its own place */}
        {previewing ? (
          <Fragment key="message">
            <div className={`sm-sheet-body ${styles.body}`}>
              <div className={styles.label}>{copy.costs.preview}</div>
              <pre className={styles.message}>{message}</pre>
              <div className={styles.outcome} role="status">
                {outcome === "copied" ? copy.costs.copied : outcome === "failed" ? copy.costs.copyFailed : ""}
              </div>
            </div>
            <div className="sm-sheet-foot">
              <button
                type="button"
                className="sm-btn sm-btn-secondary sm-btn-grow"
                onClick={() => {
                  setPreviewing(false);
                  setOutcome(null);
                }}
              >
                {copy.costs.back}
              </button>
              <button
                type="button"
                className="sm-btn sm-btn-primary sm-btn-grow"
                disabled={sending}
                onClick={() => {
                  setSending(true);
                  void Promise.resolve(onShare())
                    .then(setOutcome)
                    .catch(() => setOutcome("failed"))
                    .finally(() => setSending(false));
                }}
              >
                {copy.costs.share}
              </button>
            </div>
          </Fragment>
        ) : (
          <Fragment key="sheet">
        <div className={`sm-sheet-body ${styles.body}`}>
          <div className={styles.status} role="status">
            {statusText}
          </div>

          <div className={styles.modes} role="group" aria-label={copy.costs.modeGroup}>
            <button type="button" className={`${styles.mode} ${!fixed ? styles.modeOn : ""}`} aria-pressed={!fixed} onClick={() => setMode("split")}>
              {copy.costs.modeSplit}
            </button>
            <button type="button" className={`${styles.mode} ${fixed ? styles.modeOn : ""}`} aria-pressed={fixed} onClick={() => setMode("fixed")}>
              {copy.costs.modeFixed}
            </button>
          </div>

          {fixed ? (
            <AmountField label={copy.costs.price} value={details.price} onChange={(t) => setAmount("price", t)} />
          ) : (
            <>
              <AmountField label={copy.costs.court} value={details.court} onChange={(t) => setAmount("court", t)} />
              <AmountField label={copy.costs.shuttle} value={details.shuttle} onChange={(t) => setAmount("shuttle", t)} />
              <AmountField label={copy.costs.other} value={details.other} onChange={(t) => setAmount("other", t)} />
            </>
          )}

          <div className="sm-panel" aria-live="polite">
            {result.problem ? (
              <div className={styles.problem}>{empty ? copy.costs.nobodyOnList : copy.costs.problems[result.problem]}</div>
            ) : empty ? (
              <div className={styles.problem}>{copy.costs.nobodyOnList}</div>
            ) : result.total <= 0 ? (
              <div className={styles.sub}>{fixed ? copy.costs.enterPrice : copy.costs.enterTotal}</div>
            ) : (
              <>
                <div className={styles.each}>{copy.costs.eachPays(formatRp(result.each))}</div>
                {result.extra > 0 && <div className={styles.sub}>{copy.costs.extra(formatRp(result.extra))}</div>}
                <div className={styles.sub}>{copy.costs.totalLine(formatRp(result.total), result.rows.length)}</div>
              </>
            )}
          </div>

          {result.payerCount > 0 && !result.problem && (
            <div className="sm-panel">
              <div className={styles.progressHead}>
                <span className={styles.paidCount}>{copy.costs.paidCount(result.paidCount, result.payerCount)}</span>
                <span className={styles.sub}>{result.left > 0 ? copy.costs.left(formatRp(result.left)) : copy.costs.everyonePaid}</span>
              </div>
              <div className={styles.bar} role="progressbar" aria-label={copy.costs.progress} aria-valuemin={0} aria-valuemax={result.collected} aria-valuenow={paidAmount}>
                <span className={styles.barFill} style={{ width: `${result.collected > 0 ? Math.round((paidAmount / result.collected) * 100) : 0}%` }} />
              </div>
            </div>
          )}

          {!empty && (
            <ul className={styles.rows}>
              {result.rows.map((r) => {
                const note = rowNote(r);
                const ticked = r.paid !== null;
                return (
                  <li key={r.id} className={styles.row}>
                    {r.owes > 0 || ticked ? (
                      <button type="button" className={styles.tick} aria-pressed={ticked} aria-label={copy.costs.paidToggle(r.name)} onClick={() => setPaid(r.id, !ticked)}>
                        <span className={`${styles.tickDot} ${ticked ? styles.tickOn : ""}`} aria-hidden="true">
                          {ticked ? "✓" : ""}
                        </span>
                      </button>
                    ) : (
                      <span className={styles.tickSpace} aria-hidden="true" />
                    )}
                    <button type="button" className={styles.rowMain} aria-haspopup="dialog" onClick={() => setMenuId(r.id)}>
                      <span className={styles.name}>
                        <span className={styles.nameText}>{r.name}</span>
                        {note && <span className={styles.note}>{note}</span>}
                      </span>
                      <span className={styles.amount}>{r.custom === 0 ? copy.costs.free : result.problem && r.custom === null ? "–" : formatRp(r.owes)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {canAdd.length > 0 && (
            <>
              <button type="button" className="sm-btn sm-btn-secondary sm-btn-block" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>
                {copy.costs.addSomeone}
              </button>
              {adding && (
                <div className={styles.addList} role="group" aria-label={copy.costs.addTitle}>
                  {canAdd.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`sm-btn sm-btn-secondary ${styles.addName}`}
                      onClick={() => {
                        setIncluded(p.id, true);
                        setAdding(canAdd.length > 1);
                      }}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          <div className={styles.fieldBlock}>
            <label className={styles.label} htmlFor={noteId}>
              {copy.costs.paymentDetails}
            </label>
            <textarea id={noteId} className={styles.textarea} rows={3} placeholder={copy.costs.paymentPlaceholder} value={details.paymentNote} onChange={(e) => setPaymentNote(e.target.value)} />
          </div>
        </div>

        <div className="sm-sheet-foot">
          <button type="button" className="sm-btn sm-btn-primary sm-btn-block" disabled={blocked} onClick={() => setPreviewing(true)}>
            {copy.costs.share}
          </button>
        </div>
          </Fragment>
        )}
      </div>

      {menuRow && (
        <PersonMenu
          key={menuRow.id}
          row={menuRow}
          each={result.each}
          onClose={() => setMenuId(null)}
          setCustom={(amount) => setCustom(menuRow.id, amount)}
          payRest={() => {
            setPaid(menuRow.id, true); // a tick again records everything they owe now
            setMenuId(null);
          }}
          remove={() => {
            setIncluded(menuRow.id, false);
            setMenuId(null);
          }}
        />
      )}
    </div>
  );
}

export default SplitCostsSheet;
