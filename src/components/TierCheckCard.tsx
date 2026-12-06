import { copy } from "../lib/copy";
import type { TierCheckEntry } from "../types.viewmodel";
import { LevelPicker } from "./LevelPicker";
import styles from "./TierCheckCard.module.css";

type Played = TierCheckEntry["matches"][number];

/** What happened, in the words the results list uses when there is no score. */
function resultText(m: Played): string {
  if (m.scorePending) return copy.court.scoreNeeded;
  if (m.resultMode === "score") return `${m.own}–${m.opp}`;
  if (m.resultMode === "none") return copy.session.played;
  return m.own > m.opp ? copy.tierCheck.won : m.own < m.opp ? copy.tierCheck.lost : copy.tierCheck.tied;
}

/** The new players whose tier is still a guess, once they've played: what
 * happened, and one tap to keep the tier or pick another. Umpire only. */
export function TierCheckCard({ checks }: { checks: TierCheckEntry[] }) {
  if (checks.length === 0) return null;
  return (
    <div className={styles.card}>
      <div className={styles.title}>{copy.tierCheck.title}</div>
      <div className={styles.hint}>{copy.tierCheck.hint}</div>
      {checks.map((c) => (
        <div className={styles.row} key={c.id}>
          <div className={styles.name}>
            {c.name} <span className={styles.level}>{copy.manage.tierWord(c.tierText)}</span>
          </div>
          {c.matches.map((m, i) => (
            <div className={styles.match} key={i}>
              <span>{copy.tierCheck.match(m.partner, m.opponents[0], m.opponents[1], resultText(m))}</span>
              {m.verdict && <span className={styles.verdict}>{copy.tierCheck.verdict[m.verdict]}</span>}
            </div>
          ))}
          <div className={styles.actions}>
            <button type="button" className={styles.keep} onClick={c.onKeep}>
              {copy.tierCheck.keep(c.level)}
            </button>
            <LevelPicker value={c.level} onChange={c.onSetLevel} size="sm" />
          </div>
        </div>
      ))}
    </div>
  );
}
