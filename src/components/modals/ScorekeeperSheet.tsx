import { useEffect, useState } from "react";
import { CloseIcon, ShuttleIcon } from "../icons";
import { copy } from "../../lib/copy";
import { useDialog } from "../../hooks/useDialog";
import { useWakeLock } from "../../hooks/useWakeLock";
import type { SessionStore } from "../../hooks/useSessionStore";
import styles from "./ScorekeeperSheet.module.css";

type ScorekeeperProps = SessionStore["scorekeeper"];

export function ScorekeeperSheet({
  open,
  courtLabel,
  t1p1,
  t1p2,
  t2p1,
  t2p2,
  t1,
  t2,
  isGameOver,
  isLikelyIncomplete,
  isImpossible,
  pointsTo,
  gamePoint,
  isTie,
  isEditingCompleted,
  resultMode,
  serve,
  serverChoices,
  onSwapReceivers,
  addT1,
  addT2,
  setT1,
  setT2,
  focusSelect,
  undo,
  saveFinal,
  close,
  onCancelMatch,
}: ScorekeeperProps) {
  // A tie or a score that never reached the match's points (21 or 30) probably wasn't actually finished
  // (an injury, time up), so saving asks first instead of silently recording
  // it as a full win and loss. "Don't count result" keeps the score in the log
  // but changes nobody's record; "Count as final" is there for a game that
  // really did end that way. A tie is never a real result, so it only gets
  // the first option. The prompt goes away as soon as the score changes.
  const [askEndedEarly, setAskEndedEarly] = useState(false);
  useEffect(() => {
    setAskEndedEarly(false);
  }, [courtLabel, t1, t2]);

  const { ref, titleId } = useDialog(open, close);
  // the screen stays on while the scoring screen is open (QA TC-67)
  useWakeLock(open);

  if (!open) return null;

  const handleSave = () => {
    if (isTie || isLikelyIncomplete) {
      setAskEndedEarly(true);
      return;
    }
    saveFinal("final");
  };

  // Who serves only means something while a scored match is being played.
  // Unknown (sheet reopened, page reloaded, score typed in): ask instead of guessing.
  const showServe = resultMode === "score" && !isEditingCompleted && !isGameOver && !askEndedEarly;

  // The score sits on top (tap it to type); everything under it, team name and
  // players included, is one big +1 button, so a point can be added without aiming.
  const team = (side: "a" | "b", label: string, p1: string, p2: string, value: number, onSet: typeof setT1, onAdd: () => void) => {
    // the server is marked on their own name line, inside their team's box: an icon and words, not only a color
    const serverIndex = showServe && serve && serve.team === side ? serve.player : null;
    // "Game point" for the team that can win with the next point, never once the match is over
    const onGamePoint = !isGameOver && !askEndedEarly && gamePoint[side];
    const nameLine = (name: string, index: 0 | 1) => (
      <span className={styles.nameLine} data-name-line>
        {serverIndex === index && <ShuttleIcon className={styles.serverIcon} aria-hidden="true" />}
        <span className={styles.nameText}>{name}</span>
        {serverIndex === index && <span className="srOnly"> {copy.scorekeeper.servingMark}</span>}
      </span>
    );
    return (
      <div className={`${styles.teamCol} ${styles[side]}`}>
        <input
          type="number"
          min={0}
          max={99}
          className={styles.scoreInput}
          aria-label={copy.scorekeeper.scoreFor(label)}
          value={value}
          onChange={onSet}
          onFocus={focusSelect}
        />
        <button
          className={`${styles.plusBtn} ${styles[side]}`}
          onClick={onAdd}
          disabled={isGameOver || askEndedEarly}
          aria-label={copy.scorekeeper.addPointFor(label, p1, p2, serverIndex === null ? undefined : serverIndex === 0 ? p1 : p2, onGamePoint)}
        >
          <span className={styles.plusTeam}>{label}</span>
          {onGamePoint && <span className={styles.gamePoint}>{copy.scorekeeper.gamePoint}</span>}
          <span className={styles.plusNames}>
            {nameLine(p1, 0)}
            {nameLine(p2, 1)}
          </span>
          <span className={styles.plusOne}>{copy.scorekeeper.plusOne}</span>
        </button>
      </div>
    );
  };

  return (
    <div className="sm-backdrop">
      <div className={`sm-sheet ${styles.sheet}`} ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="sm-sheet-head">
          <div>
            <div className="sm-sheet-title" id={titleId}>
              {courtLabel}
            </div>
            <div className="sm-hint">{isEditingCompleted ? copy.scorekeeper.fixHint : copy.scorekeeper.tapHint}</div>
          </div>
          <button className="sm-close" onClick={close} aria-label={copy.scorekeeper.close}>
            <CloseIcon />
          </button>
        </div>
        <div className="sm-sheet-body">
          <div className={styles.grid} data-score-grid>
            {team("a", copy.court.teamA, t1p1, t1p2, t1, setT1, addT1)}
            {team("b", copy.court.teamB, t2p1, t2p2, t2, setT2, addT2)}
          </div>
          {askEndedEarly ? (
            <div className={styles.endedEarly}>
              <div className={styles.endedEarlyTitle}>{isImpossible ? copy.scorekeeper.checkScoreTitle : copy.scorekeeper.endedEarlyTitle}</div>
              <div className={styles.endedEarlyBody}>
                {isTie ? copy.scorekeeper.cantTie : isImpossible ? copy.scorekeeper.impossible(pointsTo) : copy.scorekeeper.unfinished}
                {copy.scorekeeper.notCountingBody}
              </div>
            </div>
          ) : isGameOver ? (
            <div className={`${styles.gameOverNote} ${isEditingCompleted ? styles.compact : ""}`} role="status">
              {copy.scorekeeper.matchOver}
            </div>
          ) : (
            showServe && (
              <div className={styles.serve}>
                {serve ? (
                  <>
                    <div className={styles.serveLine}>{copy.scorekeeper.serving(serve.name, serve.side)}</div>
                    <button className="sm-btn sm-btn-ghost sm-btn-small" onClick={onSwapReceivers}>
                      {copy.scorekeeper.swapReceivers}
                    </button>
                  </>
                ) : (
                  <>
                    <div className={styles.serveLine}>{copy.scorekeeper.whoServes}</div>
                    <div className={styles.serveChoices}>
                      {serverChoices.map((c) => (
                        <button key={c.label} className={`sm-btn sm-btn-secondary sm-btn-small ${styles.serveBtn}`} onClick={c.onPick}>
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )
          )}
          <button className={`sm-btn sm-btn-ghost sm-btn-small ${styles.cancelMatchBtn}`} onClick={onCancelMatch}>
            {isEditingCompleted ? copy.scorekeeper.deleteInstead : copy.scorekeeper.cancelInstead}
          </button>
        </div>
        {askEndedEarly ? (
          <div className={`sm-sheet-foot ${styles.footStack}`}>
            <button className="sm-btn sm-btn-primary sm-btn-block" onClick={() => saveFinal("early")}>
              {copy.scorekeeper.dontCount}
            </button>
            <div className={styles.footRow}>
              {!isTie && (
                <button className="sm-btn sm-btn-secondary sm-btn-grow" onClick={() => saveFinal("final")}>
                  {copy.scorekeeper.countFinal}
                </button>
              )}
              <button className="sm-btn sm-btn-ghost sm-btn-grow" onClick={() => setAskEndedEarly(false)}>
                {copy.scorekeeper.keepScoring}
              </button>
            </div>
          </div>
        ) : (
          <div className="sm-sheet-foot">
            <button className="sm-btn sm-btn-secondary sm-btn-grow" onClick={undo}>
              {copy.scorekeeper.undo}
            </button>
            <button className={`sm-btn sm-btn-primary ${styles.saveBtn}`} onClick={handleSave}>
              {isEditingCompleted ? copy.scorekeeper.update : copy.scorekeeper.saveFinal}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
