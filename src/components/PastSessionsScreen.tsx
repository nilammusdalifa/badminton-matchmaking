import { useState } from "react";
import { copy } from "../lib/copy";
import type { SessionStore } from "../hooks/useSessionStore";
import styles from "./PastSessionsScreen.module.css";

type Past = SessionStore["library"]["past"];

/** Past sessions in Manage: the nights already played, newest first. Opening one shows its final rankings and every match,
 * read-only, with "Copy link" and "Delete" (which asks first). */
export function PastSessionsScreen({ past, onBack, onSplitCosts }: { past: Past; onBack: () => void; onSplitCosts?: (nightId: string) => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const detail = openId ? past.detail(openId) : null;

  if (openId && detail) {
    return (
      <div className={styles.screen}>
        <div className={styles.head}>
          <button type="button" className="sm-btn sm-btn-ghost sm-btn-small" onClick={() => { setOpenId(null); setAsking(false); }}>
            ← {copy.past.backToList}
          </button>
          <h1 className={styles.title}>{detail.name}</h1>
          <div className={styles.meta}>{[detail.dateLabel, detail.schedule].filter(Boolean).join(" · ")}</div>
          {detail.summaryOnly && <span className={styles.tag}>{copy.past.summaryOnly}</span>}
        </div>

        {detail.summaryOnly && <div className={styles.note}>{copy.past.summaryNote}</div>}

        <section className={styles.panel} aria-label={copy.past.rankings}>
          <div className={styles.panelTitle}>{copy.past.rankings}</div>
          {detail.rankings.length === 0 ? (
            <div className={styles.note}>{copy.past.noWinner}</div>
          ) : (
            <ol className={styles.rankList}>
              {detail.rankings.map((r, i) => (
                <li key={i} className={`${styles.rankRow} ${r.ranked ? "" : styles.unranked}`}>
                  <span className={styles.rank}>{r.rank ?? "–"}</span>
                  <span className={styles.rankName}>{r.name}</span>
                  <span className={styles.record}>
                    {r.record}
                    {r.score !== null && <span className={styles.score}> · {copy.past.scoreIs(r.score)}</span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {!detail.summaryOnly && detail.rankings.some((r) => !r.ranked) && <div className={styles.note}>{copy.past.notRanked}</div>}
        </section>

        {!detail.summaryOnly && (
          <section className={styles.panel} aria-label={copy.past.matches}>
            <div className={styles.panelTitle}>{copy.past.matches}</div>
            {detail.matches.length === 0 ? (
              <div className={styles.note}>{copy.past.noMatches}</div>
            ) : (
              <ul className={styles.matchList}>
                {detail.matches.map((m) => (
                  <li key={m.id} className={styles.matchRow}>
                    <div className={styles.matchHead}>{copy.past.matchLine(m.num, m.courtName)}</div>
                    <div className={styles.matchTeams}>
                      {m.team1} <span className={styles.vs}>{copy.matches.vs}</span> {m.team2}
                    </div>
                    <div className={styles.matchScore}>{m.score}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section className={styles.panel}>
          <div className={styles.actions}>
            {detail.canShareRankings && (
              <button type="button" className="sm-btn sm-btn-primary sm-btn-small" onClick={() => past.onShareRankings(detail.id)}>
                {copy.past.shareRankings}
              </button>
            )}
            {onSplitCosts && !detail.summaryOnly && (
              <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => onSplitCosts(detail.id)}>
                {copy.costs.open}
              </button>
            )}
            {detail.canCopyLink && (
              <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => past.onCopyLink(detail.id)}>
                {copy.past.copyLink}
              </button>
            )}
            <button type="button" className="sm-btn sm-btn-danger sm-btn-small" aria-expanded={asking} onClick={() => setAsking((v) => !v)}>
              {copy.past.delete}
            </button>
          </div>
          {!detail.canCopyLink && <div className={styles.note}>{detail.linkMoved ? copy.past.linkMoved : detail.summaryOnly ? copy.past.noLink : null}</div>}
          {asking && (
            <div className={styles.confirm} role="alertdialog" aria-label={copy.past.deleteTitle(detail.name)}>
              <div className={styles.panelTitle}>{copy.past.deleteTitle(detail.name)}</div>
              <div className={styles.note}>{copy.past.deleteBody}</div>
              <div className={styles.actions}>
                <button
                  type="button"
                  className="sm-btn sm-btn-danger sm-btn-small"
                  onClick={() => {
                    past.onDelete(detail.id);
                    setOpenId(null);
                    setAsking(false);
                  }}
                >
                  {copy.past.deleteAction}
                </button>
                <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => setAsking(false)}>
                  {copy.past.keep}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className={styles.screen}>
      <div className={styles.head}>
        <button type="button" className="sm-btn sm-btn-ghost sm-btn-small" onClick={onBack}>
          ← {copy.past.back}
        </button>
        <h1 className={styles.title}>{copy.past.title}</h1>
      </div>
      {past.rows.length === 0 && <div className={styles.note}>{copy.past.empty}</div>}
      <ul className={styles.list}>
        {past.rows.map((r) => (
          <li key={r.id}>
            <button type="button" className={styles.row} onClick={() => setOpenId(r.id)}>
              <span className={styles.rowTop}>
                <span className={styles.rowName}>{r.name}</span>
                <span className={styles.rowDate}>{r.dateLabel}</span>
              </span>
              <span className={styles.rowLine}>{copy.past.line(r.playersCount, r.matchesCount)}</span>
              <span className={styles.rowWinner}>{r.summaryOnly ? `${copy.past.summaryOnly} · ` : ""}{r.winner ? copy.past.winner(r.winner) : copy.past.noWinner}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
