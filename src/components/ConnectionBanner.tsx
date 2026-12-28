import { copy } from "../lib/copy";
import { formatClock } from "../lib/locale";
import type { HeaderMode } from "./Header";
import styles from "./ConnectionBanner.module.css";

/** Under the header while the connection to live sharing is lost. A watching player is told what they see may be old;
 * the owner and a host are told their changes are kept and will be sent. Nothing for an owner who isn't sharing live. */
export function ConnectionBanner({ offline, mode, lastOnlineAt }: { offline: boolean; mode: HeaderMode; lastOnlineAt: number | null }) {
  if (!offline || mode === "host") return null;
  const text = mode === "watching" ? (lastOnlineAt === null ? copy.banner.offlineNoTime : copy.banner.offlineWatching(formatClock(lastOnlineAt))) : copy.banner.offlineHost;
  return (
    <div className={styles.banner} role="status">
      {text}
    </div>
  );
}
