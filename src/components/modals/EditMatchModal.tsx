import { copy } from "../../lib/copy";
import type { SessionStore } from "../../hooks/useSessionStore";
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
  onT1AChange,
  onT1BChange,
  onT2AChange,
  onT2BChange,
  onStart,
  onAutoFill,
  close,
  warnings,
}: EditMatchProps) {
  if (!open) return null;
  return (
    <div className={styles.backdrop}>
      <div className={styles.dialog}>
        <div className={styles.head}>
          <div className={styles.headTitle}>{title}</div>
          <button className={styles.closeBtn} onClick={close} aria-label={copy.editMatch.close}>
            ×
          </button>
        </div>
        <div className={styles.hintRow}>
          <div className={styles.hint}>{copy.editMatch.hint}</div>
          <button className={styles.autoFillBtn} onClick={onAutoFill}>
            {copy.editMatch.autoFill}
          </button>
        </div>
        <div className={styles.grid}>
          <div className={styles.teamCol}>
            <span className={`${styles.teamLabel} ${styles.a}`}>{copy.court.teamA}</span>
            <select
              className={styles.select}
              aria-label={copy.editMatch.slotLabel(copy.court.teamA, 1)}
              value={t1A}
              onChange={onT1AChange}>
              <option value="">{copy.editMatch.choose}</option>
              {editablePlayers.map((ep) => (
                <option value={ep.id} key={ep.id}>
                  {ep.name}
                </option>
              ))}
            </select>
            <select
              className={styles.select}
              aria-label={copy.editMatch.slotLabel(copy.court.teamA, 2)}
              value={t1B}
              onChange={onT1BChange}>
              <option value="">{copy.editMatch.choose}</option>
              {editablePlayers.map((ep) => (
                <option value={ep.id} key={ep.id}>
                  {ep.name}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.teamCol}>
            <span className={`${styles.teamLabel} ${styles.b}`}>{copy.court.teamB}</span>
            <select
              className={styles.select}
              aria-label={copy.editMatch.slotLabel(copy.court.teamB, 1)}
              value={t2A}
              onChange={onT2AChange}>
              <option value="">{copy.editMatch.choose}</option>
              {editablePlayers.map((ep) => (
                <option value={ep.id} key={ep.id}>
                  {ep.name}
                </option>
              ))}
            </select>
            <select
              className={styles.select}
              aria-label={copy.editMatch.slotLabel(copy.court.teamB, 2)}
              value={t2B}
              onChange={onT2BChange}>
              <option value="">{copy.editMatch.choose}</option>
              {editablePlayers.map((ep) => (
                <option value={ep.id} key={ep.id}>
                  {ep.name}
                </option>
              ))}
            </select>
          </div>
        </div>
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
        <div className={styles.footer}>
          <button className={styles.cancelBtn} onClick={close}>
            {copy.editMatch.cancel}
          </button>
          <button className={styles.startBtn} onClick={onStart}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
