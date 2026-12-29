import { copy } from "../../lib/copy";
import { useDialog } from "../../hooks/useDialog";
import type { SessionStore } from "../../hooks/useSessionStore";
import type { EditSlot } from "../../types.viewmodel";
import styles from "./EditMatchModal.module.css";

type EditMatchProps = SessionStore["editMatch"];

export function EditMatchModal({
  open,
  title,
  confirmLabel,
  editablePlayers,
  t1A,
  t1B,
  t2A,
  t2B,
  onPickPlayer,
  onClearSlot,
  onStart,
  onAutoFill,
  close,
  warnings,
  teamNote,
  endsRunningNote,
  finishingLabel,
  showAutoFill,
  plannedChoices,
}: EditMatchProps) {
  const { ref, titleId } = useDialog(open, close);
  if (!open) return null;
  const placed = [t1A, t1B, t2A, t2B];
  const nameOf = (id: string) => editablePlayers.find((p) => p.id === id)?.name ?? "";
  const tierOf = (id: string) => editablePlayers.find((p) => p.id === id)?.tier ?? "";
  const nameButton = (p: { id: string; name: string; tier: string }) => (
    <button
      type="button"
      key={p.id}
      className="sm-choice"
      aria-pressed={placed.includes(p.id)}
      onClick={() => onPickPlayer(p.id)}>
      <span className={styles.choiceName}>{p.name}</span>{" "}
      <span className={styles.tier}>{p.tier}</span>
    </button>
  );
  const slot = (key: EditSlot, id: string, team: string, n: number) => (
    <button
      type="button"
      key={key}
      className={`${styles.slot} ${id ? styles.slotFilled : ""}`}
      aria-label={id ? copy.editMatch.slotFilled(team, n, nameOf(id), tierOf(id)) : copy.editMatch.slotLabel(team, n)}
      onClick={() => onClearSlot(key)}>
      {id ? (
        <>
          <span className={styles.slotName}>{nameOf(id)}</span>{" "}
          <span className={styles.tier}>{tierOf(id)}</span>
        </>
      ) : (
        copy.editMatch.choose
      )}
    </button>
  );
  return (
    <div className={`sm-backdrop ${styles.backdrop}`}>
      <div className="sm-sheet" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="sm-sheet-head">
          <div className="sm-sheet-title" id={titleId}>
            {title}
          </div>
          <button className="sm-close" onClick={close} aria-label={copy.editMatch.close}>
            ×
          </button>
        </div>
        <div className="sm-sheet-body">
        <div className={styles.hintRow}>
          <div className={styles.hint}>{copy.editMatch.hint}</div>
          {showAutoFill && (
            <button className={`sm-btn sm-btn-secondary sm-btn-small ${styles.autoFillBtn}`} onClick={onAutoFill}>
              {copy.editMatch.autoFill}
            </button>
          )}
        </div>
        {endsRunningNote && <div className={styles.endsNote}>{endsRunningNote}</div>}
        <div className={styles.grid}>
          <div className={styles.teamCol}>
            <span className={`${styles.teamLabel} ${styles.a}`}>{copy.court.teamA}</span>
            {slot("t1A", t1A, copy.court.teamA, 1)}
            {slot("t1B", t1B, copy.court.teamA, 2)}
          </div>
          <div className={styles.teamCol}>
            <span className={`${styles.teamLabel} ${styles.b}`}>{copy.court.teamB}</span>
            {slot("t2A", t2A, copy.court.teamB, 1)}
            {slot("t2B", t2B, copy.court.teamB, 2)}
          </div>
        </div>
        {teamNote && (
          <div className={styles.teamNote} aria-live="polite">
            {teamNote}
          </div>
        )}
        <div className={styles.names}>
          {editablePlayers.filter((p) => !p.finishing && !p.busy).map(nameButton)}
          {finishingLabel && editablePlayers.some((p) => p.finishing) && <div className={styles.finishingLabel}>{finishingLabel}</div>}
          {editablePlayers.filter((p) => p.finishing).map(nameButton)}
          {editablePlayers.some((p) => p.busy) && <div className={styles.finishingLabel}>{copy.editMatch.stillPlaying}</div>}
          {editablePlayers
            .filter((p) => p.busy)
            .map((p) => (
              <button type="button" key={p.id} className={`sm-choice ${styles.busyChoice}`} disabled aria-pressed={false}>
                <span className={styles.choiceName}>{p.name}</span>{" "}
                <span className={styles.tier}>{p.tier}</span>{" "}
                <span className={styles.busyReason}>{p.busy}</span>
              </button>
            ))}
        </div>
        {plannedChoices.length > 0 && (
          <div className={styles.planned}>
            <div className={styles.plannedTitle}>{copy.editMatch.plannedTitle}</div>
            {plannedChoices.map((c) => (
              <button type="button" key={c.index} className={`sm-btn sm-btn-secondary ${styles.plannedBtn}`} disabled={c.disabled} onClick={c.onUse}>
                <span className={styles.plannedKind}>{copy.editMatch.plannedKind(c.kind)}</span>
                <span>{c.names}</span>
                {c.disabled && <span className={styles.plannedBusy}>{copy.editMatch.plannedBusy}</span>}
              </button>
            ))}
          </div>
        )}
        {warnings.length > 0 && (
          <div className={styles.warn} role="status">
            <div className={styles.warnTitle}>{copy.editMatch.warnTitle}</div>
            <ul className={styles.warnList}>
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        )}
        </div>
        <div className="sm-sheet-foot">
          <button className="sm-btn sm-btn-secondary sm-btn-grow" onClick={close}>
            {copy.editMatch.cancel}
          </button>
          <button className={`sm-btn sm-btn-primary ${styles.startBtn}`} onClick={onStart}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
