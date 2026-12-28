import { AppIcon } from "./AppIcon";
import { copy } from "../lib/copy";
import { formatSchedule } from "../lib/locale";
import styles from "./Header.module.css";

/** Whose screen this is: the host's own device (sharing live or not), a remote umpire, or a player watching. */
export type HeaderMode = "host" | "hostLive" | "umpire" | "watching";

interface HeaderProps {
  sessionName: string;
  sessionSchedule: string;
  matchesCompleted: number;
  matchesTotal: number | null;
  progressWidth: string;
  needsSetup: boolean;
  onOpenSetup: () => void;
  /** View-only: no "New session" button. */
  readOnly?: boolean;
  mode?: HeaderMode;
  /** The connection to live sharing is lost: the badge says so in place of Live, Host or Watching. */
  offline?: boolean;
}

const MODE_TAG: Record<Exclude<HeaderMode, "host">, { label: string; hint: string; tone: string }> = {
  hostLive: { label: copy.header.modeLive, hint: copy.header.modeLiveHint, tone: "live" },
  umpire: { label: copy.header.modeUmpire, hint: copy.header.modeUmpireHint, tone: "umpire" },
  watching: { label: copy.header.modeWatching, hint: copy.banner.viewOnly, tone: "watching" },
};
const OFFLINE_TAG = { label: copy.header.modeOffline, hint: copy.header.modeOfflineHint, tone: "offline" };

export function Header({ sessionName, sessionSchedule, matchesCompleted, matchesTotal, progressWidth, needsSetup, onOpenSetup, readOnly, mode = "host", offline = false }: HeaderProps) {
  // Before a session exists there is nothing live, hosted or watched: the badge waits until one starts.
  const tag = mode === "host" || needsSetup ? null : offline ? OFFLINE_TAG : MODE_TAG[mode];
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <div className={styles.row}>
          <div className={styles.badge}>
            <AppIcon size={20} />
          </div>
          <div className={styles.titles}>
            <div className={styles.name}>{needsSetup ? "GoBadmin" : sessionName}</div>
            <div className={styles.schedule}>
              {needsSetup
                ? copy.header.noSession
                : copy.header.line([formatSchedule(sessionSchedule), copy.header.matches(matchesCompleted, matchesTotal)])}
            </div>
          </div>
          {tag && (
            <span className={`${styles.modeTag} ${styles[tag.tone]}`} title={tag.hint}>
              <span className={styles.modeDot} aria-hidden="true" />
              {tag.label}
              <span className="srOnly">. {tag.hint}</span>
            </span>
          )}
          {needsSetup && !readOnly && (
            <button className="sm-btn sm-btn-primary sm-btn-small" onClick={onOpenSetup}>
              {copy.header.newSession}
            </button>
          )}
        </div>
        {!needsSetup && matchesTotal !== null && (
          <div className={styles.progressTrack}>
            <div className={styles.progressFill} style={{ width: progressWidth }} />
          </div>
        )}
      </div>
    </header>
  );
}
