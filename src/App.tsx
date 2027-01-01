import { BottomNav } from "./components/BottomNav";
import { ConnectionBanner } from "./components/ConnectionBanner";
import { Header, type HeaderMode } from "./components/Header";
import { RemoteGate } from "./components/RemoteGate";
import { ReviewScreen } from "./components/ReviewScreen";
import { Toast } from "./components/Toast";
import { ConfirmModal } from "./components/modals/ConfirmModal";
import { EditMatchModal } from "./components/modals/EditMatchModal";
import { ScorekeeperSheet } from "./components/modals/ScorekeeperSheet";
import { MatchesTab } from "./components/tabs/MatchesTab";
import { RankingsTab } from "./components/tabs/RankingsTab";
import { SessionTab } from "./components/tabs/SessionTab";
import { useEffect } from "react";
import { Lazy } from "./components/Lazy";
import { lazyPart } from "./components/lazyPart";
import { copy } from "./lib/copy";
import { trackKeyboardInset } from "./lib/keyboardInset";
import { html2canvasPart, warmUp } from "./lib/warmUp";
import { useMyPlayer } from "./hooks/useMyPlayer";
import { useSessionStore } from "./hooks/useSessionStore";
import styles from "./App.module.css";

// Manage, the set-up wizard and the share image are used far less than the courts, so they are not part of the first
// screen: they are fetched in the background soon after it (see warmUp below), or when first opened if that has not
// happened yet. "Try again" on the message fetches just that part again.
const ManageTab = lazyPart(() => import("./components/tabs/ManageTab").then((m) => ({ default: m.ManageTab })));
const SetupWizardModal = lazyPart(() => import("./components/modals/SetupWizardModal").then((m) => ({ default: m.SetupWizardModal })));
const SplitCostsSheet = lazyPart(() => import("./components/modals/SplitCostsSheet").then((m) => ({ default: m.SplitCostsSheet })));
const ShareRankingsModal = lazyPart(() => import("./components/modals/ShareRankingsModal").then((m) => ({ default: m.ShareRankingsModal })));

function App() {
  const store = useSessionStore();
  const { remote } = store;
  const [youId, setYouId] = useMyPlayer();
  // Keeps bottom sheets above the on-screen keyboard (see .sm-backdrop).
  useEffect(() => trackKeyboardInset(), []);
  // The parts used later are fetched in the background, so they open with no signal. A phone that only watches a link has
  // no use for Manage or the set-up wizard; it still may share the rankings picture.
  const runsTheNight = !remote.isRemoteMode;
  useEffect(() => warmUp(runsTheNight ? [ManageTab, SetupWizardModal, SplitCostsSheet, ShareRankingsModal, html2canvasPart] : [ShareRankingsModal, html2canvasPart]), [runsTheNight]);

  // A shared `?view=` link: gate on picking a role, entering the Umpire PIN,
  // and the session actually being reachable, before showing anything else.
  // Player and Umpire both fall through to the normal app once past this —
  // only Player then renders read-only (see isReadOnlyPlayer below).
  if (remote.isRemoteMode) {
    const ready = remote.role && remote.connected && !remote.missing && remote.firebaseConfigured;
    if (!ready) return <RemoteGate {...remote} />;
  }

  const isReadOnlyPlayer = remote.isRemoteMode && remote.role === "player";
  // A night's costs, over the results screen and over the tabs; never on a phone that only watches.
  const costsSheet = store.costs?.sheet && !isReadOnlyPlayer && (
    <Lazy onRetry={SplitCostsSheet.retry}>
      <SplitCostsSheet {...store.costs.sheet} />
    </Lazy>
  );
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
        <ReviewScreen {...store.review} readOnly={isReadOnlyPlayer} onSplitCosts={store.costs?.canSplitTonight ? store.costs.openTonight : undefined} />
        {costsSheet}
        {store.shareRankings.open && (
          <Lazy onRetry={ShareRankingsModal.retry}>
            <ShareRankingsModal {...store.shareRankings} />
          </Lazy>
        )}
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
        {store.tabs.active === "manage" && !isReadOnlyPlayer && (
          <Lazy onRetry={ManageTab.retry} fallback={<div className={styles.loading} role="status">{copy.lazy.loading}</div>}>
            <ManageTab {...store.manage} library={store.library} onSplitCosts={store.costs?.openNight} />
          </Lazy>
        )}
      </main>

      <BottomNav active={store.tabs.active} onChange={store.tabs.onTabTap} hideManage={isReadOnlyPlayer} />

      {!isReadOnlyPlayer && (
        <>
          <ScorekeeperSheet {...store.scorekeeper} />
          <EditMatchModal {...store.editMatch} />
          {store.setup.open && (
            <Lazy onRetry={SetupWizardModal.retry}>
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
            </Lazy>
          )}
          <ConfirmModal {...store.confirm} />
        </>
      )}
      {costsSheet}
      {store.shareRankings.open && (
        <Lazy onRetry={ShareRankingsModal.retry}>
          <ShareRankingsModal {...store.shareRankings} />
        </Lazy>
      )}
      <Toast message={store.toast.message} aboveSheet={store.toast.aboveSheet} undo={store.toast.undo} />
    </div>
  );
}

export default App;
