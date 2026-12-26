import { useState } from "react";
import { copy } from "../lib/copy";
import type { SessionStore } from "../hooks/useSessionStore";
import styles from "./AccountPanel.module.css";

type Account = SessionStore["library"]["account"];

/** Manage > Account: sign in with Google (the owner only), where the regulars and past sessions are kept, sign out, and delete
 * everything saved. Each of the three bigger choices asks first, in place. */
export function AccountPanel({ account }: { account: Account }) {
  const [asking, setAsking] = useState<"signOut" | "delete" | null>(null);
  if (!account.available) return null;
  const ask = (what: "signOut" | "delete") => setAsking((cur) => (cur === what ? null : what));

  return (
    <div className={styles.panel}>
      <div className={styles.title}>{copy.account.title}</div>
      <div className={`${styles.status} ${styles[account.status]}`} role="status">
        {account.busy ? copy.account.working : account.statusText}
      </div>

      {!account.signedIn && <div className={styles.hint}>{copy.account.hint}</div>}
      {account.signedIn && <div className={styles.hint}>{account.email ? copy.account.signedInAs(account.email) : copy.account.signedIn}</div>}
      {account.detached && <div className={styles.warn}>{copy.account.detached}</div>}
      {account.error && (
        <div className={styles.error} role="alert">
          {account.error}{" "}
          <button type="button" className={styles.linkBtn} onClick={account.onDismissError}>
            {copy.common.done}
          </button>
        </div>
      )}

      <div className={styles.actions}>
        {!account.signedIn && (
          <button type="button" className="sm-btn sm-btn-primary sm-btn-small" disabled={account.busy} onClick={() => void account.onSignIn()}>
            {copy.account.signIn}
          </button>
        )}
        {account.signedIn && account.detached && (
          <button type="button" className="sm-btn sm-btn-primary sm-btn-small" onClick={account.onSaveAgain}>
            {copy.account.saveAgain}
          </button>
        )}
        {account.signedIn && (
          <>
            <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" aria-expanded={asking === "signOut"} disabled={account.busy} onClick={() => ask("signOut")}>
              {copy.account.signOut}
            </button>
            {!account.detached && (
              <button type="button" className="sm-btn sm-btn-danger sm-btn-small" aria-expanded={asking === "delete"} disabled={account.busy} onClick={() => ask("delete")}>
                {copy.account.deleteAll}
              </button>
            )}
          </>
        )}
      </div>

      {account.switching && (
        <div className={styles.dialog} role="alertdialog" aria-label={copy.account.switchTitle}>
          <div className={styles.dialogTitle}>{copy.account.switchTitle}</div>
          <div className={styles.hint}>{copy.account.switchBody}</div>
          {account.switching.hasLiveNight && <div className={styles.warn}>{copy.account.switchLive}</div>}
          <div className={styles.actions}>
            <button type="button" className="sm-btn sm-btn-primary sm-btn-small" disabled={account.busy} onClick={() => void account.onConfirmSwitch()}>
              {copy.account.switchAction}
            </button>
            <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={account.onCancelSwitch}>
              {copy.manage.cancel}
            </button>
          </div>
        </div>
      )}

      {asking === "signOut" && (
        <div className={styles.dialog} role="alertdialog" aria-label={copy.account.signOutTitle}>
          <div className={styles.dialogTitle}>{copy.account.signOutTitle}</div>
          <div className={styles.hint}>{copy.account.signOutBody}</div>
          {account.hasLiveNight && <div className={styles.warn}>{copy.account.signOutLive}</div>}
          <div className={styles.stack}>
            <button
              type="button"
              className="sm-btn sm-btn-primary sm-btn-small"
              onClick={() => {
                setAsking(null);
                void account.onSignOut(true);
              }}
            >
              {copy.account.signOutKeep}
            </button>
            <button
              type="button"
              className="sm-btn sm-btn-danger sm-btn-small"
              onClick={() => {
                setAsking(null);
                void account.onSignOut(false);
              }}
            >
              {copy.account.signOutRemove}
            </button>
            <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => setAsking(null)}>
              {copy.manage.cancel}
            </button>
          </div>
        </div>
      )}

      {asking === "delete" && (
        <div className={styles.dialog} role="alertdialog" aria-label={copy.account.deleteTitle}>
          <div className={styles.dialogTitle}>{copy.account.deleteTitle}</div>
          <div className={styles.hint}>{copy.account.deleteBody}</div>
          <div className={styles.actions}>
            <button
              type="button"
              className="sm-btn sm-btn-danger sm-btn-small"
              onClick={() => {
                setAsking(null);
                void account.onDeleteAll();
              }}
            >
              {copy.account.deleteAction}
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
