import { useState } from "react";
import { copy } from "../lib/copy";
import type { SessionStore } from "../hooks/useSessionStore";
import styles from "./CohostPanel.module.css";

type Access = SessionStore["library"]["access"];

/** Manage > Share and host (inside that panel when `embedded`). The owner sees who holds the cohost seat, the PIN (the same every night until changed), and can change the
 * PIN or remove the cohost (which also makes a new PIN); each asks first. An owner who hasn't signed in is told to. The cohost
 * sees what they may and may not do. Nobody else sees this. */
export function CohostPanel({ access, embedded = false }: { access: Access; embedded?: boolean }) {
  const box = embedded ? styles.section : styles.panel;
  const [asking, setAsking] = useState<"remove" | "pin" | null>(null);

  if (access.role === "cohost") {
    return (
      <div className={box}>
        <div className={styles.title}>{copy.cohost.youAre}</div>
        <div className={styles.hint}>{copy.cohost.youAreHint}</div>
        {access.waitingForSession && <div className={styles.warn}>{copy.cohost.waitingForSession}</div>}
      </div>
    );
  }
  if (!access.canManage) return null;

  if (access.role !== "owner") {
    return (
      <div className={box}>
        <div className={styles.title}>{copy.cohost.signInFirst}</div>
        <div className={styles.hint}>{copy.cohost.signInFirstHint}</div>
      </div>
    );
  }

  const status = access.cohostJoined === null ? copy.cohost.status.unknown : access.cohostJoined ? copy.cohost.status.joined : copy.cohost.status.waiting;
  return (
    <div className={box}>
      <div className={styles.title}>{copy.cohost.title}</div>
      <div className={`${styles.status} ${access.cohostJoined ? styles.joined : ""}`} role="status">
        {status}
      </div>
      <div className={styles.pinRow}>
        <span className={styles.pinLabel}>{copy.cohost.pinTitle}</span>
        <span className={styles.pin} aria-label={copy.cohost.pinTitle}>
          {access.pin ?? "······"}
        </span>
      </div>
      <div className={styles.hint}>{copy.cohost.pinHint}</div>
      <div className={styles.actions}>
        <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" aria-expanded={asking === "pin"} disabled={!access.pin} onClick={() => setAsking(asking === "pin" ? null : "pin")}>
          {copy.cohost.changePin}
        </button>
        {access.cohostJoined && (
          <button type="button" className="sm-btn sm-btn-danger sm-btn-small" aria-expanded={asking === "remove"} onClick={() => setAsking(asking === "remove" ? null : "remove")}>
            {copy.cohost.remove}
          </button>
        )}
      </div>
      {asking === "pin" && (
        <div className={styles.dialog} role="alertdialog" aria-label={copy.cohost.changePinTitle}>
          <div className={styles.dialogTitle}>{copy.cohost.changePinTitle}</div>
          <div className={styles.hint}>{copy.cohost.changePinBody}</div>
          <div className={styles.actions}>
            <button
              type="button"
              className="sm-btn sm-btn-primary sm-btn-small"
              onClick={() => {
                setAsking(null);
                void access.onChangePin();
              }}
            >
              {copy.cohost.changePinAction}
            </button>
            <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => setAsking(null)}>
              {copy.manage.cancel}
            </button>
          </div>
        </div>
      )}
      {asking === "remove" && (
        <div className={styles.dialog} role="alertdialog" aria-label={copy.cohost.removeTitle}>
          <div className={styles.dialogTitle}>{copy.cohost.removeTitle}</div>
          <div className={styles.hint}>{copy.cohost.removeBody}</div>
          <div className={styles.actions}>
            <button
              type="button"
              className="sm-btn sm-btn-danger sm-btn-small"
              onClick={() => {
                setAsking(null);
                void access.onRemoveCohost();
              }}
            >
              {copy.cohost.removeAction}
            </button>
            <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => setAsking(null)}>
              {copy.manage.cancel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
