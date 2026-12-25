import { copy } from "../lib/copy";
import type { ScoreToAddEntry } from "../types.viewmodel";
import styles from "./ScoresToAddCard.module.css";

/** Matches closed with "Next match" that still need a score: one tap to add each.
 * Umpire only; drawn only while there is something to add. */
export function ScoresToAddCard({ rows }: { rows: ScoreToAddEntry[] }) {
  if (rows.length === 0) return null;
  return (
    <div className={styles.card}>
      <div className={styles.title}>{copy.scoresToAdd.title}</div>
      {rows.map((r) => (
        <div className={styles.row} key={r.id}>
          <div className={styles.match}>
            {r.courtName} · {r.t1Names} vs {r.t2Names}
          </div>
          <div className={styles.actions}>
            {r.resultMode === "score" ? (
              <button type="button" className="sm-btn sm-btn-olive sm-btn-small" onClick={r.onAddScore}>
                {copy.scoresToAdd.addScore}
              </button>
            ) : (
              <>
                <button type="button" className="sm-btn sm-btn-olive sm-btn-small" onClick={r.onWinT1}>
                  {copy.scoresToAdd.won(r.t1Names)}
                </button>
                <button type="button" className="sm-btn sm-btn-olive sm-btn-small" onClick={r.onWinT2}>
                  {copy.scoresToAdd.won(r.t2Names)}
                </button>
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
