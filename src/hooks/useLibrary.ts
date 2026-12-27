// The phone's library (regulars and past sessions) as the app holds it: loaded once, changed in memory, and saved
// to its own localStorage key whenever it changes. It never touches the live session or Firebase.
//
// Saving can fail (storage full, a newer app's copy, a private window). The change then stays in memory, so the
// live session and "Save a backup" still have it, and `problem` says what to tell the person.
import { useCallback, useEffect, useRef, useState } from "react";
import { copy } from "../lib/copy";
import { purgeDeleted } from "../lib/accountSync";
import { clearLibraryStorage, emptyLibrary, LIBRARY_KEY, mergeLibraries, openLibrary, parseLibraryValue, recomputeRegularStats, writeLibrary, type Library, type LibraryNotice } from "../lib/library";
import { migrateSavedState } from "../lib/libraryImport";
import { load } from "../lib/persistence";
import { requestPersistentStorage } from "../lib/storagePersist";
import type { SessionHistoryEntry } from "../types";

export type LibraryProblem = LibraryNotice | "save-full" | "save-unavailable" | "save-blocked";

export const problemText = (p: LibraryProblem): string =>
  ({
    "unreadable-kept": copy.library.noticeUnreadableKept,
    "unreadable-blocked": copy.library.noticeUnreadableBlocked,
    newer: copy.library.noticeNewer,
    unavailable: copy.library.noticeUnavailable,
    "save-full": copy.library.saveFull,
    "save-unavailable": copy.library.saveUnavailable,
    "save-blocked": copy.library.saveBlocked,
  })[p];

interface Boot {
  library: Library;
  writable: boolean;
  replaceUnreadable: boolean;
  notice: LibraryNotice | null;
  /** The old summary list, while it has not yet been saved into the library. */
  legacyHistory: SessionHistoryEntry[];
  /** True when the library key already held a readable library. */
  stored: boolean;
  /** Deleted more than 30 days ago: gone from memory at once, and from disk with the next save. */
  dropped: { regulars: string[]; sessions: string[] };
}

function boot(enabled: boolean): Boot {
  if (!enabled) return { library: emptyLibrary(), writable: false, replaceUnreadable: false, notice: null, legacyHistory: [], stored: true, dropped: { regulars: [], sessions: [] } };
  try {
    const opened = openLibrary();
    const saved = opened.firstRun ? load() : null;
    const legacyHistory = Array.isArray(saved?.history) ? saved.history : [];
    const migrated = opened.firstRun ? recomputeRegularStats(migrateSavedState(opened.library, saved, Date.now())) : opened.library;
    // what was deleted more than 30 days ago is gone for good
    const { library, purged } = purgeDeleted(migrated, Date.now());
    return { library, writable: opened.writable, replaceUnreadable: opened.replaceUnreadable, notice: opened.notice, legacyHistory, stored: !opened.firstRun && opened.notice === null && library === opened.library, dropped: purged };
  } catch {
    // Whatever this phone holds, the app must still open. Nothing is written over it, so the next version can try again.
    return { library: emptyLibrary(), writable: false, replaceUnreadable: false, notice: "unavailable", legacyHistory: [], stored: true, dropped: { regulars: [], sessions: [] } };
  }
}

/** `enabled` is false on a device that only watches or scores someone else's session: it has no library of its own. */
export function useLibrary(enabled: boolean) {
  const [start] = useState(() => boot(enabled));
  const [library, setLibrary] = useState(start.library);
  // always the latest, so a change made right after another one builds on it
  const libraryRef = useRef(start.library);
  const [problem, setProblem] = useState<LibraryProblem | null>(start.notice);
  // what is known to be on disk, and whether the first save has gone through
  const onDisk = useRef<Library | null>(start.stored ? start.library : null);
  const [stored, setStored] = useState(start.stored);
  const writable = useRef(start.writable);
  const dropping = useRef({ regulars: new Set(start.dropped.regulars), sessions: new Set(start.dropped.sessions) });
  const replaceUnreadable = useRef(start.replaceUnreadable);

  /** Changes the library in memory; the effect below saves it. */
  const update = useCallback((change: (lib: Library) => Library) => {
    const next = recomputeRegularStats(change(libraryRef.current));
    if (next === libraryRef.current) return;
    libraryRef.current = next;
    setLibrary(next);
  }, []);

  const save = useCallback((lib: Library) => {
    if (!writable.current) return;
    const result = writeLibrary(lib, { replaceUnreadable: replaceUnreadable.current, drop: dropping.current });
    if (result.ok) {
      dropping.current = { regulars: new Set(), sessions: new Set() };
      onDisk.current = lib;
      replaceUnreadable.current = false;
      setStored(true);
      setProblem((p) => (p && p.startsWith("save-") ? null : p));
    } else {
      setProblem(result.reason === "full" ? "save-full" : result.reason === "blocked" ? "save-blocked" : "save-unavailable");
    }
  }, []);

  useEffect(() => {
    if (!enabled || library === onDisk.current) return;
    save(library);
  }, [enabled, library, save]);

  const dismiss = useCallback(() => setProblem(null), []);

  /** What was deleted more than 30 days ago is gone for good: out of memory now, off the disk with the next save. */
  const drop = useCallback((ids: { regulars: string[]; sessions: string[] }) => {
    for (const id of ids.regulars) dropping.current.regulars.add(id);
    for (const id of ids.sessions) dropping.current.sessions.add(id);
  }, []);

  /** Empties the library on this phone (sign out and remove, or delete all saved data). */
  const clear = useCallback(() => {
    const empty = emptyLibrary();
    libraryRef.current = empty;
    dropping.current = { regulars: new Set(), sessions: new Set() };
    if (writable.current && clearLibraryStorage().ok) onDisk.current = empty;
    else onDisk.current = null;
    setLibrary(empty);
  }, []);

  /** Tries the last change again (after the person made room). */
  const retry = useCallback(() => {
    onDisk.current = null;
    save(library);
  }, [library, save]);

  // another tab of the app saved: take its changes in, so this tab's next save builds on them
  useEffect(() => {
    if (!enabled) return;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== LIBRARY_KEY || !e.newValue) return;
      let parsed: ReturnType<typeof parseLibraryValue>;
      try {
        parsed = parseLibraryValue(JSON.parse(e.newValue));
      } catch {
        return;
      }
      if (!parsed || parsed.newerVersion !== undefined) return;
      const theirs = parsed.library;
      const merged = recomputeRegularStats(mergeLibraries(libraryRef.current, theirs));
      if (JSON.stringify(merged) === JSON.stringify(libraryRef.current)) return;
      libraryRef.current = merged;
      setLibrary(merged);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [enabled]);

  useEffect(() => {
    if (enabled) void requestPersistentStorage();
  }, [enabled]);

  return {
    library,
    libraryRef,
    update,
    drop,
    clear,
    problem,
    retry,
    dismiss,
    /** The old summary list, only while the library hasn't been saved yet: the local save keeps it until then. */
    legacyHistoryPending: !stored && start.legacyHistory.length > 0 ? start.legacyHistory : undefined,
  };
}
