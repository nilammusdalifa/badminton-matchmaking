// Sends the final copy of a night that has moved to a new link, until Firebase has it. The copies wait in the phone's
// outbox (see `sessionSwitch.ts`), so closing the app or being offline at the switch doesn't lose them: they are tried
// on start, when the phone comes back online, and every half minute while any wait.
import { useCallback, useEffect } from "react";
import { firebaseConfigured } from "../lib/firebase";
import { confirmSessionEnded, pushSessionMerged } from "../lib/firebaseSync";
import { flushOutbox, withPushTimeout } from "../lib/sessionSwitch";

const RETRY_EVERY_MS = 30_000;
/** One save may take this long before it counts as not sent (offline, Firebase leaves a save waiting). */
const PUSH_TIMEOUT_MS = 8_000;

export function useOutbox(enabled: boolean, authReady: boolean) {
  const send = useCallback(() => {
    if (!firebaseConfigured) return;
    void flushOutbox(async (item) => {
      const sent = await withPushTimeout(pushSessionMerged(item.sessionId, item.base, item.baseRev, item.final), PUSH_TIMEOUT_MS);
      if (!sent.ok) return { ok: false };
      // An accepted save isn't enough: a save that found nothing left to change (an earlier attempt still on its way)
      // answers "ok" before that attempt has landed. A copy stops waiting only once the server itself says it is ended.
      return { ok: (await withPushTimeout(confirmSessionEnded(item.sessionId).then((ended) => ({ ok: ended === true })), PUSH_TIMEOUT_MS)).ok };
    });
  }, []);
  useEffect(() => {
    if (!enabled || !authReady) return;
    send();
    const timer = setInterval(send, RETRY_EVERY_MS);
    window.addEventListener("online", send);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", send);
    };
  }, [enabled, authReady, send]);
  return send;
}
