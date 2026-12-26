import { useState } from "react";
import { copy } from "../lib/copy";
import type { SessionStore } from "../hooks/useSessionStore";
import { LevelPicker } from "./LevelPicker";
import styles from "./RegularsScreen.module.css";

type Library = SessionStore["library"];
type Row = Library["regulars"]["rows"][number];

/** The Regulars screen in Manage: rename, change a tier, merge two entries for one person, archive or delete.
 * One row is open at a time, with one thing asked of it (edit, merge or delete). */
export function RegularsScreen({ regulars, onBack }: { regulars: Library["regulars"]; onBack: () => void }) {
  const [open, setOpen] = useState<{ id: string; mode: "edit" | "merge" | "delete" } | null>(null);
  const [draft, setDraft] = useState({ name: "", tier: "B" as Row["tier"], isHost: false, inRankings: true });
  const [mergeWith, setMergeWith] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const start = (row: Row, mode: "edit" | "merge" | "delete") => {
    setMessage(null);
    if (open?.id === row.id && open.mode === mode) {
      setOpen(null);
      return;
    }
    setOpen({ id: row.id, mode });
    setMergeWith("");
    if (mode === "edit") setDraft({ name: row.name, tier: row.tier, isHost: row.isHost, inRankings: row.inRankings });
  };

  return (
    <div className={styles.screen}>
      <div className={styles.head}>
        <button type="button" className="sm-btn sm-btn-ghost sm-btn-small" onClick={onBack}>
          ← {copy.regulars.back}
        </button>
        <h1 className={styles.title}>{copy.regulars.screenTitle}</h1>
        <span className={styles.count}>{copy.regulars.total(regulars.rows.length)}</span>
      </div>
      {regulars.rows.length === 0 && <div className={styles.empty}>{copy.regulars.none}</div>}
      <div className={styles.list}>
        {regulars.rows.map((r) => {
          const mode = open?.id === r.id ? open.mode : null;
          const others = regulars.rows.filter((x) => x.id !== r.id);
          const chosen = others.find((x) => x.id === mergeWith);
          return (
            <div className={`${styles.row} ${r.archived ? styles.archived : ""}`} key={r.id}>
              <div className={styles.rowTop}>
                <div className={styles.rowInfo}>
                  <div className={styles.name}>
                    {r.name} <span className={styles.tier}>{copy.manage.tierWord(r.tierText)}</span>
                    {r.isHost && <span className={styles.tag}>{copy.manage.hostTitle}</span>}
                    {r.archived && <span className={styles.tag}>{copy.regulars.archived}</span>}
                  </div>
                  <div className={styles.meta}>
                    {copy.regulars.nights(r.nightsPlayed)}
                    {r.lastPlayedLabel ? ` · ${copy.regulars.lastPlayed(r.lastPlayedLabel)}` : ""}
                  </div>
                </div>
              </div>
              <div className={styles.actions}>
                <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" aria-expanded={mode === "edit"} onClick={() => start(r, "edit")}>
                  {copy.regulars.edit}
                </button>
                <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" aria-expanded={mode === "merge"} onClick={() => start(r, "merge")} disabled={others.length === 0}>
                  {copy.regulars.merge}
                </button>
                <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => regulars.onArchive(r.id, !r.archived)}>
                  {r.archived ? copy.regulars.unarchive : copy.regulars.archive}
                </button>
                <button type="button" className="sm-btn sm-btn-danger sm-btn-small" aria-expanded={mode === "delete"} onClick={() => start(r, "delete")}>
                  {copy.regulars.delete}
                </button>
              </div>

              {mode === "edit" && (
                <form
                  className={styles.panel}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const result = regulars.onSave(r.id, draft);
                    if (result === "ok") setOpen(null);
                    else setMessage(result === "name-taken" ? copy.regulars.nameTaken(draft.name.trim()) : null);
                  }}
                >
                  <input
                    className={styles.input}
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    aria-label={copy.manage.nameFor(r.name)}
                    autoCapitalize="words"
                    autoComplete="off"
                  />
                  <LevelPicker value={draft.tier} onChange={(tier) => setDraft({ ...draft, tier })} />
                  {r.tierText.endsWith("?") && draft.tier === r.tier && <div className={styles.hint}>{copy.regulars.guess}</div>}
                  <label className={styles.check}>
                    <input type="checkbox" checked={draft.isHost} onChange={(e) => setDraft({ ...draft, isHost: e.target.checked })} />
                    <span>{copy.manage.hostTitle}</span>
                  </label>
                  <label className={styles.check}>
                    <input type="checkbox" checked={draft.inRankings} onChange={(e) => setDraft({ ...draft, inRankings: e.target.checked })} />
                    <span>{copy.manage.countInRankings}</span>
                  </label>
                  <div className={styles.actions}>
                    <button type="submit" className="sm-btn sm-btn-primary sm-btn-small" disabled={!draft.name.trim()}>
                      {copy.manage.save}
                    </button>
                    <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => setOpen(null)}>
                      {copy.manage.cancel}
                    </button>
                  </div>
                </form>
              )}

              {mode === "merge" && (
                <div className={styles.panel}>
                  <div className={styles.hint}>{copy.regulars.mergeHint(r.name)}</div>
                  <select className={styles.input} value={mergeWith} onChange={(e) => setMergeWith(e.target.value)} aria-label={copy.regulars.mergePick}>
                    <option value="">{copy.regulars.mergePick}</option>
                    {others.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className="sm-btn sm-btn-primary sm-btn-small"
                      disabled={!chosen}
                      onClick={() => {
                        if (!chosen) return;
                        const result = regulars.onMerge(r.id, chosen.id);
                        if (result === "ok") setOpen(null);
                        else setMessage(result === "same-match" ? copy.regulars.mergeSameMatch : result === "tonight" ? copy.regulars.mergeTonight(chosen.name) : copy.regulars.mergeSameMatch);
                      }}
                    >
                      {chosen ? copy.regulars.mergeAction(chosen.name, r.name) : copy.regulars.merge}
                    </button>
                    <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => setOpen(null)}>
                      {copy.manage.cancel}
                    </button>
                  </div>
                </div>
              )}

              {mode === "delete" && (
                <div className={styles.panel} role="alertdialog" aria-label={copy.regulars.deleteTitle(r.name)}>
                  <div className={styles.confirmTitle}>{copy.regulars.deleteTitle(r.name)}</div>
                  <div className={styles.hint}>{copy.regulars.deleteBody}</div>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className="sm-btn sm-btn-danger sm-btn-small"
                      onClick={() => {
                        regulars.onDelete(r.id);
                        setOpen(null);
                      }}
                    >
                      {copy.regulars.deleteAction}
                    </button>
                    <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => setOpen(null)}>
                      {copy.regulars.keep}
                    </button>
                  </div>
                </div>
              )}

              {message && mode && (
                <div className={styles.error} role="alert">
                  {message}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
