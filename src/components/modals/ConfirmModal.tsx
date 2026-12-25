import { useDialog } from "../../hooks/useDialog";
import type { SessionStore } from "../../hooks/useSessionStore";
import styles from "./ConfirmModal.module.css";

type ConfirmProps = SessionStore["confirm"];

export function ConfirmModal({ open, title, body, actionLabel, cancelLabel, onConfirm, close }: ConfirmProps) {
  const { ref, titleId } = useDialog(open, close);
  if (!open) return null;
  return (
    <div className={`sm-backdrop ${styles.backdrop}`}>
      <div className="sm-sheet" ref={ref} role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={titleId + "-body"} tabIndex={-1}>
        <div className={`sm-sheet-body ${styles.content}`}>
          <div className={styles.title} id={titleId}>
            {title}
          </div>
          <div className={styles.body} id={titleId + "-body"}>
            {body}
          </div>
        </div>
        <div className="sm-sheet-foot">
          <button className="sm-btn sm-btn-secondary sm-btn-grow" onClick={close}>
            {cancelLabel}
          </button>
          <button className="sm-btn sm-btn-danger-solid sm-btn-grow" onClick={onConfirm}>
            {actionLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
