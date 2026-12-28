import { useRef, useState } from "react";
import { LevelPicker } from "../LevelPicker";
import { ShareNodesIcon } from "../icons";
import { PlayerAddForm } from "../PlayerAddForm";
import { RegularPicker } from "../RegularPicker";
import { AccountPanel } from "../AccountPanel";
import { CohostPanel } from "../CohostPanel";
import { PastSessionsScreen } from "../PastSessionsScreen";
import { RecentlyDeletedScreen } from "../RecentlyDeletedScreen";
import { RegularsScreen } from "../RegularsScreen";
import { copy } from "../../lib/copy";
import type { SkillLevel } from "../../types";
import type { SessionStore } from "../../hooks/useSessionStore";
import styles from "./ManageTab.module.css";

type ManageTabProps = SessionStore["manage"] & { library?: SessionStore["library"] };

export function ManageTab({
  courtsCount,
  newPlayerName,
  newPlayerLevel,
  onNewPlayerNameChange,
  setNewPlayerLevel,
  onAddPlayer,
  onAddPlayers,
  managePlayersVM,
  playersCount,
  players,
  requestA,
  requestB,
  onRequestAChange,
  onRequestBChange,
  onAddPartnerRequest,
  hasRequestedPairs,
  requestedPairsVM,
  onAddCourt,
  onRemoveCourt,
  planAhead,
  onTogglePlanAhead,
  hardGames,
  hardEvery,
  onSetHardEvery,
  pointsTo,
  onSetPointsTo,
  rulesText,
  onToggleHardGames,
  hardNote,
  courtHours,
  onSetCourtClosesAt,
  onOpenSetup,
  onEndSession,
  onResetSession,
  resultMode,
  canSetup,
  canManageAccess,
  shareEnabled,
  shareUrl,
  sessionPin,
  onCopyShareLink,
  library,
}: ManageTabProps) {
  const restoreInput = useRef<HTMLInputElement>(null);
  // Manage has sub-screens (Regulars, later Past sessions); the roster and settings are the main one
  const [screen, setScreen] = useState<"main" | "regulars" | "past" | "deleted">("main");

  // One roster row is open for editing at a time; its draft lives here so
  // typing doesn't touch the session until Save.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftLevel, setDraftLevel] = useState<SkillLevel>("B");
  const [draftHost, setDraftHost] = useState(false);
  const [draftCounted, setDraftCounted] = useState(true);
  // The roster header's "+ Add player" opens the add form right under it, so a walk-in
  // never means scrolling past a long roster to the form further down.
  const [addOpen, setAddOpen] = useState(false);

  if (screen === "regulars" && library && canSetup) return <RegularsScreen regulars={library.regulars} onBack={() => setScreen("main")} />;
  if (screen === "past" && library && canSetup) return <PastSessionsScreen past={library.past} onBack={() => setScreen("main")} />;
  if (screen === "deleted" && library && canSetup) return <RecentlyDeletedScreen deleted={library.deleted} onBack={() => setScreen("main")} />;

  return (
    <>
      <div className={styles.section}>
        <h1 className={styles.title}>{copy.manage.title}</h1>
        {/* Sharing the link is the first thing a host does on a new night: one tap, here at the top. */}
        {shareEnabled && (
          <button className="sm-btn sm-btn-secondary sm-btn-small" onClick={onCopyShareLink}>
            <ShareNodesIcon />
            {copy.manage.copyLink}
          </button>
        )}
        {/* Partner requests sit below the roster; on a phone that is two screens down, so one tap goes there. */}
        {canSetup && (
          <button
            className="sm-btn sm-btn-ghost sm-btn-small"
            onClick={() => document.getElementById("partner-requests")?.scrollIntoView({ behavior: "smooth", block: "start" })}
          >
            {copy.manage.jumpToRequests}
          </button>
        )}
      </div>

      {/* Phone: one column. From 1024px: the roster on the left, sharing and settings on the right. */}
      <div className={styles.layout}>
      <div className={styles.col}>
      <div className={styles.panel}>
        <div className={styles.rosterHead}>
          <div className={styles.rosterTitle}>{copy.manage.roster(playersCount)}</div>
          <button
            type="button"
            className={`sm-btn sm-btn-small ${addOpen ? "sm-btn-secondary" : "sm-btn-primary"}`}
            aria-expanded={addOpen}
            aria-controls="roster-add"
            onClick={() => setAddOpen((open) => !open)}
          >
            {addOpen ? copy.manage.addPlayerDone : copy.manage.addPlayerOpen}
          </button>
        </div>
        {addOpen && (
          <div className={styles.rosterAdd} id="roster-add">
            {library && library.picker.total > 0 && (
              <>
                <div className={styles.addLabel}>{copy.regulars.hintHere}</div>
                <RegularPicker chips={library.picker.chips} mode="manage" onPick={library.picker.onPickManage} />
                <div className={styles.addLabel}>{copy.regulars.orAddNew}</div>
              </>
            )}
            <PlayerAddForm
              newPlayerName={newPlayerName}
              newPlayerLevel={newPlayerLevel}
              onNewPlayerNameChange={onNewPlayerNameChange}
              setNewPlayerLevel={setNewPlayerLevel}
              onAddPlayer={onAddPlayer}
              onAddPlayers={onAddPlayers}
              addLabel={copy.manage.addPlayer}
              autoFocus
            />
          </div>
        )}
        <div className={styles.rosterList}>
          {managePlayersVM.map((p) => {
            const editing = editingId === p.id;
            return (
              <div className={styles.rosterRow} key={p.id}>
                <div className={styles.rosterMain}>
                  <div className={styles.rosterInfo}>
                    <div className={styles.rosterName}>
                      {p.name} <span className={styles.rosterLevel}>{copy.manage.tierWord(p.tierText)}</span>
                    </div>
                    <div className={`${styles.rosterStatus} ${styles[p.statusTone]}`}>{p.statusLabel} · {p.gamesLabel}</div>
                  </div>
                  {/* Two "after this match" choices get their own full row under the name on a phone; Edit stays up top. */}
                  <div className={`${styles.rosterActions} ${p.actions.length > 1 ? styles.rosterActionsWide : ""}`}>
                    {p.actions.map((a) => (
                      <button key={a.label} className="sm-btn sm-btn-secondary sm-btn-small" onClick={a.onClick}>
                        {a.label}
                      </button>
                    ))}
                  </div>
                    {canSetup && (
                      <button
                        className={`sm-btn sm-btn-secondary sm-btn-small ${styles.rosterEditBtn}`}
                        aria-expanded={editing}
                        onClick={() => {
                          if (editing) {
                            setEditingId(null);
                            return;
                          }
                          setEditingId(p.id);
                          setDraftName(p.name);
                          setDraftLevel(p.level);
                          setDraftHost(p.isHost);
                          setDraftCounted(p.inRankings);
                        }}
                      >
                        {copy.manage.edit}
                      </button>
                    )}
                </div>
                {editing && canSetup && (
                  <form
                    className={styles.rosterEdit}
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!draftName.trim()) return;
                      if (p.onSave(draftName, draftLevel, draftHost, draftCounted)) setEditingId(null);
                    }}
                  >
                    <input
                      className={styles.editInput}
                      type="text"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      aria-label={copy.manage.nameFor(p.name)}
                      autoCapitalize="words"
                      autoComplete="off"
                      enterKeyHint="done"
                    />
                    <LevelPicker value={draftLevel} onChange={setDraftLevel} />
                    <label className={styles.hostToggle}>
                      <input
                        type="checkbox"
                        checked={draftHost}
                        onChange={(e) => {
                          setDraftHost(e.target.checked);
                          // A host usually isn't competing; the box below can switch it back on.
                          if (e.target.checked) setDraftCounted(false);
                        }}
                      />
                      <span>
                        <span className={styles.hostToggleTitle}>{copy.manage.hostTitle}</span>
                        <span className={styles.hostToggleHint}>{copy.manage.hostHint}</span>
                      </span>
                    </label>
                    <label className={styles.hostToggle}>
                      <input type="checkbox" checked={draftCounted} onChange={(e) => setDraftCounted(e.target.checked)} />
                      <span>
                        <span className={styles.hostToggleTitle}>{copy.manage.countInRankings}</span>
                        <span className={styles.hostToggleHint}>{copy.manage.countHint}</span>
                      </span>
                    </label>
                    <div className={styles.editActions}>
                      <button type="submit" className="sm-btn sm-btn-primary sm-btn-small" disabled={!draftName.trim()}>
                        {copy.manage.save}
                      </button>
                      <button type="button" className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => setEditingId(null)}>
                        {copy.manage.cancel}
                      </button>
                      {p.onRemove && (
                        <button
                          type="button"
                          className={`sm-btn sm-btn-danger sm-btn-small ${styles.removeBtn}`}
                          onClick={() => {
                            p.onRemove?.();
                            setEditingId(null);
                          }}
                        >
                          {copy.manage.removePlayer(p.name)}
                        </button>
                      )}
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      </div>

      </div>
      <div className={styles.col}>
      {(shareEnabled || library?.access.role === "cohost") && (
        <div className={styles.panel} id="share-and-host">
          <div className={styles.panelTitle}>{copy.manage.shareAndHost}</div>
          <div className={styles.panelHint}>{copy.manage.shareAndHostHint}</div>
          {shareEnabled && (
            <>
              <div className={styles.shareRow}>
                <button className="sm-btn sm-btn-primary sm-btn-small" onClick={onCopyShareLink}>
                  {copy.manage.copyLink}
                </button>
              </div>
              <div className={styles.shareUrl}>{shareUrl}</div>
            </>
          )}
          {canManageAccess && sessionPin && (
            <div className={styles.tonightHost}>
              <div className={styles.panelTitle}>{copy.manage.tonightHost}</div>
              <div className={styles.pinBadge}>{copy.manage.pin(sessionPin)}</div>
              <div className={styles.pinHint}>{copy.manage.pinHint}</div>
            </div>
          )}
          {library && <CohostPanel access={library.access} embedded />}
        </div>
      )}

      <div className={styles.panel} id="partner-requests">
        <div className={styles.panelTitle}>{copy.manage.partnerRequests}</div>
        <div className={styles.panelHint}>{copy.manage.partnerHint}</div>
        <div className={styles.formRow}>
          <select className={styles.select} aria-label={copy.manage.playerA} value={requestA} onChange={onRequestAChange}>
            <option value="">{copy.manage.playerA}</option>
            {players.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select className={styles.select} aria-label={copy.manage.playerB} value={requestB} onChange={onRequestBChange}>
            <option value="">{copy.manage.playerB}</option>
            {players.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button className="sm-btn sm-btn-primary sm-btn-small" onClick={onAddPartnerRequest}>
            {copy.manage.pairThem}
          </button>
        </div>
        {hasRequestedPairs && (
          <div className={styles.requestedList}>
            {requestedPairsVM.map((rp, i) => (
              <div className={styles.requestedRow} key={i}>
                <span>
                  {rp.label}
                  <span className={rp.waiting ? styles.requestWaiting : styles.requestNext}>{rp.status}</span>
                </span>
                <button className="sm-btn sm-btn-ghost sm-btn-small" onClick={rp.onRemove}>
                  {copy.common.remove}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {canSetup && (
        <div className={styles.courtsPanel}>
          <div className={styles.courtsHead}>
            <div>
              <div className={styles.panelTitle}>{copy.manage.courts}</div>
              <div className={styles.courtsSub}>
                {copy.manage.courtsSub(courtsCount, rulesText)}
              </div>
            </div>
            <div className={styles.courtsBtns}>
              <button className="sm-round" onClick={onRemoveCourt} aria-label={copy.manage.removeCourt}>
                –
              </button>
              <button className="sm-round" onClick={onAddCourt} aria-label={copy.manage.addCourt}>
                +
              </button>
            </div>
          </div>
          {resultMode === "score" && (
            <div className={styles.everyRow} role="group" aria-label={copy.manage.pointsTitle}>
              <span className={styles.everyTitle}>{copy.manage.pointsTitle}</span>
              {([21, 30] as const).map((to) => (
                <button key={to} type="button" className="sm-choice" aria-pressed={pointsTo === to} onClick={() => onSetPointsTo(to)}>
                  {copy.manage.points(to)}
                </button>
              ))}
              <span className={styles.everyTitle}>{copy.manage.pointsHint}</span>
            </div>
          )}
          <label className={styles.hostToggle}>
            <input type="checkbox" checked={planAhead} onChange={onTogglePlanAhead} />
            <span>
              <span className={styles.hostToggleTitle}>{copy.manage.lockPlanned}</span>
              <span className={styles.hostToggleHint}>{copy.manage.lockPlannedHint}</span>
            </span>
          </label>
          <label className={styles.hostToggle}>
            <input type="checkbox" checked={hardGames} onChange={onToggleHardGames} />
            <span>
              <span className={styles.hostToggleTitle}>{copy.manage.hardMatches}</span>
              <span className={styles.hostToggleHint}>{copy.manage.hardHint}</span>
              {hardNote && <span className={`${styles.hostToggleHint} ${styles.requestWaiting}`}>{hardNote}</span>}
            </span>
          </label>
          {hardGames && (
            <div className={styles.everyRow} role="group" aria-label={copy.manage.hardEveryTitle}>
              <span className={styles.everyTitle}>{copy.manage.hardEveryTitle}</span>
              {([1, 2, 3] as const).map((n) => (
                <button key={n} type="button" className="sm-choice" aria-pressed={hardEvery === n} onClick={() => onSetHardEvery(n)}>
                  {copy.manage.hardEvery(n)}
                </button>
              ))}
            </div>
          )}
          {courtHours.length > 0 && (
            <>
              <div className={styles.panelHint}>{copy.manage.closingHint}</div>
              {courtHours.map((c) => (
                <label className={styles.courtHoursRow} key={c.id}>
                  <span>{copy.manage.courtCloses(c.name)}</span>
                  <input
                    className={styles.timeInput}
                    type="time"
                    aria-label={copy.manage.courtCloses(c.name)}
                    value={c.closesAt}
                    onChange={(e) => onSetCourtClosesAt(c.id, e.target.value)}
                  />
                </label>
              ))}
            </>
        )}
      </div>
      )}

      {canSetup && library && (
        <div className={styles.panel}>
          <div className={styles.panelTitle}>{copy.regulars.open}</div>
          <div className={styles.panelHint}>{copy.regulars.openHint}</div>
          <div className={styles.shareRow}>
            <button className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => setScreen("regulars")}>
              {copy.regulars.open} ({library.regulars.rows.length})
            </button>
          </div>
        </div>
      )}

      {canSetup && library && (
        <div className={styles.panel}>
          <div className={styles.panelTitle}>{copy.past.open}</div>
          <div className={styles.panelHint}>{copy.past.openHint}</div>
          <div className={styles.shareRow}>
            <button className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => setScreen("past")}>
              {copy.past.openCount(library.past.rows.length)}
            </button>
          </div>
        </div>
      )}

      {canSetup && library && (
        <div className={styles.panel}>
          <div className={styles.panelTitle}>{copy.deleted.open}</div>
          <div className={styles.panelHint}>{copy.deleted.openHint}</div>
          <div className={styles.shareRow}>
            <button className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => setScreen("deleted")}>
              {copy.deleted.openCount(library.deleted.count)}
            </button>
          </div>
        </div>
      )}

      {canManageAccess && library && <AccountPanel account={library.account} />}

      {canSetup && library && (
        <div className={styles.panel}>
          <div className={styles.panelTitle}>{copy.library.backupTitle}</div>
          <div className={styles.panelHint}>{copy.library.backupHint}</div>
          <div className={styles.shareRow}>
            <button className="sm-btn sm-btn-primary sm-btn-small" onClick={() => void library.backup.save()}>
              {copy.library.saveBackup}
            </button>
            <button className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => restoreInput.current?.click()}>
              {copy.library.restoreBackup}
            </button>
            <input
              ref={restoreInput}
              type="file"
              accept="application/json,.json"
              hidden
              aria-label={copy.library.restoreBackup}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void library.backup.chooseFile(file);
              }}
            />
          </div>
          {library.backup.pending && (
            <div className={styles.restoreBox} role="group" aria-label={copy.library.restoreTitle}>
              <div className={styles.panelTitle}>{copy.library.restoreTitle}</div>
              <div className={styles.panelHint}>{library.backup.pending.fileName}</div>
              <ul className={styles.restoreList}>
                {library.backup.pending.nothing ? (
                  <li>{copy.library.restoreNothing}</li>
                ) : (
                  [
                    library.backup.pending.plan.regulars.added > 0 && copy.library.restoreWillAdd(library.backup.pending.plan.regulars.added),
                    library.backup.pending.plan.regulars.updated > 0 && copy.library.restoreWillUpdate(library.backup.pending.plan.regulars.updated),
                    library.backup.pending.plan.regulars.removed > 0 && copy.library.restoreWillRemove(library.backup.pending.plan.regulars.removed),
                    library.backup.pending.plan.regulars.sameByName > 0 && copy.library.restoreSameByName(library.backup.pending.plan.regulars.sameByName),
                    library.backup.pending.plan.sessions.added > 0 && copy.library.restoreWillAddNights(library.backup.pending.plan.sessions.added),
                    library.backup.pending.plan.sessions.updated > 0 && copy.library.restoreWillUpdateNights(library.backup.pending.plan.sessions.updated),
                    library.backup.pending.plan.sessions.removed > 0 && copy.library.restoreWillRemoveNights(library.backup.pending.plan.sessions.removed),
                  ]
                    .filter((line): line is string => typeof line === "string")
                    .map((line) => <li key={line}>{line}</li>)
                )}
                {library.backup.pending.skipped > 0 && <li>{copy.library.restoreSkipped(library.backup.pending.skipped)}</li>}
              </ul>
              <div className={styles.editActions}>
                {!library.backup.pending.nothing && (
                  <button className="sm-btn sm-btn-primary sm-btn-small" onClick={library.backup.confirm}>
                    {copy.library.restoreNow}
                  </button>
                )}
                <button className="sm-btn sm-btn-secondary sm-btn-small" onClick={library.backup.cancel}>
                  {library.backup.pending.nothing ? copy.common.close : copy.common.cancel}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {canSetup && (
        <div className={styles.panel}>
          <div className={styles.panelTitle}>{copy.manage.session}</div>
          <div className={styles.dangerZone}>
            <button className="sm-btn sm-btn-secondary sm-btn-block" onClick={onEndSession}>
              {copy.manage.endAndSee}
            </button>
            <button className="sm-btn sm-btn-secondary sm-btn-block" onClick={onOpenSetup}>
              {copy.manage.newSession}
            </button>
            {/* Set apart and outlined: it wipes tonight's results, so it should never be the easy tap. */}
            <div className={styles.eraseRow}>
              <span className="sm-hint">{copy.manage.eraseHint}</span>
              <button className="sm-btn sm-btn-danger sm-btn-small" onClick={onResetSession}>
                {copy.manage.eraseAndRestart}
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
      </div>
    </>
  );
}
