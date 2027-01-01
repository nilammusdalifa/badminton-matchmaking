import { useEffect, useRef, useState, type ReactNode } from "react";
import { LevelPicker } from "../LevelPicker";
import { PlayerAddForm } from "../PlayerAddForm";
import { RegularPicker } from "../RegularPicker";
import { AccountPanel } from "../AccountPanel";
import { CohostPanel } from "../CohostPanel";
import { PastSessionsScreen } from "../PastSessionsScreen";
import { RecentlyDeletedScreen } from "../RecentlyDeletedScreen";
import { RegularsScreen } from "../RegularsScreen";
import { ConfirmModal } from "../modals/ConfirmModal";
import { copy } from "../../lib/copy";
import { CloudIcon, CourtIcon, HistoryIcon, PairIcon, ShareNodesIcon, StarIcon, UsersIcon } from "../icons";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import type { SkillLevel } from "../../types";
import type { SessionStore } from "../../hooks/useSessionStore";
import styles from "./ManageTab.module.css";

type Screen = "players" | "requests" | "rules" | "share" | "regulars" | "past" | "deleted" | "account";

type ManageTabProps = SessionStore["manage"] & { library?: SessionStore["library"]; /** Opens a saved night's costs; only on the phones that run the night. */ onSplitCosts?: (nightId: string) => void };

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
  onSplitCosts,
  resultMode,
  canSetup,
  canManageAccess,
  shareEnabled,
  shareUrl,
  sessionPin,
  onCopyShareLink,
  library,
  intent = null,
  onIntentHandled = () => {},
}: ManageTabProps) {
  const restoreInput = useRef<HTMLInputElement>(null);
  // Manage is a short menu; each row opens its own screen. null = the menu itself (on a phone).
  const [screen, setScreen] = useState<Screen | null>(intent === "addPlayers" ? "players" : null);
  // From 1024px the menu stays on the left and the open screen sits beside it.
  const wide = useMediaQuery("(min-width: 1024px)");

  // One roster row is open for editing at a time; its draft lives here so
  // typing doesn't touch the session until Save.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftLevel, setDraftLevel] = useState<SkillLevel>("B");
  const [draftHost, setDraftHost] = useState(false);
  const [draftCounted, setDraftCounted] = useState(true);
  // The roster's "+ Add player" opens the add form right under it, so a walk-in
  // never means scrolling past a long roster to the form further down.
  const [addOpen, setAddOpen] = useState(intent === "addPlayers");
  // "Add players" on the Session tab: open the Players screen with the form open, once (also when Manage is already mounted)
  useEffect(() => {
    if (intent !== "addPlayers") return;
    setScreen("players");
    setAddOpen(true);
    onIntentHandled();
  }, [intent, onIntentHandled]);

  const showShare = shareEnabled || library?.access.role === "cohost";
  const showLibrary = canSetup && !!library;
  const showAccount = !!library && (canManageAccess || canSetup);
  const available: Record<Screen, boolean> = {
    players: true,
    requests: true,
    rules: canSetup,
    share: showShare,
    regulars: showLibrary,
    past: showLibrary,
    deleted: showLibrary,
    account: showAccount,
  };
  const active: Screen | null = screen && available[screen] ? screen : wide ? "players" : null;
  const [regularDirty, setRegularDirty] = useState(false);
  const [leaveAsk, setLeaveAsk] = useState(false);
  const rosterDraftOf = editingId ? managePlayersVM.find((p) => p.id === editingId) : undefined;
  const rosterDirty = !!rosterDraftOf && (draftName !== rosterDraftOf.name || draftLevel !== rosterDraftOf.level || draftHost !== rosterDraftOf.isHost || draftCounted !== rosterDraftOf.inRankings);
  const hasUnsaved = rosterDirty || regularDirty;
  const reallyGoMenu = () => {
    setLeaveAsk(false);
    setEditingId(null);
    setScreen(null);
  };
  /** Back to the list of Manage pages; an edit form with changes not saved yet asks first. */
  const goMenu = () => (hasUnsaved ? setLeaveAsk(true) : reallyGoMenu());
  // The Manage button at the bottom, tapped while Manage is already open: back to the list (QA TC-73).
  const goMenuRef = useRef(goMenu);
  goMenuRef.current = goMenu;
  useEffect(() => {
    if (intent !== "menu") return;
    onIntentHandled();
    if (screen !== null) goMenuRef.current();
  }, [intent, onIntentHandled, screen]);

  /** One screen of Manage: a Back button, the title (with an optional button beside it) and the content. */
  const screenFrame = (title: string, content: ReactNode, action?: ReactNode) => {
    const Title = wide ? "h2" : "h1";
    return (
      <div className={styles.screen}>
        <button type="button" className={`sm-btn sm-btn-ghost sm-btn-small ${styles.backBtn}`} onClick={goMenu}>
          ← {copy.manage.menu.back}
        </button>
        <div className={styles.screenHead}>
          <Title className={styles.title}>{title}</Title>
          {action}
        </div>
        {content}
      </div>
    );
  };

  const waitingPairs = requestedPairsVM.length;
  const notHere = players.filter((p) => p.status === "expected").length;
  const menuRow = (id: Screen, icon: ReactNode, label: string, sub: string, badge?: number) => (
    <button key={id} type="button" className={styles.menuRow} aria-current={wide && active === id ? "page" : undefined} onClick={() => setScreen(id)}>
      <span className={styles.menuIcon} aria-hidden="true">
        {icon}
      </span>
      <span className={styles.menuText}>
        <span className={styles.menuLabel}>{label}</span>
        <span className={styles.menuSub}>{sub}</span>
      </span>
      {badge ? <span className={styles.menuBadge}>{badge}</span> : null}
      <span className={styles.menuChevron} aria-hidden="true">
        ›
      </span>
    </button>
  );

  const menu = (
    <div className={styles.menu}>
      <h1 className={styles.title}>{copy.manage.title}</h1>
      <div className={styles.menuGroup}>
        <div className={styles.menuGroupLabel}>{copy.manage.menu.tonight}</div>
        {menuRow("players", <UsersIcon width={22} height={22} strokeWidth={1.8} />, copy.manage.menu.players, copy.manage.menu.playersSub(playersCount, notHere))}
        {menuRow("requests", <PairIcon />, copy.manage.menu.requests, copy.manage.menu.requestsSub(waitingPairs), waitingPairs)}
        {canSetup && menuRow("rules", <CourtIcon />, copy.manage.menu.rules, copy.manage.courtsSub(courtsCount, rulesText))}
        {showShare && menuRow("share", <ShareNodesIcon width={22} height={22} strokeWidth={1.8} />, copy.manage.menu.share, copy.manage.menu.shareSub)}
      </div>
      {(showLibrary || showAccount) && (
        <div className={styles.menuGroup}>
          <div className={styles.menuGroupLabel}>{copy.manage.menu.group}</div>
          {showLibrary && library && menuRow("regulars", <StarIcon />, copy.manage.menu.regulars, copy.manage.menu.regularsSub(library.regulars.rows.length))}
          {showLibrary && library && menuRow("past", <HistoryIcon />, copy.manage.menu.past, copy.manage.menu.pastSub(library.past.rows.length))}
          {showAccount && menuRow("account", <CloudIcon />, copy.manage.menu.account, copy.manage.menu.accountSub)}
        </div>
      )}
      {canSetup && (
        <div className={styles.endBlock}>
          <button className="sm-btn sm-btn-danger sm-btn-block" onClick={onEndSession}>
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
      )}
    </div>
  );

  const addButton = (
    <button
      type="button"
      className={`sm-btn sm-btn-small ${addOpen ? "sm-btn-secondary" : "sm-btn-primary"}`}
      aria-expanded={addOpen}
      aria-controls="roster-add"
      onClick={() => setAddOpen((open) => !open)}
    >
      {addOpen ? copy.manage.addPlayerDone : copy.manage.addPlayerOpen}
    </button>
  );

  let detail: ReactNode = null;
  if (active === "players") {
    detail = screenFrame(copy.manage.roster(playersCount), (
      <>
      <div className={styles.panel}>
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
      </>
    ), addButton);
  } else if (active === "requests") {
    detail = screenFrame(copy.manage.partnerRequests, (
      <>
      <div className={styles.panel} id="partner-requests">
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
      </>
    ));
  } else if (active === "rules") {
    detail = screenFrame(copy.manage.menu.rules, (
      <>
        <div className={styles.panel} role="group" aria-label={copy.manage.courtsTitle(courtsCount)}>
          <div className={styles.panelTitle}>{copy.manage.courtsTitle(courtsCount)}</div>
          <div className={styles.panelHint}>{copy.manage.closingHint}</div>
          <ul className={styles.courtList}>
            {courtHours.map((c) => (
              <li className={styles.courtRow} key={c.id}>
                <span className={styles.courtName}>
                  {c.name}
                  <span className={`${styles.courtState} ${c.state === "playing" ? styles.playing : ""}`}>{copy.manage.courtState[c.state]}</span>
                </span>
                <input
                  className={styles.timeInput}
                  type="time"
                  aria-label={copy.manage.courtCloses(c.name)}
                  value={c.closesAt}
                  onChange={(e) => onSetCourtClosesAt(c.id, e.target.value)}
                />
              </li>
            ))}
          </ul>
          <div className={styles.courtBtns}>
            <button type="button" className="sm-btn sm-btn-secondary" onClick={onAddCourt}>
              {copy.manage.addCourtButton}
            </button>
            {courtHours.length > 1 && (
              <button type="button" className="sm-btn sm-btn-secondary" onClick={onRemoveCourt}>
                {copy.manage.removeCourtNamed(courtHours[courtHours.length - 1].name)}
              </button>
            )}
          </div>
        </div>

        <div className={styles.panel}>
          <div className={styles.panelTitle}>{copy.manage.scoringTitle}</div>
          <div className={styles.panelHint}>{copy.manage.scoringMode[resultMode]}</div>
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
        </div>

        <div className={styles.panel}>
          <div className={styles.panelTitle}>{copy.manage.matchmakingTitle}</div>
          <div className={styles.switchRow}>
            <label className={styles.switchLabel}>
              <span className={styles.switchText}>
                <span className={styles.hostToggleTitle}>{copy.manage.lockPlanned}</span>
                <span className={styles.hostToggleHint}>{copy.manage.lockPlannedShort}</span>
              </span>
              <input type="checkbox" role="switch" className={styles.switch} checked={planAhead} onChange={onTogglePlanAhead} />
            </label>
            <details className={styles.more}>
              <summary>{copy.manage.howItWorks}</summary>
              <p>{copy.manage.lockPlannedHint}</p>
            </details>
          </div>
          <div className={styles.switchRow}>
            <label className={styles.switchLabel}>
              <span className={styles.switchText}>
                <span className={styles.hostToggleTitle}>{copy.manage.hardMatches}</span>
                <span className={styles.hostToggleHint}>{copy.manage.hardShort}</span>
                {hardNote && <span className={`${styles.hostToggleHint} ${styles.requestWaiting}`}>{hardNote}</span>}
              </span>
              <input type="checkbox" role="switch" className={styles.switch} checked={hardGames} onChange={onToggleHardGames} />
            </label>
            <details className={styles.more}>
              <summary>{copy.manage.howItWorks}</summary>
              <p>{copy.manage.hardHint}</p>
            </details>
          </div>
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
        </div>
      </>
    ));
  } else if (active === "share") {
    detail = screenFrame(copy.manage.shareAndHost, (
      <>
        <div className={styles.panel} id="share-and-host">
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
      </>
    ));
  } else if (active === "regulars" && library) {
    detail = <RegularsScreen regulars={library.regulars} onBack={goMenu} onDirtyChange={setRegularDirty} />;
  } else if (active === "past" && library) {
    detail = (
      <>
        <PastSessionsScreen past={library.past} onBack={goMenu} onSplitCosts={onSplitCosts} />
        {/* Recently deleted lives here: it is where a deleted night or regular comes back from. */}
        <div className={styles.panel}>
          <div className={styles.panelTitle}>{copy.deleted.open}</div>
          <div className={styles.panelHint}>{copy.deleted.openHint}</div>
          <div className={styles.shareRow}>
            <button className="sm-btn sm-btn-secondary sm-btn-small" onClick={() => setScreen("deleted")}>
              {copy.deleted.openCount(library.deleted.count)}
            </button>
          </div>
        </div>
      </>
    );
  } else if (active === "deleted" && library) {
    detail = <RecentlyDeletedScreen deleted={library.deleted} onBack={() => setScreen("past")} />;
  } else if (active === "account" && library) {
    detail = screenFrame(copy.manage.menu.account, (
      <>
        {canManageAccess && <AccountPanel account={library.account} />}
        {canSetup && (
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
      </>
    ));
  }

  return (
    <div className={styles.shell}>
      {(wide || active === null) && <div className={styles.menuCol}>{menu}</div>}
      {detail && <div className={styles.detailCol}>{detail}</div>}
      <ConfirmModal
        open={leaveAsk}
        title={copy.manage.leaveTitle}
        body={copy.manage.leaveBody}
        actionLabel={copy.manage.leaveAction}
        cancelLabel={copy.manage.leaveStay}
        onConfirm={reallyGoMenu}
        close={() => setLeaveAsk(false)}
      />
    </div>
  );
}
