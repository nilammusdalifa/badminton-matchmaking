import { BottomNav } from "./components/BottomNav";
import { ConnectionBanner } from "./components/ConnectionBanner";
import { Header, type HeaderMode } from "./components/Header";
import { RemoteGate } from "./components/RemoteGate";
import { ReviewScreen } from "./components/ReviewScreen";
import { Toast } from "./components/Toast";
import { ConfirmModal } from "./components/modals/ConfirmModal";
import { EditMatchModal } from "./components/modals/EditMatchModal";
import { ScorekeeperSheet } from "./components/modals/ScorekeeperSheet";
import { SetupWizardModal } from "./components/modals/SetupWizardModal";
import { ShareRankingsModal } from "./components/modals/ShareRankingsModal";
import { ManageTab } from "./components/tabs/ManageTab";
import { MatchesTab } from "./components/tabs/MatchesTab";
import { RankingsTab } from "./components/tabs/RankingsTab";
import { SessionTab } from "./components/tabs/SessionTab";
import { useEffect } from "react";
import { copy } from "./lib/copy";
import { trackKeyboardInset } from "./lib/keyboardInset";
import { useMyPlayer } from "./hooks/useMyPlayer";
import { useSessionStore } from "./hooks/useSessionStore";
import styles from "./App.module.css";

function App() {
  const store = useSessionStore();
  const { remote } = store;
  const [youId, setYouId] = useMyPlayer();
  // Keeps bottom sheets above the on-screen keyboard (see .sm-backdrop).
  useEffect(() => trackKeyboardInset(), []);

  // A shared `?view=` link: gate on picking a role, entering the Umpire PIN,
  // and the session actually being reachable, before showing anything else.
  // Player and Umpire both fall through to the normal app once past this —
  // only Player then renders read-only (see isReadOnlyPlayer below).
  if (remote.isRemoteMode) {
    const ready = remote.role && remote.connected && !remote.missing && remote.firebaseConfigured;
    if (!ready) return <RemoteGate {...remote} />;
  }

  const isReadOnlyPlayer = remote.isRemoteMode && remote.role === "player";
  const headerMode: HeaderMode = remote.isRemoteMode
    ? remote.role === "umpire"
      ? "umpire"
      : "watching"
    : store.manage.shareEnabled
      ? "hostLive"
      : "host";

  if (store.isReviewMode) {
    return (
      <>
        <ReviewScreen {...store.review} readOnly={isReadOnlyPlayer} />
        <ShareRankingsModal {...store.shareRankings} />
        <Toast message={store.toast.message} aboveSheet={store.toast.aboveSheet} undo={store.toast.undo} />
      </>
    );
  }

  // Once the schedule has passed, a viewer is shown the final standings, not a live session.
  const sessionOver = isReadOnlyPlayer && store.session.scheduleOver;

  return (
    <div className={styles.app}>
      <div className={styles.blobTopRight} />
      <div className={styles.blobBottomLeft} />
      <div className={styles.blobCenter} />
      <div className={styles.dotGrid} />

      <Header {...store.header} readOnly={isReadOnlyPlayer} mode={headerMode} offline={store.connection.offline} />
      <ConnectionBanner offline={store.connection.offline} mode={headerMode} lastOnlineAt={store.connection.lastOnlineAt} />

      {!remote.isRemoteMode && store.library.notice && (
        <div className={styles.photoBanner} role="status">
          <span>{store.library.notice}</span>
          <span className={styles.bannerActions}>
            {store.library.onRetry && (
              <button className={styles.photoBannerBtn} onClick={store.library.onRetry}>
                {copy.library.tryAgain}
              </button>
            )}
            <button className={styles.photoBannerBtn} onClick={store.library.onDismissNotice}>
              {copy.common.done}
            </button>
          </span>
        </div>
      )}

      {store.photoReminder && (
        <div className={styles.photoBanner}>
          <span>{copy.banner.photo(store.photoReminder.minutesLeft)}</span>
          <button className={styles.photoBannerBtn} onClick={store.photoReminder.onDismiss}>
            {copy.common.done}
          </button>
        </div>
      )}

      {store.courtCloseReminders.map((r) => (
        <div className={styles.photoBanner} key={r.courtId}>
          <span>{r.message}</span>
          <span className={styles.bannerActions}>
            {r.onPause && (
              <button className={styles.photoBannerBtn} onClick={r.onPause}>
                {copy.banner.pauseNow}
              </button>
            )}
            <button className={styles.photoBannerBtn} onClick={r.onKeepOpen}>
              {copy.banner.keepOpen}
            </button>
          </span>
        </div>
      ))}

      {/* Rankings is one list: a readable column on a wide screen. */}
      <main className={`${styles.main} ${store.tabs.active === "rankings" ? styles.narrow : ""}`}>
        {store.tabs.active === "session" && (
          <SessionTab
            {...store.session}
            hideTier={isReadOnlyPlayer}
            readOnly={isReadOnlyPlayer}
            newLink={store.library.newLink}
            onSeeAllMatches={() => store.tabs.setActiveTab("matches")}
            rankings={store.rankings.rankingsVM}
            onSeeRankings={() => store.tabs.setActiveTab("rankings")}
            youId={youId}
            onSetYou={setYouId}
          />
        )}
        {store.tabs.active === "matches" && <MatchesTab {...store.matches} readOnly={isReadOnlyPlayer} />}
        {store.tabs.active === "rankings" && (
          <RankingsTab {...store.rankings} hideTier={isReadOnlyPlayer} ended={sessionOver} youId={isReadOnlyPlayer ? youId : null} />
        )}
        {store.tabs.active === "manage" && !isReadOnlyPlayer && <ManageTab {...store.manage} library={store.library} />}
      </main>

      <BottomNav active={store.tabs.active} onChange={store.tabs.setActiveTab} hideManage={isReadOnlyPlayer} />

      {!isReadOnlyPlayer && (
        <>
          <ScorekeeperSheet {...store.scorekeeper} />
          <EditMatchModal {...store.editMatch} />
          <SetupWizardModal
            {...store.setup}
            regularChips={store.library.picker.chips}
            onPickRegular={store.library.picker.onPickSetup}
            finish={() => {
              store.setup.finish();
              // Straight to the courts: that's where the night starts.
              store.tabs.setActiveTab("session");
              window.scrollTo(0, 0);
            }}
          />
          <ConfirmModal {...store.confirm} />
        </>
      )}
      <ShareRankingsModal {...store.shareRankings} />
      <Toast message={store.toast.message} aboveSheet={store.toast.aboveSheet} undo={store.toast.undo} />
    </div>
  );
}

export default App;
