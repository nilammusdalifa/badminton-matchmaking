import { Fragment } from "react";
import { AppIcon } from "./AppIcon";
import { copy } from "../lib/copy";
import { formatSchedule } from "../lib/locale";
import { avatarStyle } from "../lib/playerColor";
import type { SessionStore } from "../hooks/useSessionStore";
import styles from "./ReviewScreen.module.css";

type ReviewProps = SessionStore["review"] & {
  /** View-only: no way to start a new session. */
  readOnly?: boolean;
  /** Opens the night's costs. Only given to the phones that run the night. */
  onSplitCosts?: () => void;
};

const MEDAL: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };

export function ReviewScreen({ sessionName, sessionSchedule, matchesCompleted, playersCount, courtsCount, resultMode, rankingsVM, onShareRankings, onStartNew, onReopen, onSplitCosts, readOnly }: ReviewProps) {
  const withResults = resultMode !== "none";
  // The podium only shows players who earned a medal (see buildStandings), in 2–1–3 order like a real one.
  const medalists = withResults ? rankingsVM.filter((r) => r.medal !== null) : [];
  const podium = [2, 1, 3].map((m) => medalists.find((r) => r.medal === m)).filter((r): r is (typeof rankingsVM)[number] => Boolean(r));

  return (
    <main className={styles.page}>
      <div className={styles.wrap}>
        <div className={styles.heading}>
          <div className={styles.mark}>
            <AppIcon size={26} />
          </div>
          <h1 className={styles.title}>{copy.review.title}</h1>
          <div className={styles.subtitle}>{copy.header.line([sessionName, formatSchedule(sessionSchedule)])}</div>
        </div>

        <div className={styles.stats}>
          <div className={styles.stat}>
            <div className={styles.statValue}>{matchesCompleted}</div>
            <div className={styles.statLabel}>{copy.review.matchesPlayed}</div>
          </div>
          <div className={styles.stat}>
            <div className={styles.statValue}>{playersCount}</div>
            <div className={styles.statLabel}>{copy.review.players}</div>
          </div>
          <div className={styles.stat}>
            <div className={styles.statValue}>{courtsCount}</div>
            <div className={styles.statLabel}>{copy.review.courts}</div>
          </div>
        </div>

        {podium.length > 0 && (
          <ol className={styles.podium} aria-label={copy.review.podium}>
            {podium.map((r) => (
              <li key={r.id} className={`${styles.step} ${styles["step" + r.medal]}`}>
                <span className={styles.medal} role="img" aria-label={copy.rankings.rank(r.medal ?? 0)}>
                  {MEDAL[r.medal ?? 0]}
                </span>
                <span className={styles.podiumAvatar} style={avatarStyle(r.name)}>
                  {r.initials}
                </span>
                <span className={styles.podiumName}>{r.name}</span>
                <span className={styles.podiumScore}>{r.score}</span>
                <span className={styles.block} aria-hidden="true" />
              </li>
            ))}
          </ol>
        )}

        <div className={styles.listHead}>
          <span className={styles.sectionLabel}>{copy.review.finalRankings}</span>
          {withResults && <span className={styles.columnHead}>{copy.rankings.scoreColumn}</span>}
        </div>
        <div className={styles.list}>
          {rankingsVM.map((r, i) => (
            <Fragment key={r.id}>
              {withResults && r.section !== "ranked" && r.section !== rankingsVM[i - 1]?.section && (
                <div className={styles.groupLabel}>{r.section === "tooFew" ? copy.rankings.groupTooFew : copy.rankings.groupNotRanked}</div>
              )}
              <div className={`${styles.row} ${r.medal ? styles["top" + r.medal] : ""}`}>
                <span className={styles.rank}>{r.medal ? MEDAL[r.medal] : (r.rank ?? "–")}</span>
                <span className={styles.avatar} style={avatarStyle(r.name)}>
                  {r.initials}
                </span>
                <span className={styles.name}>{r.name}</span>
                <span className={styles.record}>
                  {r.wins}–{r.losses}
                </span>
                {withResults && <span className={styles.score}>{r.played > 0 ? r.score : ""}</span>}
              </div>
            </Fragment>
          ))}
        </div>

        <div className={styles.actions}>
          {rankingsVM.some((r) => r.rank !== null) && (
            <button className="sm-btn sm-btn-secondary sm-btn-block" onClick={onShareRankings}>
              {copy.review.shareRankings}
            </button>
          )}
          {!readOnly && onSplitCosts && (
            <button className="sm-btn sm-btn-secondary sm-btn-block" onClick={onSplitCosts}>
              {copy.costs.open}
            </button>
          )}
          {!readOnly && (
            <button className="sm-btn sm-btn-primary sm-btn-block" onClick={onStartNew}>
              {copy.review.newSession}
            </button>
          )}
          {!readOnly && onReopen && (
            <>
              <button className="sm-btn sm-btn-secondary sm-btn-block" onClick={onReopen}>
                {copy.review.reopen}
              </button>
              <div className={styles.reopenHint}>{copy.review.reopenHint}</div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
