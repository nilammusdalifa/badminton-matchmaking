import { copy } from "../lib/copy";
import { useDialog } from "../hooks/useDialog";
import type { ConfirmTierEntry } from "../types.viewmodel";
import { LevelPicker } from "./LevelPicker";
import styles from "./ConfirmTiersCard.module.css";

interface ConfirmTiersCardProps {
  rows: ConfirmTierEntry[];
  /** True while half the group or more is new: then a guessed tier counts in full for the teams, otherwise as half. */
  guessesCountInFull: boolean;
  onConfirmAll: () => void;
  /** Whether the list of players is open. The store owns this, so a pop-up message knows a sheet is open. */
  reviewOpen: boolean;
  onReview: () => void;
  onCloseReview: () => void;
}

/** One row on top of the Session tab while any checked-in player's tier is only a guess: how many, Review, Confirm all.
 * It stays short so the courts stay on screen; Review opens the players, each with A, B, C, D, where one tap confirms a
 * tier, the listed one or another. Gone when nobody is left, and never stops a match from starting. Umpire only. */
export function ConfirmTiersCard({ rows, guessesCountInFull, onConfirmAll, reviewOpen, onReview, onCloseReview }: ConfirmTiersCardProps) {
  const open = reviewOpen && rows.length > 0;
  const { ref, titleId } = useDialog(open, onCloseReview);
  if (rows.length === 0) return null;
  return (
    <>
      <section className={styles.card} aria-label={copy.confirmTiers.title}>
        <div className={styles.text}>
          <div className={styles.title}>{copy.confirmTiers.summary(rows.length)}</div>
          <div className={styles.hint}>{guessesCountInFull ? copy.confirmTiers.summaryHint : copy.confirmTiers.summaryHintHalf}</div>
        </div>
        <button type="button" className="sm-btn sm-btn-ghost sm-btn-small" onClick={onReview}>
          {copy.confirmTiers.review}
        </button>
        <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={onConfirmAll}>
          {copy.confirmTiers.confirmAll}
        </button>
      </section>
      {open && (
        <div className="sm-backdrop">
          <div className="sm-sheet" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
            <div className="sm-sheet-head">
              <div className="sm-sheet-title" id={titleId}>
                {copy.confirmTiers.title}
              </div>
              <button type="button" className="sm-close" onClick={onCloseReview} aria-label={copy.confirmTiers.close}>
                ×
              </button>
            </div>
            <div className="sm-sheet-body">
              <div className={styles.sheetHint}>{copy.confirmTiers.hint}</div>
              <div className={styles.list}>
                {rows.map((c) => (
                  <div className={styles.row} key={c.id}>
                    <div className={styles.name}>{c.name}</div>
                    <div className={styles.tiers}>
                      <LevelPicker value={c.level} onChange={c.onSet} label={copy.confirmTiers.pickFor(c.name)} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="sm-sheet-foot">
              <button type="button" className="sm-btn sm-btn-primary sm-btn-block" onClick={onConfirmAll}>
                {copy.confirmTiers.confirmAll}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
