import { copy } from "../lib/copy";
import type { ConfirmTierEntry } from "../types.viewmodel";
import { LevelPicker } from "./LevelPicker";
import styles from "./ConfirmTiersCard.module.css";

/** Every checked-in player whose tier is a guess, with A, B, C, D: one tap confirms a tier, the listed one or another.
 * Sits at the top of the Session tab until nobody is left, and never stops a match from starting. Umpire only. */
export function ConfirmTiersCard({ rows, onConfirmAll }: { rows: ConfirmTierEntry[]; onConfirmAll: () => void }) {
  if (rows.length === 0) return null;
  return (
    <section className={styles.card} aria-labelledby="confirm-tiers-title">
      <div className={styles.title} id="confirm-tiers-title">
        {copy.confirmTiers.title}
      </div>
      <div className={styles.hint}>{copy.confirmTiers.hint}</div>
      {rows.map((c) => (
        <div className={styles.row} key={c.id}>
          <div className={styles.name}>{c.name}</div>
          <LevelPicker value={c.level} onChange={c.onSet} label={copy.confirmTiers.pickFor(c.name)} />
        </div>
      ))}
      <button type="button" className="sm-btn sm-btn-primary sm-btn-block" onClick={onConfirmAll}>
        {copy.confirmTiers.confirmAll}
      </button>
    </section>
  );
}
