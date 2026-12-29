import { describe, expect, it } from "vitest";
import { addRegular, emptyLibrary, LIBRARY_KEY, readLibrary, writeLibrary } from "./library";
import { giveBackOwnLibrary, hasSetAside, setAsideOwnLibrary, STASH_KEY } from "./hostStash";

// A host's own regulars and past sessions are set aside while they run a group's night, and given back exactly as they were.
function memoryStorage(failOn: { set?: string[]; remove?: string[] } = {}) {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failOn.set?.includes(k)) throw new Error("storage full");
      items.set(k, v);
    },
    removeItem: (k: string) => {
      if (failOn.remove?.includes(k)) throw new Error("blocked");
      items.delete(k);
    },
  };
}
const own = () => addRegular(emptyLibrary(), { id: "r-own", name: "Own regular", tier: "A", tierConfirmed: true }, 1_000);

describe("setting a host's own library aside", () => {
  it("keeps the library exactly as it is, byte for byte, and leaves the phone with an empty one", () => {
    const s = memoryStorage();
    writeLibrary(own(), { storage: s });
    const before = s.items.get(LIBRARY_KEY)!;
    expect(setAsideOwnLibrary(s)).toEqual({ ok: true, cleared: true });
    expect(hasSetAside(s)).toBe(true);
    expect(readLibrary(s)).toEqual({ status: "ok", library: emptyLibrary() });
    expect(giveBackOwnLibrary(s)).toEqual({ ok: true, restored: true });
    expect(s.items.get(LIBRARY_KEY)).toBe(before);
    expect(hasSetAside(s)).toBe(false);
  });

  it("works with no library at all (the key comes back absent) and with one that can't be read", () => {
    const none = memoryStorage();
    expect(setAsideOwnLibrary(none).ok).toBe(true);
    expect(giveBackOwnLibrary(none)).toEqual({ ok: true, restored: true });
    expect(none.items.has(LIBRARY_KEY)).toBe(false);
    const broken = memoryStorage();
    broken.items.set(LIBRARY_KEY, "{not json");
    expect(setAsideOwnLibrary(broken).ok).toBe(true);
    giveBackOwnLibrary(broken);
    expect(broken.items.get(LIBRARY_KEY)).toBe("{not json");
  });

  it("is safe to repeat: the second time it doesn't set the group's copy aside over the host's own", () => {
    const s = memoryStorage();
    writeLibrary(own(), { storage: s });
    const before = s.items.get(LIBRARY_KEY)!;
    setAsideOwnLibrary(s);
    writeLibrary(addRegular(emptyLibrary(), { id: "r-group", name: "Group regular", tier: "B", tierConfirmed: true }, 2_000), { storage: s }); // the group's copy arrives
    expect(setAsideOwnLibrary(s)).toEqual({ ok: true, cleared: false });
    giveBackOwnLibrary(s);
    expect(s.items.get(LIBRARY_KEY)).toBe(before);
  });

  it("a phone that stopped after saving the copy but before emptying the library is emptied on the next try", () => {
    const s = memoryStorage();
    writeLibrary(own(), { storage: s });
    const raw = s.items.get(LIBRARY_KEY)!;
    s.items.set(STASH_KEY, JSON.stringify({ v: 1, raw, at: 1 })); // what was left behind
    expect(setAsideOwnLibrary(s).ok).toBe(true);
    expect(readLibrary(s)).toEqual({ status: "ok", library: emptyLibrary() });
    giveBackOwnLibrary(s);
    expect(s.items.get(LIBRARY_KEY)).toBe(raw);
  });

  it("if the copy can't be saved, the library is not touched", () => {
    const s = memoryStorage({ set: [STASH_KEY] });
    writeLibrary(own(), { storage: s });
    const before = s.items.get(LIBRARY_KEY)!;
    expect(setAsideOwnLibrary(s).ok).toBe(false);
    expect(s.items.get(LIBRARY_KEY)).toBe(before);
    expect(hasSetAside(s)).toBe(false);
  });

  it("if the library can't be emptied, the copy is taken back, so the phone is as it was", () => {
    const s = memoryStorage();
    writeLibrary(own(), { storage: s });
    const before = s.items.get(LIBRARY_KEY)!;
    const failing = { ...s, setItem: (k: string, v: string) => (k === LIBRARY_KEY ? (() => { throw new Error("full"); })() : s.setItem(k, v)) };
    expect(setAsideOwnLibrary(failing).ok).toBe(false);
    expect(s.items.get(LIBRARY_KEY)).toBe(before);
    expect(hasSetAside(s)).toBe(false);
  });
});

describe("giving a host's own library back", () => {
  it("does nothing, and says so, when nothing was set aside", () => {
    const s = memoryStorage();
    writeLibrary(own(), { storage: s });
    const before = s.items.get(LIBRARY_KEY)!;
    expect(giveBackOwnLibrary(s)).toEqual({ ok: true, restored: false });
    expect(s.items.get(LIBRARY_KEY)).toBe(before);
  });

  it("replaces the group's copy with the host's own: none of the group's regulars stay on the phone", () => {
    const s = memoryStorage();
    writeLibrary(own(), { storage: s });
    setAsideOwnLibrary(s);
    writeLibrary(addRegular(emptyLibrary(), { id: "r-group", name: "Group regular", tier: "B", tierConfirmed: true }, 2_000), { storage: s });
    giveBackOwnLibrary(s);
    const back = readLibrary(s);
    expect(back.status === "ok" && back.library.regulars.map((r) => r.id)).toEqual(["r-own"]);
  });

  it("if the library can't be written back, the copy is kept for the next try", () => {
    const s = memoryStorage();
    writeLibrary(own(), { storage: s });
    setAsideOwnLibrary(s);
    const failing = { ...s, setItem: (k: string, v: string) => (k === LIBRARY_KEY ? (() => { throw new Error("full"); })() : s.setItem(k, v)) };
    expect(giveBackOwnLibrary(failing).ok).toBe(false);
    expect(hasSetAside(s)).toBe(true);
    expect(giveBackOwnLibrary(s)).toEqual({ ok: true, restored: true });
  });

  it("if the copy can't be removed afterwards, it is marked used, so it is never put back over later changes", () => {
    const s = memoryStorage({ remove: [STASH_KEY] });
    writeLibrary(own(), { storage: s });
    setAsideOwnLibrary(s);
    expect(giveBackOwnLibrary(s)).toEqual({ ok: true, restored: true });
    expect(hasSetAside(s)).toBe(false);
    writeLibrary(addRegular(readLibrary(s).status === "ok" ? (readLibrary(s) as { library: ReturnType<typeof emptyLibrary> }).library : emptyLibrary(), { id: "r-later", name: "Added later", tier: "C", tierConfirmed: true }, 3_000), { storage: s });
    expect(giveBackOwnLibrary(s)).toEqual({ ok: true, restored: false });
    const now = readLibrary(s);
    expect(now.status === "ok" && now.library.regulars.map((r) => r.id).sort()).toEqual(["r-later", "r-own"]);
  });
});
