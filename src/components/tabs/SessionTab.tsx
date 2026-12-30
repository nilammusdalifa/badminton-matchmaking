import { useEffect, useRef, useState } from "react";
import { CourtCard } from "../CourtCard";
import { ConfirmTiersCard } from "../ConfirmTiersCard";
import { TierCheckCard } from "../TierCheckCard";
import { ScoresToAddCard } from "../ScoresToAddCard";
import { WinMark } from "../WinMark";
import { copy } from "../../lib/copy";
import { avatarStyle } from "../../lib/playerColor";
import { youStatus } from "../../lib/youStatus";
import type { SessionStore } from "../../hooks/useSessionStore";
import styles from "./SessionTab.module.css";

type SessionTabProps = SessionStore["session"] & {
  hideTier?: boolean;
  /** View-only (a Player on a shared link): information only, no editing controls rendered. */
  readOnly?: boolean;
  onSeeAllMatches?: () => void;
  /** Rankings, for the final standings shown once the session has ended. */
  rankings: SessionStore["rankings"]["rankingsVM"];
  onSeeRankings?: () => void;
  /** Who this viewer says they are ("Who are you?"); highlights them in the queue. */
  youId?: string | null;
  onSetYou?: (id: string | null) => void;
  /** The link of a session just started: shown at the top with a copy button until dismissed. */
  newLink?: SessionStore["library"]["newLink"];
};

export function SessionTab({
  playersCount,
  courtsCount,
  playingCount,
  readyWaitingCount,
  pausedCount,
  expectedCount,
  hasExpected,
  onCheckInAll,
  onAddPlayers,
  courtsVM,
  queueVM,
  plannedIds,
  waitingVM,
  waitingCount,
  hasNotInRotation,
  notInRotationVM,
  recentResultsVM,
  sessionHealth,
  gamesPlayedVM,
  fewPlayersHint,
  scheduleOver,
  scheduleEndLabel,
  playerOptions,
  tierChecks,
  onConfirmAllTiers,
  confirmTiers = [],
  guessesCountInFull = false,
  onConfirmListed = () => {},
  tiersReviewOpen = false,
  onReviewTiers = () => {},
  onCloseTiersReview = () => {},
  newLink = null,
  scoresToAdd,
  hideTier,
  readOnly,
  onSeeAllMatches,
  rankings,
  onSeeRankings,
  youId,
  onSetYou,
}: SessionTabProps) {
  // The "Games played" card is collapsed until asked for; the strip under
  // Waiting opens it and brings it into view.
  const [gamesOpen, setGamesOpen] = useState(false);
  const gamesRef = useRef<HTMLDivElement>(null);
  // The umpire opens one queue row at a time to reach Skip next and Rest.
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  // A player who leaves the queue (a match starts) must not come back with their row already open.
  useEffect(() => {
    if (openRowId && !waitingVM.some((w) => w.id === openRowId)) setOpenRowId(null);
  }, [openRowId, waitingVM]);
  const showGames = () => {
    setGamesOpen(true);
    requestAnimationFrame(() => gamesRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
  };

  // A viewer only sees "ended" once the schedule has passed; the umpire's own
  // screen keeps running as it always did (it has End Session for that).
  const ended = Boolean(readOnly && scheduleOver);
  const you = readOnly && youId ? playerOptions.find((p) => p.id === youId) : undefined;
  const yourCourt = you ? courtsVM.find((c) => c.match && [c.match.t1p1, c.match.t1p2, c.match.t2p1, c.match.t2p2].includes(you.name)) : undefined;
  // why the plan skipped them; "Plays next" / "Plays in the match after" aren't a reason for being passed over
  const yourReason = you ? waitingVM.find((w) => w.id === you.id)?.reason : null;
  const yourStatus = you
    ? youStatus(you.id, {
        ...(yourReason && yourReason !== copy.session.why.next && yourReason !== copy.session.why.after ? { reason: yourReason } : {}),
        waitingIds: waitingVM.map((w) => w.id),
        plannedIds,
        playingCourt: yourCourt?.name ?? null,
        resting: notInRotationVM.some((n) => n.id === you.id),
        ended,
      })
    : null;

  const finalRanked = rankings.filter((r) => r.section === "ranked");

  const youPicker = readOnly && playerOptions.length > 0 && onSetYou && (
    <div className={styles.youRow}>
      <label className={styles.youLabel} htmlFor="who-are-you">
        {copy.session.whoAreYou}
      </label>
      <select id="who-are-you" className={styles.youSelect} value={you?.id ?? ""} onChange={(e) => onSetYou(e.target.value || null)}>
        <option value="">{copy.session.pickYourName}</option>
        {playerOptions.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {yourStatus && (
        <div className={styles.youStatus} role="status">
          <span>{yourStatus}</span>
          {you && waitingVM.some((w) => w.id === you.id) && (
            <button
              type="button"
              className={`sm-btn sm-btn-secondary sm-btn-small ${styles.findMe}`}
              onClick={() => document.querySelector("[data-you-row]")?.scrollIntoView({ behavior: "smooth", block: "center" })}
            >
              {copy.session.findMe}
            </button>
          )}
        </div>
      )}
    </div>
  );

  const resultsPanel = (
    <div className={styles.panel}>
      <div className={styles.panelTitle}>{ended ? copy.session.finalResults : copy.session.recentResults}</div>
      {recentResultsVM.length === 0 ? (
        <div className={styles.emptyNote}>{copy.session.noResults}</div>
      ) : (
        <div className={styles.list}>
          {recentResultsVM.map((r, i) => {
            const isTie = r.winner === null && r.resultMode === "score";
            return (
              <div className={styles.resultRow} key={i}>
                <span className={`${styles.resultTeam} ${r.winner === "t1" ? styles.winner : r.winner === null ? styles.tie : styles.loser}`}>
                  {r.winner === "t1" && <WinMark />}
                  {r.t1Names}
                </span>
                <span className={styles.resultScore}>
                  {r.scorePending ? "–" : r.resultMode === "score" ? r.score : r.resultMode === "winner" ? copy.session.final : copy.session.played}
                  {isTie && !r.notCounted && <span className={styles.tieTag}>{copy.session.tied}</span>}
                  {r.scorePending ? <span className={styles.tieTag}>{copy.court.scoreNeeded}</span> : r.notCounted && <span className={styles.tieTag}>{copy.session.notCounted}</span>}
                </span>
                <span
                  className={`${styles.resultTeam} ${styles.resultTeamRight} ${r.winner === "t2" ? styles.winner : r.winner === null ? styles.tie : styles.loser}`}
                >
                  {r.winner === "t2" && <WinMark />}
                  {r.t2Names}
                </span>
              </div>
            );
          })}
          {onSeeAllMatches && (
            <button className={`sm-btn sm-btn-ghost sm-btn-block ${styles.seeAll}`} onClick={onSeeAllMatches}>
              {copy.session.seeAllMatches}
            </button>
          )}
        </div>
      )}
    </div>
  );

  const gamesPanel = (
    <div className={styles.panel} ref={gamesRef}>
      <button className={styles.gamesHead} onClick={() => setGamesOpen((o) => !o)} aria-expanded={gamesOpen}>
        <span className={styles.gamesTitle}>{copy.session.fewestMatches}</span>
        <span className={styles.gamesAvg}>
          {copy.session.avg(gamesPlayedVM.average, gamesPlayedVM.behind)}
          <span className={`${styles.chevron} ${gamesOpen ? styles.chevronOpen : ""}`} aria-hidden="true">
            ›
          </span>
        </span>
      </button>
      {gamesOpen && (
        <div className={styles.gamesList}>
          {gamesPlayedVM.rows.map((r, i) => (
            <div className={styles.gamesRow} key={i}>
              <span className={styles.gamesCount}>{r.games}</span>
              <span className={styles.gamesNames}>{r.text}</span>
              {r.status && <span className={styles.gamesStatus}>{r.status}</span>}
              {r.warn && (
                <span className={styles.gamesWarn} role="img" aria-label={copy.session.twoBehind}>
                  ⚠
                </span>
              )}
            </div>
          ))}
          {gamesPlayedVM.rows.length === 0 && <div className={styles.emptyNote}>{copy.session.noPlayers}</div>}
        </div>
      )}
    </div>
  );

  if (ended) {
    return (
      <>
        <div className={styles.section}>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>{copy.session.ended}</h1>
            <span className={styles.subtitle}>{copy.session.summary(playersCount, courtsCount)}</span>
          </div>
          <div className={styles.endedNote}>{copy.session.endedNote(scheduleEndLabel)}</div>
          {youPicker}
        </div>

        <div className={styles.panel}>
          <div className={styles.panelTitle}>{copy.session.finalRankings}</div>
          {finalRanked.length === 0 ? (
            <div className={styles.emptyNote}>{copy.session.noRanked}</div>
          ) : (
            <ol className={styles.finalList}>
              {finalRanked.map((r) => (
                <li className={`${styles.finalRow} ${r.id === you?.id ? styles.youRowHighlight : ""}`} key={r.id}>
                  <span className={styles.finalRank}>{r.medal ? ["", "🥇", "🥈", "🥉"][r.medal] : r.rank}</span>
                  <span className={styles.avatar} style={avatarStyle(r.name)}>
                    {r.initials}
                  </span>
                  <span className={styles.finalName}>
                    {r.name}
                    {r.id === you?.id && <span className={styles.youTag}>{copy.session.youTag}</span>}
                  </span>
                  <span className={styles.finalRecord}>
                    {copy.rankings.summary(r.wins, r.losses, r.winPct)} · <strong>{r.score}</strong>
                  </span>
                </li>
              ))}
            </ol>
          )}
          {onSeeRankings && (
            <button className={`sm-btn sm-btn-ghost sm-btn-block ${styles.seeAll}`} onClick={onSeeRankings}>
              {copy.session.seeFullRankings}
            </button>
          )}
        </div>

        {resultsPanel}
        {gamesPanel}
      </>
    );
  }

  return (
    <div className={styles.layout}>
      <div className={styles.mainCol}>
      {!readOnly && newLink && (
        <section className={styles.newLinkCard} aria-labelledby="new-link-title">
          <div className={styles.newLinkTitle} id="new-link-title">
            {copy.newLink.title}
          </div>
          <div className={styles.newLinkBody}>{copy.newLink.body}</div>
          <div className={styles.newLinkUrl}>{newLink.url}</div>
          <div className={styles.newLinkActions}>
            <button type="button" className="sm-btn sm-btn-primary sm-btn-small" onClick={newLink.onCopy}>
              {copy.newLink.copy}
            </button>
            <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={newLink.onDismiss}>
              {copy.common.done}
            </button>
          </div>
        </section>
      )}
      {!readOnly && <ConfirmTiersCard rows={confirmTiers} guessesCountInFull={guessesCountInFull} onConfirmAll={onConfirmListed} reviewOpen={tiersReviewOpen} onReview={onReviewTiers} onCloseReview={onCloseTiersReview} />}
      <div className={styles.section}>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>{copy.session.live}</h1>
          <span className={styles.subtitle}>{copy.session.summary(playersCount, courtsCount)}</span>
        </div>
        <div className={styles.chips}>
          <span className={`${styles.chip} ${styles.chipPlaying}`}>
            <span className={styles.chipDot} aria-hidden="true" />
            {copy.session.chipPlaying(playingCount)}
          </span>
          <span className={`${styles.chip} ${styles.chipWaiting}`}>{copy.session.chipQueue(readyWaitingCount)}</span>
          <span className={`${styles.chip} ${styles.chipPaused}`}>{copy.session.chipResting(pausedCount)}</span>
        </div>
        {playersCount === 0 && !readOnly && (
          <button type="button" className="sm-btn sm-btn-primary sm-btn-block" onClick={onAddPlayers}>
            {copy.session.addPlayers}
          </button>
        )}
        {fewPlayersHint && !readOnly && <div className={styles.hintNote}>{fewPlayersHint}</div>}
        {hasExpected && (
          <div className={styles.checkInBanner}>
            <span className={styles.checkInText}>{copy.session.notCheckedIn(expectedCount)}</span>
            {!readOnly && (
              <button className="sm-btn sm-btn-primary sm-btn-small" onClick={onCheckInAll}>
                {copy.session.checkInAll}
              </button>
            )}
          </div>
        )}
        {youPicker}
      </div>

      {courtsVM.length > 0 ? (
        <div className={styles.courtsGrid}>
          {courtsVM.map((court) => (
            <CourtCard key={court.id} court={court} readOnly={readOnly} />
          ))}
        </div>
      ) : (
        <div className={styles.panel}>
          <div className={styles.emptyNote}>
            {readOnly ? copy.session.noCourts : copy.session.noCourtsUmpire}
          </div>
        </div>
      )}

      {!readOnly &&
        queueVM.map((q) => (
          <div className={styles.upNextPanel} key={q.index}>
            <div className={styles.upNextHeading}>
              {q.label}
              {!q.locked && ` · ${copy.session.mayChange}`}
              {q.detail && <span className={styles.queueDetail}> · {q.detail}</span>}
            </div>
            <div className={styles.upNextTeams}>
              <span className={styles.upNextTeamA}>{q.team1Label}</span> <span className={styles.upNextVs}>vs</span>{" "}
              <span className={styles.upNextTeamB}>{q.team2Label}</span>
            </div>
            <div className={styles.upNextReason}>{q.reason}</div>
            <div className={styles.queueActions}>
              <button className="sm-btn sm-btn-secondary sm-btn-small" onClick={q.onShuffle}>
                {copy.session.shuffle}
              </button>
              {q.onEdit && (
                <button className="sm-btn sm-btn-secondary sm-btn-small" onClick={q.onEdit}>
                  {copy.session.edit}
                </button>
              )}
            </div>
          </div>
        ))}

      {!readOnly && <ScoresToAddCard rows={scoresToAdd} />}
      {!readOnly && <TierCheckCard checks={tierChecks} onConfirmAll={onConfirmAllTiers} />}
      </div>

      <div className={styles.sideCol}>
      <div className={styles.panel}>
        <div className={styles.panelTitle}>{copy.session.queueTitle(waitingCount)}</div>
        {readOnly && queueVM.length > 0 && (
          <div className={styles.previewCard}>
            <div className={styles.previewLabel}>
              {queueVM[0].next ? copy.session.upNext : copy.session.then}
              {!queueVM[0].locked && ` · ${copy.session.mayChange}`}
            </div>
            <div className={styles.previewTeams}>
              {queueVM[0].team1Label} <span className={styles.upNextVs}>{copy.matches.vs}</span> {queueVM[0].team2Label}
            </div>
          </div>
        )}
        {sessionHealth.hasWarning && sessionHealth.longestWaitName && (
          <div className={`${styles.healthStrip} ${styles.healthWarning}`}>
            <span>{copy.session.longestWait(sessionHealth.longestWaitName, sessionHealth.longestWaitMatches)}</span>
            <button className="sm-link" onClick={showGames}>
              {copy.session.matchesPlayedLink(sessionHealth.minPlayed, sessionHealth.maxPlayed)}
            </button>
          </div>
        )}
        {waitingCount === 0 && !hasNotInRotation ? (
          <div className={styles.emptyNote}>{copy.session.queueEmpty}</div>
        ) : (
          <div className={styles.list}>
            {!readOnly && waitingVM.length > 0 && (
              <div className={styles.emptyNote}>{copy.session.queueHint}</div>
            )}
            {waitingVM.map((w, i) => {
              const position = copy.session.position(i);
              const stats = copy.session.queueMeta(w.skipped, w.games, w.hasStreak ? w.consec : 0);
              const isYou = w.id === you?.id;
              const open = !readOnly && openRowId === w.id;
              // "Plays next" repeats the tag beside it, so only the other reasons get words
              const reasonText = w.reason && w.reason !== w.note && w.reason !== copy.session.why.next && w.reason !== copy.session.why.after ? w.reason : null;
              const tagText = w.queueTag ? (w.queueTag === copy.session.upNext ? copy.session.inNextMatch : copy.session.inMatchAfter) : null;
              const detail = copy.session.dotJoin([w.note, reasonText].filter((t): t is string => Boolean(t)));
              const content = (
                <>
                  <span className={styles.queueLine}>
                    <span className={styles.queuePos}>{position}</span>
                    <span className={styles.queueAvatar} style={avatarStyle(w.name)}>
                      {w.initials}
                    </span>
                    {/* Only the name can be cut short; the tier stays whole. */}
                    <span className={styles.queueName}>
                      <span className={styles.queueNameText}>{w.name}</span>
                      {!hideTier && <span className={styles.waitingLevel}>{copy.session.nameTier(w.level)}</span>}
                    </span>
                    {isYou && <span className={styles.youTag}>{copy.session.youTag}</span>}
                  </span>
                  {/* Line 2: the tag and reason on the left (the reason may be cut short),
                      the numbers on the right (never cut). */}
                  <span className={styles.queueLine2}>
                    {tagText && <span className={styles.queueTagInline}>{tagText}</span>}
                    {detail && <span className={styles.queueDetailText}>{detail}</span>}
                    <span className={styles.queueStats}>{stats}</span>
                  </span>
                </>
              );
              return (
                <div className={`${styles.queueRow} ${isYou ? styles.youRowHighlight : ""}`} data-queue-row data-you-row={isYou || undefined} key={w.id}>
                  {readOnly ? (
                    <div className={styles.queueMain}>{content}</div>
                  ) : (
                    <button
                      type="button"
                      className={`${styles.queueMain} ${styles.queueMainBtn}`}
                      aria-expanded={open}
                      onClick={() => setOpenRowId(open ? null : w.id)}
                    >
                      {content}
                      <span className="srOnly">{copy.session.rowActionsHint}</span>
                    </button>
                  )}
                  {open && (
                    <div className={styles.waitingActions}>
                      <button
                        className="sm-btn sm-btn-secondary sm-btn-small"
                        onClick={() => {
                          setOpenRowId(null);
                          w.onSkip();
                        }}
                      >
                        {copy.session.skipNext}
                      </button>
                      <button
                        className="sm-btn sm-btn-secondary sm-btn-small"
                        onClick={() => {
                          setOpenRowId(null);
                          w.onPause();
                        }}
                      >
                        {copy.session.rest}
                      </button>
                      {w.onToggleWatch && (
                        <button
                          className="sm-btn sm-btn-secondary sm-btn-small"
                          onClick={() => {
                            setOpenRowId(null);
                            w.onToggleWatch?.();
                          }}
                        >
                          {w.watching ? copy.session.stopWatching : copy.session.keepWatching}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {hasNotInRotation &&
              notInRotationVM.map((n) => (
                <div className={styles.notInRotationRow} key={n.id}>
                  <div className={styles.notInRotationName}>
                    {n.name} · {n.tag}
                  </div>
                  {!readOnly && (
                    <button className="sm-btn sm-btn-secondary sm-btn-small" onClick={n.onAction}>
                      {n.actionLabel}
                    </button>
                  )}
                </div>
              ))}
          </div>
        )}
      </div>

      {gamesPanel}
      {resultsPanel}
      </div>
    </div>
  );
}
