import { WinMark } from "../WinMark";
import { copy } from "../../lib/copy";
import type { SessionStore } from "../../hooks/useSessionStore";
import styles from "./MatchesTab.module.css";

type MatchesTabProps = Omit<SessionStore["matches"], "pickSummary"> & { pickSummary?: string | null } & { readOnly?: boolean };

type Entry = MatchesTabProps["matchLogVM"][number];

/** One quiet action per match. A scored match is fixed, or deleted, from the
 * score sheet ("Delete this match instead"), so the list carries no red
 * delete button next to every result. */
function action(m: Entry) {
  if (m.status === "completed" && m.resultMode === "score") {
    return (
      <button className="sm-btn sm-btn-secondary sm-btn-small" onClick={m.onEditScore}>
        {copy.matches.editScore}
      </button>
    );
  }
  const del = (
    <button className={`sm-btn sm-btn-ghost sm-btn-small ${styles.quietDanger}`} onClick={m.onDelete}>
      {m.status === "in_progress" ? copy.matches.cancelMatch : copy.matches.deleteMatch}
    </button>
  );
  // a saved "winner only" result: the winner can be turned round, so a wrong tap doesn't cost the whole match
  if (m.onChangeWinner) {
    return (
      <>
        <button className="sm-btn sm-btn-secondary sm-btn-small" onClick={m.onChangeWinner}>
          {copy.matches.changeWinner}
        </button>
        {del}
      </>
    );
  }
  return del;
}

export function MatchesTab({ matchLogVM, courtsCount, pickSummary, readOnly }: MatchesTabProps) {
  return (
    <>
      <div className={styles.section}>
        <h1 className={styles.title}>{copy.matches.title}</h1>
        {pickSummary && !readOnly && <div className={styles.pickSummary}>{pickSummary}</div>}
      </div>

      <div className={styles.list}>
        {matchLogVM.length === 0 && (
          <div className={styles.empty}>
            {readOnly ? copy.matches.empty : courtsCount === 0 ? copy.matches.emptyNoCourts : copy.matches.emptyStart}
          </div>
        )}
        {matchLogVM.map((m) => (
          <div className={`${styles.row} ${m.status === "in_progress" && !m.notFinished ? styles.live : ""}`} key={m.id}>
            <div className={styles.rowHead}>
              <div className={styles.rowMeta}>
                <span className={styles.court}>{copy.matches.heading(m.matchNumber, m.courtName)}</span>
                {m.startedLabel && <span className={styles.startedAt}>{copy.matches.started(m.startedLabel)}</span>}
              </div>
              <div className={styles.headRight}>
                {m.status === "in_progress" && <span className={`${styles.badge} ${styles.inProgress}`}>{m.notFinished ? copy.matches.notFinished : copy.matches.live}</span>}
                {!readOnly && action(m)}
              </div>
            </div>
            <div className={styles.teams}>
              <span className={`${styles.teamName} ${m.winner === "t1" ? styles.winner : m.winner === "t2" ? styles.loser : ""}`}>
                {m.winner === "t1" && <WinMark />}
                {m.t1Names}
              </span>
              <span className={styles.score}>
                {m.scorePending ? "–" : m.resultMode === "score" ? m.score : m.status === "completed" ? copy.session.final : copy.matches.vs}
                {m.isTie && <span className={styles.tieTag}>{copy.session.tied}</span>}
              </span>
              <span className={`${styles.teamName} ${m.winner === "t2" ? styles.winner : m.winner === "t1" ? styles.loser : ""}`}>
                {m.winner === "t2" && <WinMark />}
                {m.t2Names}
              </span>
            </div>
            {m.scorePending ? <div className={styles.notCounted}>{copy.court.scoreNeeded}</div> : m.notCounted && <div className={styles.notCounted}>{copy.matches.endedEarly}</div>}
          </div>
        ))}
      </div>
    </>
  );
}
