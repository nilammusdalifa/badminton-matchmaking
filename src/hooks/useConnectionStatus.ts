import { useEffect, useState } from "react";

/** How long the connection has to be gone before the screen says so. Shorter dropouts mend themselves, and the first
 * seconds after the page opens are spent connecting: neither is worth a warning. */
export const OFFLINE_AFTER_MS = 5000;

export interface ConnectionStatus {
  /** The connection has been gone for at least OFFLINE_AFTER_MS. Clears the moment it is back. */
  offline: boolean;
  /** The last moment this phone knew it was connected, for "Last updated 20:41". Null until it has connected once. */
  lastOnlineAt: number | null;
}

/** Whether this phone is connected to the live-sharing server. `subscribe` reports every change of the connection
 * (Firebase's `.info/connected`) and returns how to stop listening. */
export function useConnectionStatus(subscribe: (onChange: (connected: boolean) => void) => () => void): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>({ offline: false, lastOnlineAt: null });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wasConnected = false;
    const stop = subscribe((connected) => {
      if (connected) {
        clearTimeout(timer);
        timer = undefined;
        wasConnected = true;
        setStatus((s) => (s.offline ? { ...s, offline: false } : s));
        return;
      }
      if (timer !== undefined) return; // already counting
      // the connection was good until just now
      if (wasConnected) {
        const droppedAt = Date.now();
        setStatus((s) => ({ ...s, lastOnlineAt: droppedAt }));
        wasConnected = false;
      }
      timer = setTimeout(() => setStatus((s) => ({ ...s, offline: true })), OFFLINE_AFTER_MS);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [subscribe]);
  return status;
}
