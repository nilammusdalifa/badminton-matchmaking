// A host's own library, set aside while they run a group's nights.
//
// A host's phone works on the group's regulars and past sessions, not on its own: whatever the host had on this phone
// before (regulars and past sessions from nights they ran themselves) is kept apart, untouched, and given back exactly as
// it was when they stop being the host. Nothing of theirs is sent to the group and nothing of the group's stays on the
// phone afterwards.
//
// The copy is the library key's text, byte for byte (so even a library this app can't read comes back as it was). The order
// of every step is chosen so that a failure or a closed app halfway loses nothing: the copy is saved and checked before the
// library is touched, and the library is written back and checked before the copy is thrown away.
import { clearLibraryStorage, LIBRARY_KEY, type StorageLike } from "./library";

export const STASH_KEY = "smashmatch.library.ownCopy.v1";

type Stash = { v: 1; raw: string | null; at: number } | { v: 1; done: true };

function readStash(storage: StorageLike): { status: "none" } | { status: "ok"; raw: string | null } | { status: "broken" } {
  let text: string | null;
  try {
    text = storage.getItem(STASH_KEY);
  } catch {
    return { status: "broken" };
  }
  if (text === null) return { status: "none" };
  try {
    const parsed = JSON.parse(text) as Partial<Stash> | null;
    if (parsed && "done" in parsed && parsed.done === true) return { status: "none" };
    if (parsed && parsed.v === 1 && "raw" in parsed && (typeof parsed.raw === "string" || parsed.raw === null)) return { status: "ok", raw: parsed.raw ?? null };
  } catch {
    // falls through
  }
  return { status: "broken" };
}

/** Whether a host's own library is set aside on this phone. */
export function hasSetAside(storage: StorageLike = localStorage): boolean {
  return readStash(storage).status !== "none";
}

function currentRaw(storage: StorageLike): string | null {
  return storage.getItem(LIBRARY_KEY);
}

/**
 * Sets the phone's library aside and leaves an empty one (`cleared`: it was emptied just now). Safe to repeat: when a copy is already set aside, the library on
 * the phone is the group's and is left alone (unless it is still the host's own, which means a first try stopped halfway).
 */
export function setAsideOwnLibrary(storage: StorageLike = localStorage): { ok: boolean; cleared: boolean } {
  try {
    const have = readStash(storage);
    if (have.status === "broken") return { ok: false, cleared: false }; // never write over something we can't read
    const raw = currentRaw(storage);
    if (have.status === "ok") {
      if (have.raw !== raw) return { ok: true, cleared: false }; // the library is already the group's
      const emptied = clearLibraryStorage(storage).ok; // a first try stopped before emptying it
      return { ok: emptied, cleared: emptied };
    }
    const text = JSON.stringify({ v: 1, raw, at: Date.now() } satisfies Stash);
    storage.setItem(STASH_KEY, text);
    if (storage.getItem(STASH_KEY) !== text) throw new Error("the copy did not stay");
    if (!clearLibraryStorage(storage).ok) {
      // not emptied: the phone must be as it was, so the copy is taken back (it equals the library)
      try {
        storage.removeItem(STASH_KEY);
      } catch {
        // an equal copy is harmless: the next try empties the library
      }
      return { ok: false, cleared: false };
    }
    return { ok: true, cleared: true };
  } catch {
    try {
      // a copy that didn't stay is not trusted
      const have = readStash(storage);
      if (have.status === "ok" && have.raw === currentRaw(storage)) storage.removeItem(STASH_KEY);
    } catch {
      // nothing more can be done
    }
    return { ok: false, cleared: false };
  }
}

/**
 * Puts the host's own library back and removes the copy. `restored` is false when nothing was set aside. If the library
 * can't be written back, the copy stays for the next try.
 */
export function giveBackOwnLibrary(storage: StorageLike = localStorage): { ok: boolean; restored: boolean } {
  const have = readStash(storage);
  if (have.status === "none") return { ok: true, restored: false };
  if (have.status === "broken") return { ok: false, restored: false };
  try {
    if (have.raw === null) storage.removeItem(LIBRARY_KEY);
    else storage.setItem(LIBRARY_KEY, have.raw);
    if (storage.getItem(LIBRARY_KEY) !== have.raw) throw new Error("the library did not stay");
  } catch {
    return { ok: false, restored: false };
  }
  try {
    storage.removeItem(STASH_KEY);
    if (storage.getItem(STASH_KEY) !== null) throw new Error("the copy stayed");
  } catch {
    try {
      // it can't be removed: marked as used, so it is never put back over what the person does from now on
      storage.setItem(STASH_KEY, JSON.stringify({ v: 1, done: true } satisfies Stash));
    } catch {
      // storage is not working at all; nothing was lost, and the library was written back
    }
  }
  return { ok: true, restored: true };
}
