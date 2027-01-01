// A phone's costs: kept in their own localStorage key, and for the owner and the permanent host also sent to the group's
// private place on Firebase through their own listener, apart from the regulars and past sessions. A refused or failed
// read or write here leaves the phone with its copy ("phone" status) and never touches the library or the live night.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadCohostMeta } from "../lib/cohostMeta";
import { applyRegularMerges, type CostBook, reconcileCosts, sameCostBook } from "../lib/costs";
import { subscribeCosts, writeCostChanges } from "../lib/costsFirebase";
import { clearCosts, HOST_COSTS_KEY, OWN_COSTS_KEY, readCosts, writeCosts } from "../lib/costsStorage";
import { database, firebaseConfigured } from "../lib/firebase";
import type { Regular } from "../lib/library";

/** Where the costs are: not even kept on this phone (it is full or the saved text can't be changed), only on this phone, on their way to the account, or in the account too. */
export type CostsStatus = "unsaved" | "phone" | "waiting" | "saved";

export interface CostsOptions {
  /** Only the phones that may split costs (the owner's and the permanent host's) hold any. */
  enabled: boolean;
  role: "owner" | "cohost" | null;
  groupId: string | null;
  /** Whether the phone's Firebase user is known yet. Until it is, a host's copy is never removed. */
  uidKnown: boolean;
  connected: boolean;
  regulars: Regular[];
}

export function useCosts(o: CostsOptions) {
  const { enabled, role, groupId, uidKnown, connected, regulars } = o;
  const online = enabled && firebaseConfigured && !!database && !!role && !!groupId;

  // A host keeps the group's costs in their own key, so their own are never touched and there is nothing to give back.
  const key = useMemo(() => {
    if (!enabled) return null;
    const hosting = !!loadCohostMeta() && !(uidKnown && role !== "cohost");
    return hosting ? HOST_COSTS_KEY : OWN_COSTS_KEY;
  }, [enabled, role, uidKnown]);
  const keyRef = useRef(key);
  keyRef.current = key;
  const loadedKeyRef = useRef(key);
  const bookRef = useRef<CostBook>({});
  const writableRef = useRef(true);
  const [book, setBookState] = useState<CostBook>(() => {
    const read = key ? readCosts(key) : { book: {}, writable: false };
    bookRef.current = read.book;
    writableRef.current = read.writable;
    return read.book;
  });
  const [synced, setSynced] = useState(false);
  const [pending, setPending] = useState(false);
  const [refused, setRefused] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const refusedRef = useRef(false);
  const failuresRef = useRef(0);
  const remoteRef = useRef<CostBook | null>(null);
  const groupRef = useRef(groupId);
  groupRef.current = online ? groupId : null;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const droppedRef = useRef(new Set<string>());
  const uploadingRef = useRef(false);
  const againRef = useRef(false);

  const setBook = useCallback((next: CostBook) => {
    bookRef.current = next;
    setBookState(next);
  }, []);

  // another key (a host's, or the owner's again once the seat is gone): that key's costs
  useEffect(() => {
    if (loadedKeyRef.current === key) return;
    loadedKeyRef.current = key;
    const read = key ? readCosts(key) : { book: {}, writable: false };
    writableRef.current = read.writable;
    droppedRef.current = new Set();
    remoteRef.current = null;
    setBook(read.book);
  }, [key, setBook]);

  // A copy left from hosting goes when it is certain this phone isn't the host: its seat note is gone (the owner removed the
  // host, and the phone is back on the join screen, where costs are off), or the user is known and isn't the host.
  // Never on a slow start while the seat note is still there.
  useEffect(() => {
    const holdsSeat = !!loadCohostMeta();
    const certainlyNotHost = enabled && uidKnown && role !== "cohost";
    if (holdsSeat && !certainlyNotHost) return;
    try {
      localStorage.removeItem(HOST_COSTS_KEY);
    } catch {
      // nothing to remove
    }
  }, [enabled, uidKnown, role, groupId]);

  const save = useCallback((next: CostBook) => {
    const k = keyRef.current;
    if (!k) return;
    // the edit stays on screen either way, but the organizer is told when the phone could not keep it
    setUnsaved(!(writableRef.current && writeCosts(k, next, [...droppedRef.current])));
  }, []);

  /** Joins the account's copy in and sends what it lacks. One send at a time; a change made meanwhile is sent after. */
  const sync = useCallback(() => {
    const gid = groupRef.current;
    const remote = remoteRef.current;
    if (!gid || !remote || !database || !enabledRef.current || refusedRef.current) return;
    if (uploadingRef.current) {
      againRef.current = true;
      return;
    }
    const out = reconcileCosts(bookRef.current, remote, [...droppedRef.current]);
    if (!sameCostBook(out.book, bookRef.current)) {
      setBook(out.book);
      save(out.book);
    }
    const c = out.changes;
    if (c.details.length + c.people.length + c.removeNights.length + c.removePeople.length === 0) {
      setPending(false);
      return;
    }
    uploadingRef.current = true;
    setPending(true);
    let failed = false;
    writeCostChanges(database, gid, c)
      .then(() => {
        failuresRef.current = 0;
      })
      .catch(() => {
        // A line can be refused just because the other phone's copy of it is newer: the account's next copy settles that,
        // so it is tried again with what the account has now. Only after three refusals in a row does the phone give up
        // (the costs stay on it) until the account sends something new or the connection returns.
        failed = true;
        failuresRef.current += 1;
        if (failuresRef.current >= 3) {
          refusedRef.current = true;
          setRefused(true);
        }
      })
      .finally(() => {
        uploadingRef.current = false;
        if ((againRef.current || failed) && !refusedRef.current) {
          againRef.current = false;
          sync();
        } else {
          againRef.current = false;
          setPending(false);
        }
      });
  }, [save, setBook]);

  // the account's copy, live (its own listener: regulars and past sessions don't wait for it)
  useEffect(() => {
    remoteRef.current = null;
    setSynced(false);
    if (!online || !database || !groupId) return;
    refusedRef.current = false;
    failuresRef.current = 0;
    setRefused(false);
    try {
      return subscribeCosts(
        database,
        groupId,
        (remote) => {
          remoteRef.current = remote;
          for (const id of droppedRef.current) if (!remote[id]) droppedRef.current.delete(id);
          // the account answered, so reading works: a give-up after refused saves is lifted, and it tries again with this copy
          failuresRef.current = 0;
          if (refusedRef.current) {
            refusedRef.current = false;
            setRefused(false);
          }
          setSynced(true);
          sync();
        },
        () => {
          // not allowed to read it (the rules aren't published yet) or not reachable: the costs stay on the phone
          refusedRef.current = true;
          setRefused(true);
        },
      );
    } catch {
      return; // not a Firebase database we can watch (a stand-in in a test)
    }
  }, [online, groupId, attempt, sync]);

  // the connection is back: a refused read or save is tried again
  useEffect(() => {
    if (!connected || !refusedRef.current) return;
    refusedRef.current = false;
    failuresRef.current = 0;
    setRefused(false);
    setAttempt((n) => n + 1);
  }, [connected]);

  const update = useCallback(
    (change: (book: CostBook) => CostBook) => {
      if (!enabledRef.current) return;
      const next = change(bookRef.current);
      if (next === bookRef.current) return;
      setBook(next);
      save(next);
      sync();
    },
    [save, setBook, sync],
  );

  // two regulars merged into one: their costs are joined in every night
  useEffect(() => {
    if (!enabled || regulars.length === 0) return;
    update((b) => applyRegularMerges(b, regulars, Date.now()));
  }, [enabled, regulars, key, update]);

  /** Takes nights out of the phone and the account (they were deleted for good). */
  const drop = useCallback(
    (nightIds: string[]) => {
      if (!enabledRef.current || nightIds.length === 0) return;
      for (const id of nightIds) droppedRef.current.add(id);
      const next: CostBook = { ...bookRef.current };
      for (const id of nightIds) delete next[id];
      setBook(next);
      save(next);
      sync();
    },
    [save, setBook, sync],
  );

  /** Empties the phone's costs (signing out and removing the data, or deleting all saved data). */
  const clear = useCallback(() => {
    if (keyRef.current) clearCosts(keyRef.current);
    droppedRef.current = new Set();
    setUnsaved(false);
    setBook({});
  }, [setBook]);

  const status: CostsStatus = unsaved ? "unsaved" : !online || refused ? "phone" : synced && !pending && connected ? "saved" : "waiting";
  return { book: enabled ? book : ({} as CostBook), status, update, drop, clear };
}
