import styles from "./Toast.module.css";

interface ToastProps {
  message: string | null;
  /** A sheet is open, so the message moves to the top of the screen instead of covering the sheet's text and buttons. */
  aboveSheet?: boolean;
  /** An action offered with the message, such as Undo. */
  undo?: { label: string; run: () => void } | null;
}

export function Toast({ message, aboveSheet = false, undo = null }: ToastProps) {
  // The status area stays on the page whether or not there is a message: a screen reader only announces what
  // appears inside a status area that was already there.
  return (
    <div role="status">
      {message && (
        <div className={`${styles.toast} ${aboveSheet ? styles.top : ""} ${undo ? styles.withAction : ""}`} data-placement={aboveSheet ? "top" : "bottom"}>
          <span>{message}</span>
          {undo && (
            <button type="button" className={styles.action} onClick={undo.run}>
              {undo.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
