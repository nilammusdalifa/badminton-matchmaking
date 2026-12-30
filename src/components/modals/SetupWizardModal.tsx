import { useState } from "react";
import { LevelPicker } from "../LevelPicker";
import { PlayerAddForm } from "../PlayerAddForm";
import { RegularPicker, type RegularChip } from "../RegularPicker";
import { copy } from "../../lib/copy";
import { formatSchedule } from "../../lib/locale";
import { useDialog } from "../../hooks/useDialog";
import type { SessionStore } from "../../hooks/useSessionStore";
import styles from "./SetupWizardModal.module.css";

type SetupProps = SessionStore["setup"] & { regularChips?: RegularChip[]; onPickRegular?: (id: string) => void };

export function SetupWizardModal({
  open,
  step,
  stepLabel,
  progressWidth,
  name,
  schedule,
  onNameChange,
  onScheduleChange,
  reviewName,
  reviewInProgressNote,
  namePlaceholder,
  reviewSchedule,
  reviewConsequence,
  reviewHasHistory,
  canBack,
  isLast,
  close,
  next,
  back,
  finish,
  playersCount,
  courtsCount,
  newPlayerName,
  newPlayerLevel,
  onNewPlayerNameChange,
  setNewPlayerLevel,
  onAddPlayer,
  onAddPlayers,
  rosterPlayers,
  onSavePlayer,
  onRemovePlayer,
  lastSessionCount,
  firstOpen,
  onSameAsLast,
  regularChips = [],
  onPickRegular = () => {},
  onAddCourt,
  onRemoveCourt,
  courtHours,
  onSetCourtClosesAt,
  resultMode,
  onSetResultMode,
  pointsTo,
  onSetPointsTo,
}: SetupProps) {
  const { ref, titleId } = useDialog(open, close);
  // one added player is open for fixing at a time; the draft lives here until Save
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftLevel, setDraftLevel] = useState<"A" | "B" | "C" | "D">("B");
  if (!open) return null;
  return (
    <div className={`sm-backdrop ${styles.backdrop}`}>
      <div className={`sm-sheet ${styles.sheet}`} ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="sm-sheet-head">
          <div className="sm-sheet-title" id={titleId}>
            {copy.setup.title(stepLabel)}
          </div>
          <button className="sm-close" onClick={close} aria-label={copy.setup.close}>
            ×
          </button>
        </div>
        <div className={styles.progressTrack}>
          <div className={styles.progressFill} style={{ width: progressWidth }} />
        </div>
        <div className="sm-sheet-body">

        {step === 0 && (
          <div className={styles.step}>
            {firstOpen && <div className={styles.tagline}>{copy.setup.tagline}</div>}
            <div className={styles.stepTitle}>{copy.setup.basics}</div>
            <div className={styles.stepHint}>{copy.setup.basicsHint}</div>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{copy.setup.sessionName}</span>
              <input
                className={styles.input}
                type="text"
                value={name}
                onChange={onNameChange}
                placeholder={namePlaceholder}
              />
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{copy.setup.schedule}</span>
              <input
                className={styles.input}
                type="text"
                value={schedule}
                onChange={onScheduleChange}
                placeholder={copy.setup.schedulePlaceholder}
              />
              <span className={styles.fieldHint}>{copy.setup.scheduleHint}</span>
            </label>
          </div>
        )}

        {step === 1 && (
          <div className={styles.step}>
            <div className={styles.stepTitle}>{copy.regulars.title}</div>
            <div className={styles.stepHint}>{regularChips.length > 0 ? copy.regulars.hint : copy.setup.checkInHint}</div>
            {lastSessionCount > 0 && (
              <div className={styles.sameAsLast}>
                <button type="button" className="sm-btn sm-btn-secondary" onClick={onSameAsLast}>
                  {copy.setup.sameAsLast(lastSessionCount)}
                </button>
                <div className={styles.stepHint}>{copy.setup.sameAsLastHint}</div>
              </div>
            )}
            {regularChips.length > 0 && <RegularPicker chips={regularChips} mode="setup" onPick={onPickRegular} />}
            <div className={styles.stepSub}>{regularChips.length > 0 ? copy.regulars.orAddNew : copy.setup.playersStep(playersCount)}</div>
            <PlayerAddForm
              newPlayerName={newPlayerName}
              newPlayerLevel={newPlayerLevel}
              onNewPlayerNameChange={onNewPlayerNameChange}
              setNewPlayerLevel={setNewPlayerLevel}
              onAddPlayer={onAddPlayer}
              onAddPlayers={onAddPlayers}
              addLabel={copy.manage.addPlayer}
            />
            {rosterPlayers.length > 0 && (
              <div className={styles.rosterChips} aria-label={copy.setup.playersAdded}>
                {rosterPlayers.map((p) => (
                  <button
                    type="button"
                    className={styles.rosterChip}
                    key={p.id}
                    aria-expanded={editingId === p.id}
                    aria-label={copy.regulars.tapToEdit(p.name)}
                    onClick={() => {
                      if (editingId === p.id) {
                        setEditingId(null);
                        return;
                      }
                      setEditingId(p.id);
                      setDraftName(p.name);
                      setDraftLevel(p.level);
                    }}
                  >
                    {p.name} <span className={styles.rosterChipTier}>{p.tierText}</span>
                  </button>
                ))}
              </div>
            )}
            {editingId && rosterPlayers.some((p) => p.id === editingId) && (
              <form
                className={styles.editCard}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (draftName.trim() && onSavePlayer(editingId, draftName, draftLevel)) setEditingId(null);
                }}
              >
                <input
                  className={styles.input}
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  aria-label={copy.manage.nameFor(rosterPlayers.find((p) => p.id === editingId)?.name ?? "")}
                  autoCapitalize="words"
                  autoComplete="off"
                />
                <LevelPicker value={draftLevel} onChange={setDraftLevel} />
                <div className={styles.editActions}>
                  <button type="submit" className="sm-btn sm-btn-primary sm-btn-small" disabled={!draftName.trim()}>
                    {copy.manage.save}
                  </button>
                  <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => setEditingId(null)}>
                    {copy.manage.cancel}
                  </button>
                  <button
                    type="button"
                    className="sm-btn sm-btn-danger sm-btn-small"
                    onClick={() => {
                      onRemovePlayer(editingId);
                      setEditingId(null);
                    }}
                  >
                    {copy.common.remove}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {step === 2 && (
          <div className={styles.step}>
            <div className={styles.stepTitle}>{copy.setup.courtsAndScoring}</div>
            <div className={styles.stepHint}>{copy.setup.courtsHint}</div>
            <div className={styles.courtsRow}>
              <span>{copy.setup.courtsLabel(courtsCount)}</span>
              <div className={styles.formRow}>
                <button className="sm-round" onClick={onRemoveCourt} aria-label={copy.manage.removeCourt}>
                  –
                </button>
                <button className="sm-round" onClick={onAddCourt} aria-label={copy.manage.addCourt}>
                  +
                </button>
              </div>
            </div>
            {courtsCount === 0 && <div className={styles.warnNote}>{copy.setup.addCourtWarning}</div>}
            {courtHours.length > 0 && (
              <div className={styles.field}>
                <span className={styles.fieldLabel}>{copy.setup.closingTime}</span>
                {courtHours.map((c) => (
                  <label className={styles.hoursRow} key={c.id}>
                    <span>{copy.setup.courtCloses(c.name)}</span>
                    <input className={styles.timeInput} type="time" aria-label={copy.setup.courtCloses(c.name)} value={c.closesAt} onChange={(e) => onSetCourtClosesAt(c.id, e.target.value)} />
                  </label>
                ))}
                <div className={styles.rulesNote}>{copy.setup.closingRule}</div>
              </div>
            )}
            <div className={styles.field}>
              <span className={styles.fieldLabel}>{copy.setup.howToRecord}</span>
              <div className={styles.modeGroup}>
                <button
                  type="button"
                  className={`sm-choice ${styles.modeOption}`}
                  aria-pressed={resultMode === "score"}
                  onClick={() => onSetResultMode("score")}
                >
                  {copy.setup.modeScore}
                </button>
                <button
                  type="button"
                  className={`sm-choice ${styles.modeOption}`}
                  aria-pressed={resultMode === "winner"}
                  onClick={() => onSetResultMode("winner")}
                >
                  {copy.setup.modeWinner}
                </button>
                <button
                  type="button"
                  className={`sm-choice ${styles.modeOption}`}
                  aria-pressed={resultMode === "none"}
                  onClick={() => onSetResultMode("none")}
                >
                  {copy.setup.modeNone}
                </button>
              </div>
            </div>
            {resultMode === "score" && (
              <div className={styles.field}>
                <span className={styles.fieldLabel}>{copy.setup.pointsTitle}</span>
                <div className={styles.modeGroup}>
                  {([21, 30] as const).map((to) => (
                    <button key={to} type="button" className={`sm-choice ${styles.modeOption}`} aria-pressed={pointsTo === to} onClick={() => onSetPointsTo(to)}>
                      {copy.setup.points(to)}
                    </button>
                  ))}
                </div>
                <div className={styles.rulesNote}>{copy.setup.ruleScore(pointsTo)}</div>
              </div>
            )}
            {resultMode === "winner" && <div className={styles.rulesNote}>{copy.setup.ruleWinner}</div>}
            {resultMode === "none" && <div className={styles.rulesNote}>{copy.setup.ruleNone}</div>}
          </div>
        )}

        {step === 3 && (
          <div className={styles.step}>
            <div className={styles.stepTitle}>{copy.setup.review}</div>
            <div className={styles.review}>
              <div>{copy.header.line([reviewName, formatSchedule(reviewSchedule)])}</div>
              <div>{copy.session.summary(playersCount, courtsCount)}</div>
              {courtHours.some((c) => c.closesAt) && (
                <div>{courtHours.map((c) => (c.closesAt ? copy.setup.reviewUntil(c.name, c.closesAt) : copy.setup.reviewNoClosing(c.name))).join(" · ")}</div>
              )}
              <div>{resultMode === "score" ? copy.setup.reviewScore(pointsTo) : resultMode === "winner" ? copy.setup.reviewWinner : copy.setup.reviewNone}</div>
            </div>
            {courtsCount === 0 && <div className={styles.warnNote}>{copy.setup.addCourtWarning}</div>}
            {reviewInProgressNote && (
              <div className={styles.warnNote} role="alert">
                {reviewInProgressNote}
              </div>
            )}
            {reviewHasHistory && <div className={styles.consequence}>{reviewConsequence}</div>}
          </div>
        )}

        </div>
        <div className="sm-sheet-foot">
          {canBack && (
            <button className="sm-btn sm-btn-secondary sm-btn-grow" onClick={back}>
              {copy.setup.back}
            </button>
          )}
          {isLast ? (
            <button className={`sm-btn sm-btn-primary ${styles.nextBtn}`} onClick={finish}>
              {copy.setup.start}
            </button>
          ) : (
            <button className={`sm-btn sm-btn-primary ${styles.nextBtn}`} onClick={next}>
              {copy.setup.next}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
