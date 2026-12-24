// Live sync with Firebase for one session: signing in, stamping the host's
// ownership, listening to the shared copy, and saving this device's copy as a
// merged transaction. It owns everything that tracks what the server holds
// (the last synced copy and its rev, the save queue, hydration, the umpire's
// refusal count). The store keeps the screen state, the PIN gate and the local
// save, and hands this hook the callbacks that put a synced copy on screen.
import { useCallback, useEffect, useRef, useState } from "react";
import { auth, ensureAnonymousAuth, firebaseConfigured } from "../lib/firebase";
import { type FirebasePayload, pushSessionMerged, pushSessionOwnership, subscribeToRemoteSession } from "../lib/firebaseSync";
import { clearUmpireSession, loadSyncMeta, saveSyncMeta, type PersistedState } from "../lib/persistence";
import { mergeSessions, sameSync } from "../lib/syncMerge";
import { nextDenialCount, type PushResult, shouldDropUmpire } from "../lib/umpireAccess";
import { withListDefaults } from "../lib/session";
import { copy } from "../lib/copy";
import type { Match } from "../types";

export interface LiveSyncOptions {
  /** This device's own session (the host's), used when not viewing someone else's. */
  sessionId: string;
  sessionPin: string;
  /** The session from `?view=`, or null on the host's own device. */
  viewSessionId: string | null;
  remoteRole: "player" | "umpire" | null;
  /** Puts a newer server copy (or this device's merge with it) on screen. */
  showServerCopy: (next: PersistedState) => void;
  /** Puts the copy a save came back with on screen, when another device's changes were merged in. */
  showSavedCopy: (next: PersistedState) => void;
  showToast: (msg: string, durationMs?: number) => void;
  /** The umpire's remembered claim stopped working: send them back to the PIN step. */
  onUmpireDropped: () => void;
}

export function useLiveSync(opts: LiveSyncOptions) {
  const { sessionId, sessionPin, viewSessionId, remoteRole } = opts;
  const isRemoteMode = viewSessionId !== null;
  // The callbacks are read through a ref, so the subscriptions below don't
  // restart when the store hands in a new function on a later render.
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const [authReady, setAuthReady] = useState(false);
  const [remoteConnected, setRemoteConnected] = useState(false);
  const [remoteMissing, setRemoteMissing] = useState(false);

  // Merge-guard for two-way sync: every device that can write (the
  // organizer, or an Umpire elsewhere) tags its own pushes with a `rev` that
  // only ever increases. `localRevRef` is the highest rev *this* device has
  // authored; `lastKnownRemoteRevRef` is the highest rev it's seen from
  // anywhere. An incoming update is only applied if it's actually newer than
  // this device's own last write — otherwise it's either this device's own
  // echo coming back, or a stale/out-of-order snapshot, and applying it
  // would silently clobber a more recent local edit. `isApplyingRemoteRef`
  // tells the persistence effect "this state change came from a merge, not
  // a fresh local action" so it doesn't re-push it (which would otherwise
  // ping-pong forever) or double-count it as a new revision.
  // The last copy of the shared session this device knows the server holds,
  // and its rev. A save is a transaction that writes this device's copy when
  // the server still holds that rev, and otherwise merges this device's
  // changes onto the newer copy (see pushSessionMerged), so two devices
  // editing at once both keep their changes. The host saves it on the phone
  // (sync meta), so results scored offline survive a reload.
  const [initialSync] = useState(() => (isRemoteMode ? null : loadSyncMeta(sessionId)));
  const baseRef = useRef<PersistedState | null>(initialSync?.base ?? null);
  const baseRevRef = useRef(initialSync?.baseRev ?? 0);
  // This device's copy as of the last render, what a save sends.
  const persistedRef = useRef<PersistedState | null>(null);
  // One save at a time; a change made while one is in flight is sent after it.
  const pushingRef = useRef(false);
  const pendingPushRef = useRef(false);
  const syncTargetRef = useRef<string | null>(null);
  syncTargetRef.current = isRemoteMode ? viewSessionId : sessionId;
  const remoteRoleRef = useRef(remoteRole);
  remoteRoleRef.current = remoteRole;
  // Set further down, once the functions they call exist.
  const syncNowRef = useRef<() => void>(() => {});
  const noticeDropsRef = useRef<(dropped: Match[]) => void>(() => {});
  // A remembered umpire whose claim stopped working (the PIN changed, or this
  // device lost its anonymous uid) gets every push refused. Count refusals in
  // a row; `umpireGenRef` bumps when the umpire is dropped, so a late result
  // from a push made before that can't count against the next claim.
  const umpireDenialsRef = useRef(0);
  const umpireGenRef = useRef(0);
  // P0 fix: a device that can write (organizer, or Umpire) must never push
  // before it has heard back from its OWN subscription at least once —
  // otherwise the persistence effect's very first run, on mount, fires with
  // nothing but blank initial state (no players/matches yet) and pushes
  // that over whatever the real shared session already has, before the
  // async Firebase read that would have pulled the real data down even had
  // a chance to land. Reproduced directly: an Umpire whose PIN was accepted
  // could overwrite an organizer's live 6-player session with an empty one
  // in the moment between claiming access and the first snapshot arriving.
  // Sits at "has this device's subscription delivered its first callback
  // yet" (true even for a null payload — a genuinely new/missing session is
  // also a real answer, not something to keep waiting on).
  const hasHydratedRef = useRef(false);

  /** Remembers what the server now holds (and, for the host, saves it on the phone). */
  const setSyncBase = useCallback(
    (payload: FirebasePayload) => {
      const { rev, ...rest } = payload;
      baseRef.current = withListDefaults(rest);
      baseRevRef.current = rev;
      const target = syncTargetRef.current;
      if (!isRemoteMode && target) saveSyncMeta({ sessionId: target, baseRev: rev, base: baseRef.current });
    },
    [isRemoteMode],
  );

  /** Puts a newer server copy on screen. Changes this device hasn't sent yet
   * are merged with it rather than replaced; the merged copy is then sent by
   * the persistence effect. A viewer, or a device that has never synced this
   * session (an umpire just joining), takes the server's copy as it is.
   * Returns live matches the merge had to drop. */
  const applyRemoteUpdate = useCallback(
    (payload: FirebasePayload) => {
      if (payload.rev <= baseRevRef.current) return []; // already have it (own save coming back, or older)
      const prevBase = baseRef.current;
      setSyncBase(payload);
      umpireDenialsRef.current = 0; // a refusal before this newer snapshot was a stale-rev race, not lost access
      const theirs = baseRef.current!;
      const local = persistedRef.current;
      const unsent = prevBase !== null && local !== null && remoteRoleRef.current !== "player" && !sameSync(local, prevBase);
      const merge = unsent ? mergeSessions(prevBase, local, theirs) : null;
      const next = merge ? merge.merged : theirs;
      optsRef.current.showServerCopy(next);
      return merge?.dropped ?? [];
    },
    [setSyncBase],
  );

  useEffect(() => {
    ensureAnonymousAuth()
      .then(() => setAuthReady(true))
      .catch(() => setAuthReady(true)); // don't block the app forever — local-only mode still works
  }, []);

  // Stamp this device's own session's pin/ownerUid to Firebase once auth is
  // ready, so the security rules have something to resolve a share link
  // against. `ownerUid` is write-once and `pin` can only be rewritten by the
  // owner, so re-running this is either a no-op or a harmless rejection —
  // safe to fire on every relevant render.
  useEffect(() => {
    if (!authReady || isRemoteMode || !firebaseConfigured) return;
    const uid = auth?.currentUser?.uid;
    if (uid) pushSessionOwnership(sessionId, sessionPin, uid);
  }, [authReady, isRemoteMode, sessionId, sessionPin]);

  // Pushes refused twice in a row: the remembered claim no longer works. Forget
  // it, send the umpire back to the PIN step, and let the next snapshot win:
  // with the revs reset and hydration cleared, nothing is pushed until the
  // session is read again, and that read is applied over the edits that were
  // refused (they never reached anyone).
  const onUmpirePushResult = useCallback(
    (result: PushResult, gen: number) => {
      if (!viewSessionId || gen !== umpireGenRef.current) return;
      umpireDenialsRef.current = nextDenialCount(umpireDenialsRef.current, result);
      if (!shouldDropUmpire(umpireDenialsRef.current)) return;
      umpireGenRef.current += 1;
      umpireDenialsRef.current = 0;
      clearUmpireSession(viewSessionId);
      baseRef.current = null;
      baseRevRef.current = 0;
      hasHydratedRef.current = false;
      optsRef.current.onUmpireDropped();
    },
    [viewSessionId],
  );

  /** A fresh umpire claim starts with no refusals counted against it. */
  const onUmpireClaimed = useCallback(() => {
    umpireDenialsRef.current = 0;
  }, []);

  // Once a role is picked, subscribe to the shared session's live data —
  // both Player and Umpire read it the same way; only write access differs.
  // Overlaying only the shared/persisted fields onto local state never
  // touches this device's own UI-only fields (active tab, open modals,
  // toast, sessionId/sessionPin identity).
  useEffect(() => {
    if (!isRemoteMode || !viewSessionId || !remoteRole || !authReady) return;
    const unsubscribe = subscribeToRemoteSession(viewSessionId, (payload) => {
      hasHydratedRef.current = true;
      setRemoteConnected(true);
      if (!payload) {
        setRemoteMissing(true);
        return;
      }
      setRemoteMissing(false);
      noticeDropsRef.current(applyRemoteUpdate(payload));
    });
    return unsubscribe;
  }, [isRemoteMode, viewSessionId, remoteRole, authReady, applyRemoteUpdate]);

  // The organizer's own device is normally push-only — but that means an
  // Umpire editing the same session from elsewhere would have their change
  // invisible here, and silently overwritten the next time this device
  // pushes its own (stale) copy. Subscribing here too closes that gap: any
  // rev newer than what this device has authored gets merged in.
  useEffect(() => {
    if (isRemoteMode || !authReady || !firebaseConfigured) return;
    const unsubscribe = subscribeToRemoteSession(sessionId, (payload) => {
      hasHydratedRef.current = true;
      if (payload && payload.rev > baseRevRef.current) noticeDropsRef.current(applyRemoteUpdate(payload));
      else {
        // The server holds nothing (a new session, or its copy was deleted):
        // forget the last synced copy, so this device sends all of its own
        // rather than deciding nothing changed since.
        if (!payload) {
          baseRef.current = null;
          baseRevRef.current = 0;
        }
        // Otherwise the server still holds what this device last synced: send
        // whatever changed here since, such as results scored offline.
        syncNowRef.current();
      }
    });
    return unsubscribe;
  }, [isRemoteMode, authReady, sessionId, applyRemoteUpdate]);

  // Sends this device's copy when it differs from what the server is known to
  // hold, as one merged transaction (see pushSessionMerged). Never before the
  // first snapshot (hasHydratedRef), never from a viewer, one at a time.
  syncNowRef.current = () => {
    if (!firebaseConfigured || !hasHydratedRef.current) return;
    const target = syncTargetRef.current;
    if (!target || (isRemoteMode && remoteRoleRef.current !== "umpire")) return;
    const mine = persistedRef.current;
    if (!mine || (baseRef.current && sameSync(mine, baseRef.current))) return;
    if (pushingRef.current) {
      pendingPushRef.current = true;
      return;
    }
    pushingRef.current = true;
    const gen = umpireGenRef.current;
    void pushSessionMerged(target, baseRef.current, baseRevRef.current, mine).then((result) => {
      pushingRef.current = false;
      if (isRemoteMode) onUmpirePushResult(result.ok ? { ok: true } : { ok: false, code: result.code }, gen);
      if (result.ok && result.committed && result.committed.rev >= baseRevRef.current) {
        setSyncBase(result.committed);
        const committed = baseRef.current!;
        if (!sameSync(committed, mine)) {
          // The other device's changes came back merged in: show them, keeping any edit made here since.
          const now = persistedRef.current;
          const next = now && !sameSync(now, mine) ? mergeSessions(mine, now, committed).merged : committed;
          optsRef.current.showSavedCopy(next);
        }
        noticeDropsRef.current(result.dropped);
      }
      if (pendingPushRef.current) {
        pendingPushRef.current = false;
        syncNowRef.current();
      }
    });
  };

  noticeDropsRef.current = (dropped: Match[]) => {
    if (dropped.length) optsRef.current.showToast(copy.toast.matchClash(copy.courtName(dropped[0].courtId)), 4000);
  };

  /** Records this device's latest copy (from the persistence effect) and sends it if it changed. */
  const sendLatest = useCallback((persisted: PersistedState) => {
    persistedRef.current = persisted;
    syncNowRef.current();
  }, []);

  return { authReady, remoteConnected, remoteMissing, sendLatest, onUmpireClaimed };
}
