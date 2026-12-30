import { useEffect } from "react";

type Sentinel = { released: boolean; release: () => Promise<void> };
type WakeLockApi = { request: (type: "screen") => Promise<Sentinel> };

/** Keeps the phone's screen on while `active` (the scoring screen is open), so it doesn't go dark between points.
 * The phone drops the lock when the app is hidden, so it asks again when the app comes back to the front. Where the
 * Screen Wake Lock API isn't there, or the phone refuses, it does nothing and says nothing. (QA TC-67) */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const api = (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock;
    if (!api || typeof api.request !== "function") return;
    let sentinel: Sentinel | null = null;
    let closed = false;
    const acquire = async () => {
      try {
        const s = await api.request("screen");
        if (closed) {
          void s.release().catch(() => {});
          return;
        }
        sentinel = s;
      } catch {
        // not allowed right now (low battery, tab hidden): the screen just dims as usual
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && (!sentinel || sentinel.released)) void acquire();
    };
    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      closed = true;
      document.removeEventListener("visibilitychange", onVisible);
      void sentinel?.release().catch(() => {});
      sentinel = null;
    };
  }, [active]);
}
