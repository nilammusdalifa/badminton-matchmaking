// The owner's account on this phone: signing in with Google, signing out, and keeping the library and the account the same.
//
// The phone always keeps a full copy and works without a connection; every change is sent when it can be. Each time the
// account or the library changes, `reconcile` merges the account's copy in and works out what to send (see accountSync.ts),
// so the same code runs for the first sign-in with data on both sides, an offline edit and a delete.
import type { AuthCredential, User } from "firebase/auth";
import { onIdTokenChanged } from "firebase/auth";
import { onValue, ref } from "firebase/database";
import { useCallback, useEffect, useRef, useState } from "react";
import { clearAccountMeta, loadAccountMeta, saveAccountMeta, type AccountMeta } from "../lib/accountMeta";
import { clearCohostMeta, loadCohostMeta, type CohostMeta } from "../lib/cohostMeta";
import { changeGroupPin, removeCohost, subscribeGroupControl, type GroupControl } from "../lib/groupAccess";
import { deleteAccount, ensureGroup, finishGoogleRedirect, isGoogleUser, signInToExisting, signOutAccount, startGoogleSignIn, subscribeAccount, writeAccountItems } from "../lib/accountFirebase";
import { parseRemoteLibrary, reconcile } from "../lib/accountSync";
import { auth, database, firebaseConfigured } from "../lib/firebase";
import type { Library } from "../lib/library";

export type AccountStatus = "local" | "waiting" | "saved";

export interface AccountOptions {
  /** Only the owner's own phone has an account (not someone watching or scoring a link). */
  enabled: boolean;
  library: Library;
  libraryRef: { current: Library };
  update: (change: (lib: Library) => Library) => void;
  /** Takes ids out for good (deleted more than 30 days ago). */
  drop: (ids: { regulars: string[]; sessions: string[] }) => void;
  clear: () => void;
  /** Who is playing tonight: they stay when two entries share a name. */
  keepIds: () => Set<string>;
  /** Whether this phone has a night going, which the person is warned about when switching accounts. */
  hasLiveNight: () => boolean;
  /** The phone is now a different Firebase user: the live link it had can no longer be written to. */
  onIdentityChanged: () => void;
  /** The owner took this phone's cohost seat away: it can no longer run the night. */
  onSeatLost?: () => void;
  /** A host works on the group's library, not their own: their own is put away (false: it couldn't be, so nothing is synced). */
  setAside?: () => boolean;
  /** Their own library comes back exactly as it was and the group's copy leaves the phone. */
  giveBack?: () => boolean;
}

export function useAccount(opts: AccountOptions) {
  const { enabled } = opts;
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const active = enabled && firebaseConfigured && !!auth && !!database;
  const [user, setUser] = useState<User | null>(auth?.currentUser ?? null);
  // linking Google changes the user in place (same object), so a change of sign-in is announced by this counter
  const [, setSignInVersion] = useState(0);
  const [meta, setMeta] = useState<AccountMeta | null>(() => loadAccountMeta());
  const [cohostMeta, setCohostMeta] = useState<CohostMeta | null>(() => loadCohostMeta());
  const [control, setControl] = useState<GroupControl | null>(null);
  const [connected, setConnected] = useState(false);
  const [synced, setSynced] = useState(false);
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [switching, setSwitching] = useState<{ credential: AuthCredential; hasLiveNight: boolean } | null>(null);
  const remoteRef = useRef<ReturnType<typeof parseRemoteLibrary> | null>(null);
  const uploadingRef = useRef(false);
  const againRef = useRef(false);
  const groupRef = useRef<string | null>(null);
  const ensuringRef = useRef(false);
  // A host's phone syncs only once its own library is put away, so nothing of theirs can go to the group.
  const holdSyncRef = useRef(false);
  const asideDoneRef = useRef(false);

  useEffect(() => {
    if (!active || !auth) return;
    try {
      return onIdTokenChanged(auth, (u) => {
        setUser(u);
        setSignInVersion((n) => n + 1);
      });
    } catch {
      return; // not a Firebase sign-in we can watch (a stand-in in a test): no account
    }
  }, [active]);
  useEffect(() => {
    if (!active || !database) return;
    try {
      return onValue(ref(database, ".info/connected"), (s) => setConnected(s.val() === true));
    } catch {
      return; // not a Firebase database we can watch: never "Saved"
    }
  }, [active]);

  // Back from Google (the page went there and returned): what it said. Read once per page.
  useEffect(() => {
    if (!active || !auth) return;
    let cancelled = false;
    void finishGoogleRedirect(auth).then((back) => {
      if (cancelled || !back) return;
      setSignInVersion((n) => n + 1);
      if (back.status === "already-used") {
        if (back.credential) setSwitching({ credential: back.credential, hasLiveNight: optsRef.current.hasLiveNight() });
        else setError("failed");
      } else if (back.status === "failed") setError(back.code);
    });
    return () => {
      cancelled = true;
    };
  }, [active]);

  const google = active && isGoogleUser(user);
  const uid = user?.uid ?? null;
  const mine = meta && uid && meta.uid === uid ? meta : null;
  const detached = !!mine?.detached;
  const ownerGroup = google && mine && !mine.detached ? mine.groupId : null;
  // a cohost is a phone holding the seat of a group, signed in only anonymously (the owner's phone is the Google one)
  const cohost = active && !google && cohostMeta && uid && cohostMeta.uid === uid ? cohostMeta : null;
  const role: "owner" | "cohost" | null = ownerGroup ? "owner" : cohost ? "cohost" : null;
  const groupId = ownerGroup ?? cohost?.groupId ?? null;
  groupRef.current = groupId;
  // From the first render a host phone holds back its sync; the effect below lifts it once the own library is put away.
  if (role === "cohost" && !asideDoneRef.current) holdSyncRef.current = true;

  const remember = useCallback((next: AccountMeta | null) => {
    if (next) saveAccountMeta(next);
    else clearAccountMeta();
    setMeta(next);
  }, []);

  // signed in with Google: find or make the group
  useEffect(() => {
    if (!google || !uid || !database || groupId || detached || ensuringRef.current) return;
    ensuringRef.current = true;
    ensureGroup(database, uid)
      .then((gid) => remember({ uid, groupId: gid, detached: false }))
      .catch(() => undefined) // offline: tried again when the connection returns, or on the next start
      .finally(() => {
        ensuringRef.current = false;
      });
  }, [google, uid, groupId, detached, remember, connected]);

  /** Merges the account's copy in and sends what it lacks. One send at a time; a change made meanwhile is sent after. */
  const sync = useCallback(() => {
    const gid = groupRef.current;
    const remote = remoteRef.current;
    if (!gid || !remote || !database || holdSyncRef.current) return;
    if (uploadingRef.current) {
      againRef.current = true;
      return;
    }
    const o = optsRef.current;
    const out = reconcile(o.libraryRef.current, remote, Date.now(), o.keepIds());
    if (JSON.stringify(out.library) !== JSON.stringify(o.libraryRef.current)) {
      o.drop(out.remove);
      o.update(() => out.library);
    }
    const work = out.upload.regulars.length + out.upload.sessions.length + out.remove.regulars.length + out.remove.sessions.length;
    if (work === 0) {
      setPending(false);
      return;
    }
    uploadingRef.current = true;
    setPending(true);
    writeAccountItems(database, gid, out.upload, out.remove)
      .catch(() => {
        // refused (another phone saved a newer copy meanwhile) or not reachable: the account's next copy is merged in and tried again
      })
      .finally(() => {
        uploadingRef.current = false;
        if (againRef.current) {
          againRef.current = false;
          sync();
        } else setPending(false);
      });
  }, []);

  // A host's phone works on the group's regulars and past sessions: its own are put away first, so none of them is mixed in or
  // sent to the group. If that can't be done safely nothing is synced from this phone at all.
  useEffect(() => {
    if (role !== "cohost") {
      asideDoneRef.current = false;
      holdSyncRef.current = false;
      return;
    }
    const o = optsRef.current;
    const ok = o.setAside ? o.setAside() : true;
    asideDoneRef.current = ok;
    holdSyncRef.current = !ok;
  }, [role]);

  /** Stops being a host's phone: nothing more is synced, and the own library comes back (the group's copy leaves the phone). */
  const endHosting = useCallback(() => {
    holdSyncRef.current = true;
    asideDoneRef.current = false;
    remoteRef.current = null;
    groupRef.current = null;
    optsRef.current.giveBack?.();
  }, []);

  // a phone that has a library put away but is not a host (the seat was lost while it was off, or forgotten): the own library comes back
  useEffect(() => {
    if (!enabled || !uid || role === "cohost") return;
    optsRef.current.giveBack?.();
  }, [enabled, uid, role]);

  // the group's PIN (owner only), cohost seat and current session, live
  useEffect(() => {
    setControl(null);
    if (!groupId || !database || !role) return;
    try {
      return subscribeGroupControl(database, groupId, role === "owner", setControl);
    } catch {
      return; // not a Firebase database we can watch (a stand-in in a test)
    }
  }, [groupId, role]);

  // the owner took the seat away (or it was never ours): this phone stops being a cohost
  useEffect(() => {
    if (role !== "cohost" || !control || !uid || control.cohostUid === uid) return;
    endHosting();
    clearCohostMeta();
    setCohostMeta(null);
    setControl(null);
    optsRef.current.onSeatLost?.();
  }, [role, control, uid, endHosting]);

  // the account's copy, live
  useEffect(() => {
    if (!groupId || !database) return;
    remoteRef.current = null;
    setSynced(false);
    return subscribeAccount(
      database,
      groupId,
      (data) => {
        remoteRef.current = parseRemoteLibrary(data.regulars, data.sessions);
        setSynced(true);
        sync();
      },
      () => {
        // the account's data was deleted from another phone: this phone keeps its copy and stops saving to it until asked
        const u = auth?.currentUser;
        if (!u) return;
        if (role === "cohost") {
          endHosting();
          clearCohostMeta();
          setCohostMeta(null);
        } else remember({ uid: u.uid, groupId: null, detached: true });
      },
    );
  }, [groupId, role, sync, remember, endHosting]);

  // this phone's changes
  const { library } = opts;
  useEffect(() => {
    if (groupId) sync();
  }, [library, groupId, sync]);

  const status: AccountStatus = !role || (role === "owner" && detached) ? "local" : groupId && synced && !pending && connected ? "saved" : "waiting";

  const signIn = useCallback(async () => {
    if (!auth || busy) return;
    setBusy(true);
    setError(null);
    const result = await startGoogleSignIn(auth);
    // on its way to Google the page stays busy: it is about to leave and will read the answer when it comes back
    if (result.status === "redirecting") return;
    setBusy(false);
    setSignInVersion((n) => n + 1);
    if (result.status === "already-used") {
      if (result.credential) setSwitching({ credential: result.credential, hasLiveNight: optsRef.current.hasLiveNight() });
      else setError("failed");
    } else if (result.status === "failed") setError(result.code);
  }, [busy]);

  const confirmSwitch = useCallback(async () => {
    if (!auth || !switching) return;
    setBusy(true);
    const ok = await signInToExisting(auth, switching.credential);
    setBusy(false);
    setSwitching(null);
    if (!ok) {
      setError("failed");
      return;
    }
    // the phone is now the account's user: a link it started under the old sign-in is no longer its to write
    optsRef.current.onIdentityChanged();
  }, [switching]);
  const cancelSwitch = useCallback(() => setSwitching(null), []);

  /** Signs out. `keep`: the regulars and past sessions stay on this phone; otherwise they are removed from it. */
  const signOutNow = useCallback(
    async (keep: boolean) => {
      if (!auth || busy) return;
      setBusy(true);
      const ok = await signOutAccount(auth);
      setBusy(false);
      if (!ok) {
        setError("failed");
        return;
      }
      remember(null);
      remoteRef.current = null;
      if (!keep) optsRef.current.clear();
      optsRef.current.onIdentityChanged();
    },
    [busy, remember],
  );

  /** Deletes everything the account holds (and, here, the phone's copy). Other phones keep their own copies, cut off. */
  const deleteAll = useCallback(async () => {
    if (!database || !uid || !groupId || role !== "owner" || busy) return;
    setBusy(true);
    try {
      await deleteAccount(database, uid, groupId);
      remember({ uid, groupId: null, detached: true });
      optsRef.current.clear();
    } catch {
      setError("failed");
    }
    setBusy(false);
  }, [uid, groupId, role, busy, remember]);

  /** After being cut off: save this phone's copy to the account again, as a new group. */
  const saveAgain = useCallback(() => {
    if (uid) remember({ uid, groupId: null, detached: false });
  }, [uid, remember]);

  /** The owner makes the seat empty and a new PIN, in one write: the cohost's access ends at once. */
  const removeCohostNow = useCallback(async () => {
    if (!database || !groupId || role !== "owner") return null;
    try {
      return await removeCohost(database, groupId);
    } catch {
      setError("failed");
      return null;
    }
  }, [groupId, role]);
  const changePinNow = useCallback(async () => {
    if (!database || !groupId || role !== "owner") return null;
    try {
      return await changeGroupPin(database, groupId);
    } catch {
      setError("failed");
      return null;
    }
  }, [groupId, role]);

  return {
    role,
    /** Whether this phone can reach Firebase right now. */
    connected,
    /** Whether the phone's Firebase user is known yet (always true where there is no Firebase). Costs a host kept are only removed once it is. */
    uidKnown: !active || uid !== null,
    /** The group's PIN, PIN holder and current session; null until they have been read (or without a group). */
    control,
    removeCohost: removeCohostNow,
    changePin: changePinNow,
    available: active && role !== "cohost",
    status,
    signedIn: google,
    email: google ? (user?.email ?? null) : null,
    groupId,
    detached: google && detached,
    busy,
    error,
    dismissError: () => setError(null),
    switching,
    signIn,
    confirmSwitch,
    cancelSwitch,
    signOut: signOutNow,
    deleteAll,
    saveAgain,
  };
}
