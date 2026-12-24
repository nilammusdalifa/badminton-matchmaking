import { useDialog } from "../../hooks/useDialog";
import type { SessionStore } from "../../hooks/useSessionStore";
import styles from "./ConfirmModal.module.css";

type ConfirmProps = SessionStore["confirm"];

export function ConfirmModal({ open, title, body, actionLabel, cancelLabel, onConfirm, close }: ConfirmProps) {
  const { ref, titleId } = useDialog(open, close);
  if (!open) return null;
  return (
    <div className={styles.backdrop}>
      <div className={styles.dialog} ref={ref} role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={titleId + "-body"} tabIndex={-1}>
        <div className={styles.title} id={titleId}>
          {title}
        </div>
        <div className={styles.body} id={titleId + "-body"}>
          {body}
        </div>
        <div className={styles.footer}>
          <button className={styles.cancelBtn} onClick={close}>
            {cancelLabel}
          </button>
          <button className={styles.confirmBtn} onClick={onConfirm}>
            {actionLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
