import { copy } from "../lib/copy";
import type { CourtViewModel } from "../types.viewmodel";
import styles from "./CourtCard.module.css";

interface CourtCardProps {
  court: CourtViewModel;
  /** View-only: just teams and score. No button is rendered, not even a greyed-out one. */
  readOnly?: boolean;
}

export function CourtCard({ court, readOnly }: CourtCardProps) {
  const { state, match, suggestion } = court;
  const stateLabel =
    state === "playing" ? copy.court.playing : state === "scoreNeeded" ? copy.court.scoreNeeded : state === "paused" ? copy.court.paused : copy.court.available;
  // Pausing an open court is a side action, so it sits small in the header instead of taking a row.
  const canPauseFromHead = !readOnly && state === "available" && court.onTogglePause;

  const teams = (t1: string, t2: string) => (
    <div className={styles.teamsLine}>
      <span className={styles.suggestionTeam1}>{t1}</span> <span className={styles.suggestionVs}>{copy.matches.vs}</span>{" "}
      <span className={styles.suggestionTeam2}>{t2}</span>
    </div>
  );

  return (
    <div className={`${styles.card} ${styles[state]}`}>
      <div className={styles.head}>
        <div className={styles.courtBadge}>{court.id}</div>
        <div className={styles.headText}>
          <div className={styles.courtName}>{court.name}</div>
          {court.closesAt && state !== "paused" && <div className={styles.closesAt}>{copy.court.closes(court.closesAt)}</div>}
        </div>
        <span className={`${styles.stateBadge} ${styles[state]}`}>
          <span className={`${styles.stateDot} ${state === "playing" ? styles.pulsing : ""}`} />
          {stateLabel}
        </span>
        {canPauseFromHead && (
          <button className={`sm-btn sm-btn-ghost sm-btn-small ${styles.pauseBtn}`} onClick={court.onTogglePause} aria-label={copy.court.pauseCourt}>
            {copy.court.pauseShort}
          </button>
        )}
      </div>
      <div className={styles.body}>
        {match && (
          <>
            <div className={styles.scoreRow}>
              <div className={styles.teamCol}>
                <div className={`${styles.teamLabel} ${styles.a}`}>{copy.court.teamA}</div>
                <div className={styles.teamP1}>{match.t1p1}</div>
                <div className={styles.teamP1}>{match.t1p2}</div>
              </div>
              <div className={styles.scoreCol}>
                {match.resultMode === "score" && !match.pointsKnown ? (
                  <div className={styles.scoreVs}>{copy.matches.inPlay}</div>
                ) : match.resultMode === "score" ? (
                  <div className={styles.score}>
                    <span>{match.s1}</span>
                    <span className={styles.scoreDash}>–</span>
                    <span>{match.s2}</span>
                  </div>
                ) : (
                  <div className={styles.scoreVs}>{copy.matches.vs}</div>
                )}
                <div className={styles.matchMeta}>
                  #{match.matchNumber} · {match.elapsed}
                </div>
              </div>
              <div className={`${styles.teamCol} ${styles.teamColRight}`}>
                <div className={`${styles.teamLabel} ${styles.b}`}>{copy.court.teamB}</div>
                <div className={styles.teamP1}>{match.t2p1}</div>
                <div className={styles.teamP1}>{match.t2p2}</div>
              </div>
            </div>
            {court.playsAgain && <div className={styles.nextButOne}>{court.playsAgain === "next" ? copy.court.playsNext : copy.court.nextButOne}</div>}
            {!readOnly && (
              <div className={styles.actionsRow}>
                {match.resultMode === "score" && (
                  <button className={`sm-btn ${state === "scoreNeeded" ? "sm-btn-olive" : "sm-btn-primary"} ${styles.mainBtn}`} onClick={match.onEnterScore}>
                    {state === "scoreNeeded" ? copy.court.saveResult : match.pointsKnown !== false && match.s1 + match.s2 > 0 ? copy.court.continueScoring : copy.court.enterScore}
                  </button>
                )}
                {match.resultMode === "winner" && (
                  <>
                    <button className="sm-btn sm-btn-primary sm-btn-grow" onClick={match.onWinT1}>
                      {copy.court.teamAWon}
                    </button>
                    <button className="sm-btn sm-btn-olive sm-btn-grow" onClick={match.onWinT2}>
                      {copy.court.teamBWon}
                    </button>
                  </>
                )}
                {match.resultMode === "none" && (
                  <button className={`sm-btn sm-btn-primary ${styles.mainBtn}`} onClick={match.onQuickFinish}>
                    {copy.court.matchFinished}
                  </button>
                )}
                {court.onNextMatch && match.resultMode !== "winner" && (
                  <button className="sm-btn sm-btn-secondary sm-btn-nowrap" onClick={court.onNextMatch}>
                    {copy.court.nextMatch}
                  </button>
                )}
              </div>
            )}
            {!readOnly && court.onNextMatch && match.resultMode === "winner" && (
              <button className="sm-btn sm-btn-secondary sm-btn-block" onClick={court.onNextMatch}>
                {copy.court.nextMatch}
              </button>
            )}
          </>
        )}
        {state === "available" && court.closingSoon && (
          <>
            <div className={styles.noteStrong}>{copy.court.closingSoon}</div>
            <div className={styles.noSuggestion}>{copy.court.closesNoNew(court.closingSoon.closesAt)}</div>
            {!readOnly && (
              <button className="sm-btn sm-btn-secondary sm-btn-block" onClick={court.closingSoon.onKeepOpen}>
                {copy.court.keepOpenAndStart}
              </button>
            )}
          </>
        )}
        {state === "available" && !court.closingSoon && (
          <>
            {court.keptOpen && <div className={styles.keptOpen}>{copy.court.keptOpen}</div>}
            {readOnly ? (
              suggestion?.waitFor ? (
                <div className={styles.noSuggestion}>{copy.court.waitToMix(suggestion.waitFor)}</div>
              ) : suggestion ? (
                <div className={styles.suggestion}>
                  <div className={styles.upNextLabel}>{suggestion.locked ? copy.court.upNext : `${copy.court.upNext} · ${copy.session.mayChange}`}</div>
                  {teams(suggestion.team1Label, suggestion.team2Label)}
                </div>
              ) : (
                <div className={styles.noSuggestion}>{copy.court.open}</div>
              )
            ) : suggestion?.waitFor ? (
              <>
                <div className={styles.noteStrong}>{copy.court.waitToMix(suggestion.waitFor)}</div>
                <div className={styles.noSuggestion}>{copy.court.waitToMixWhy(suggestion.waitFor)}</div>
                <div className={styles.actionsRow}>
                  <button className={`sm-btn sm-btn-secondary ${styles.mainBtn}`} onClick={suggestion.onStart}>
                    {copy.court.startAnyway}
                  </button>
                  <button className="sm-btn sm-btn-secondary sm-btn-nowrap" onClick={court.onEdit}>
                    {copy.session.edit}
                  </button>
                </div>
              </>
            ) : suggestion ? (
              <>
                <div className={styles.suggestion}>
                  {teams(suggestion.team1Label, suggestion.team2Label)}
                  <div className={styles.suggestionReason}>{suggestion.reason}</div>
                </div>
                <div className={styles.actionsRow}>
                  <button className={`sm-btn sm-btn-primary ${styles.mainBtn}`} onClick={suggestion.onStart}>
                    {copy.court.startMatch}
                  </button>
                  <button className="sm-btn sm-btn-secondary sm-btn-nowrap" onClick={suggestion.onRegenerate}>
                    {copy.session.shuffle}
                  </button>
                  <button className="sm-btn sm-btn-secondary sm-btn-nowrap" onClick={court.onEdit}>
                    {copy.session.edit}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className={styles.noSuggestion}>
                  {court.insufficientPlayers
                    ? copy.court.inQueueNeedMore(court.insufficientPlayers.eligibleCount, court.insufficientPlayers.missing)
                    : copy.court.notEnoughInQueue}
                </div>
                {court.canAssign !== false && (
                  <button className="sm-btn sm-btn-secondary sm-btn-block" onClick={court.onEdit}>
                    {copy.court.assignManually}
                  </button>
                )}
              </>
            )}
          </>
        )}
        {state === "paused" && (
          <>
            {court.pastClosing ? (
              <>
                <div className={styles.noSuggestion}>{copy.court.closedAt(court.pastClosing.closesAt)}</div>
                {!readOnly && (
                  <button className="sm-btn sm-btn-primary sm-btn-block" onClick={court.pastClosing.onKeepOpen}>
                    {copy.court.keepOpenOneMore}
                  </button>
                )}
              </>
            ) : readOnly ? (
              <div className={styles.noSuggestion}>{copy.court.pausedViewer}</div>
            ) : (
              <button className="sm-btn sm-btn-primary sm-btn-block" onClick={court.onTogglePause}>
                {copy.court.resume}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
