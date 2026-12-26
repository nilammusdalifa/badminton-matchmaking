import { useState } from "react";
import { copy } from "../lib/copy";
import type { SessionStore } from "../hooks/useSessionStore";
import styles from "./RecentlyDeletedScreen.module.css";

type Deleted = SessionStore["library"]["deleted"];

/** Manage > Recently deleted: regulars and past sessions deleted in the last 30 days, each with "Bring back". */
export function RecentlyDeletedScreen({ deleted, onBack }: { deleted: Deleted; onBack: () => void }) {
  const [message, setMessage] = useState<string | null>(null);
  const back = (kind: "regular" | "session", id: string, name: string) => {
    const result = deleted.onRestore(kind, id);
    setMessage(result === "name-taken" ? copy.deleted.nameTaken(name) : null);
  };
  return (
    <div className={styles.screen}>
      <div className={styles.head}>
        <button type="button" className="sm-btn sm-btn-ghost sm-btn-small" onClick={onBack}>
          ← {copy.deleted.back}
        </button>
        <h1 className={styles.title}>{copy.deleted.title}</h1>
        <div className={styles.note}>{copy.deleted.openHint}</div>
      </div>
      {message && (
        <div className={styles.error} role="alert">
          {message}
        </div>
      )}
      {deleted.count === 0 && <div className={styles.note}>{copy.deleted.empty}</div>}
      {deleted.regulars.length > 0 && (
        <section className={styles.group} aria-label={copy.deleted.regulars}>
          <div className={styles.groupTitle}>{copy.deleted.regulars}</div>
          {deleted.regulars.map((r) => (
            <div className={styles.row} key={r.id}>
              <div className={styles.info}>
                <div className={styles.name}>
                  {r.name} <span className={styles.tier}>{copy.manage.tierWord(r.tierText)}</span>
                </div>
                <div className={styles.meta}>
                  {copy.deleted.deletedOn(r.deletedLabel)} · {copy.deleted.daysLeft(r.daysLeft)}
                </div>
              </div>
              <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => back("regular", r.id, r.name)}>
                {copy.deleted.restore}
              </button>
            </div>
          ))}
        </section>
      )}
      {deleted.sessions.length > 0 && (
        <section className={styles.group} aria-label={copy.deleted.sessions}>
          <div className={styles.groupTitle}>{copy.deleted.sessions}</div>
          {deleted.sessions.map((n) => (
            <div className={styles.row} key={n.id}>
              <div className={styles.info}>
                <div className={styles.name}>{n.name}</div>
                <div className={styles.meta}>
                  {n.dateLabel} · {copy.deleted.deletedOn(n.deletedLabel)} · {copy.deleted.daysLeft(n.daysLeft)}
                </div>
              </div>
              <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => back("session", n.id, n.name)}>
                {copy.deleted.restore}
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
