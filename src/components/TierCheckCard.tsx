import { useState } from "react";
import { copy } from "../lib/copy";
import type { SkillLevel } from "../types";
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
/** A shape beside the word, so the verdict doesn't rest on colour alone. */
const VERDICT_MARK = { below: "↓", about: "=", above: "↑" } as const;

/** How many players show before "Show N more": enough to act on, without pushing the queue off the screen. */
const FIRST = 2;

/** A new player whose matches all came out as the tier predicted: nothing says the guess was wrong,
 * so their listed tier can be kept with the rest. No verdict (a score still to add) isn't enough. */
const looksRight = (c: TierCheckEntry) => c.kind === "new" && c.matches.some((m) => m.verdict) && c.matches.every((m) => !m.verdict || m.verdict === "about");

export function TierCheckCard({ checks, onConfirmAll }: { checks: TierCheckEntry[]; onConfirmAll?: (ids: string[]) => void }) {
  const [showAll, setShowAll] = useState(false);
  if (checks.length === 0) return null;
  const visible = showAll ? checks : checks.slice(0, FIRST);
  const hidden = checks.length - visible.length;
  const allNew = checks.every((c) => c.kind === "new");
  const fine = checks.filter(looksRight);
  const order: SkillLevel[] = ["D", "C", "B", "A"];
  return (
    <div className={styles.card}>
      <div className={styles.title}>{allNew ? copy.tierCheck.title : copy.tierCheck.titleAll}</div>
      {allNew && <div className={styles.hint}>{copy.tierCheck.hint}</div>}
      {onConfirmAll && fine.length >= 2 && (
        <button type="button" className="sm-btn sm-btn-primary sm-btn-block" onClick={() => onConfirmAll(fine.map((c) => c.id))}>
          {copy.tierCheck.confirmAll(fine.length)}
        </button>
      )}
      {visible.map((c) => (
        <div className={styles.row} key={c.id}>
          <div className={styles.name}>
            {c.name} <span className={styles.level}>{copy.manage.tierWord(c.tierText)}</span>
          </div>
          {c.kind === "suggest" && c.suggested && <div className={styles.hint}>{copy.tierCheck.suggestion(c.name, c.level, c.suggested)}</div>}
          {c.kind === "watch" && <div className={styles.hint}>{copy.tierCheck.watching(c.name)}</div>}
          {c.matches.map((m, i) => (
            <div className={styles.match} key={i}>
              <span className={styles.matchText}>{copy.tierCheck.match(m.partner, m.opponents[0], m.opponents[1], resultText(m))}</span>
              {m.verdict && (
                <span className={`${styles.verdict} ${styles[m.verdict]}`} title={copy.tierCheck.verdict[m.verdict]}>
                  <span aria-hidden="true">
                    {VERDICT_MARK[m.verdict]} {copy.tierCheck.verdictShort[m.verdict]}
                  </span>
                  <span className="srOnly">{copy.tierCheck.verdict[m.verdict]}</span>
                </span>
              )}
            </div>
          ))}
          {c.kind === "new" && (
            <div className={styles.actions}>
              <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={c.onKeep}>
                {copy.tierCheck.keep(c.level)}
              </button>
              <LevelPicker value={c.level} onChange={c.onSetLevel} size="sm" />
            </div>
          )}
          {c.kind === "suggest" && c.suggested && (
            <div className={styles.actions}>
              <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => c.onMoveTo(c.suggested!)}>
                {copy.tierCheck.moveTo(c.suggested)}
              </button>
              <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={c.onNotYet}>
                {copy.tierCheck.notYet}
              </button>
            </div>
          )}
          {c.kind === "watch" && (
            <div className={styles.actions}>
              {[order[order.indexOf(c.level) + 1], order[order.indexOf(c.level) - 1]]
                .filter((t): t is SkillLevel => Boolean(t))
                .map((t) => (
                  <button type="button" key={t} className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => c.onMoveTo(t)}>
                    {copy.tierCheck.moveTo(t)}
                  </button>
                ))}
              <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={c.onDoneWatching}>
                {copy.tierCheck.doneWatching}
              </button>
            </div>
          )}
        </div>
      ))}
      {checks.length > FIRST && (
        <button type="button" className={`sm-btn sm-btn-ghost sm-btn-block ${styles.more}`} aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
          {hidden > 0 ? copy.tierCheck.showMore(hidden) : copy.tierCheck.showFewer}
        </button>
      )}
    </div>
  );
}
