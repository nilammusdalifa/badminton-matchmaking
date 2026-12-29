// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addPastSession, addRegular, deleteRegular, emptyLibrary, LIBRARY_KEY, readLibrary, writeLibrary, type PastSession } from "../lib/library";
import { STASH_KEY } from "../lib/hostStash";

// The owner's account on this phone, with Firebase faked: the test plays the account's copy and the sign-in, and records
// what is sent. The merge rules themselves are tested in accountSync.test.ts and on the emulator.
const af = vi.hoisted(() => ({
  user: null as null | { uid: string; email: string; isAnonymous: boolean; providerData: { providerId: string }[] },
  tokenCb: null as null | ((u: unknown) => void),
  connectedCb: null as null | ((s: { val: () => boolean }) => void),
  onData: null as null | ((d: { regulars: unknown; sessions: unknown }) => void),
  onGone: null as null | (() => void),
  subscribed: [] as string[],
  writes: [] as { regulars: { id: string }[]; sessions: { id: string }[]; remove: { regulars: string[]; sessions: string[] } }[],
  signIn: null as null | (() => Promise<unknown>),
  redirect: null as unknown,
  switchOk: true,
  deleted: [] as string[],
  signedOut: 0,
  controlSubscribed: [] as { gid: string; canReadPin: boolean }[],
  onControl: null as null | ((c: unknown) => void),
  removed: 0,
}));
vi.mock("../lib/firebase", () => ({ firebaseConfigured: true, auth: { get currentUser() { return af.user; } }, database: {}, ensureAnonymousAuth: () => Promise.resolve("anon") }));
vi.mock("firebase/auth", () => ({
  onIdTokenChanged: (_a: unknown, cb: (u: unknown) => void) => {
    af.tokenCb = cb;
    cb(af.user);
    return () => {};
  },
}));
vi.mock("firebase/database", () => ({
  ref: (_db: unknown, path: string) => ({ path }),
  onValue: (_r: unknown, cb: (s: { val: () => boolean }) => void) => {
    af.connectedCb = cb;
    cb({ val: () => true });
    return () => {};
  },
}));
vi.mock("../lib/groupAccess", () => ({
  subscribeGroupControl: vi.fn((_db: unknown, gid: string, canReadPin: boolean, cb: (c: unknown) => void) => {
    af.controlSubscribed.push({ gid, canReadPin });
    af.onControl = cb;
    return () => {};
  }),
  removeCohost: vi.fn(async () => {
    af.removed += 1;
    return "654321";
  }),
  changeGroupPin: vi.fn(async () => "777777"),
}));
vi.mock("../lib/accountFirebase", () => ({
  isGoogleUser: (u: { providerData: { providerId: string }[] } | null) => !!u && u.providerData.some((p) => p.providerId === "google.com"),
  ensureGroup: vi.fn(async () => "gtest1234"),
  subscribeAccount: vi.fn((_db: unknown, gid: string, onData: typeof af.onData, onGone: () => void) => {
    af.subscribed.push(gid);
    af.onData = onData;
    af.onGone = onGone;
    return () => {};
  }),
  writeAccountItems: vi.fn(async (_db: unknown, _gid: string, up: { regulars: { id: string }[]; sessions: { id: string }[] }, remove = { regulars: [], sessions: [] }) => {
    af.writes.push({ regulars: up.regulars, sessions: up.sessions, remove });
  }),
  startGoogleSignIn: vi.fn(() => af.signIn!()),
  finishGoogleRedirect: vi.fn(async () => af.redirect),
  signInToExisting: vi.fn(async () => af.switchOk),
  signOutAccount: vi.fn(async () => {
    af.signedOut += 1;
    af.user = { uid: "anon-new", email: "", isAnonymous: true, providerData: [] };
    af.tokenCb?.(af.user); // Firebase announces the new (anonymous) user
    return true;
  }),
  deleteAccount: vi.fn(async (_db: unknown, _uid: string, gid: string) => void af.deleted.push(gid)),
}));

const { useAccount } = await import("./useAccount");
const { useLibrary } = await import("./useLibrary");
const accountFirebase = await import("../lib/accountFirebase");

const NOW = Date.now();
function memoryStorage() {
  const items = new Map<string, string>();
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}
const googleUser = () => ({ uid: "owner-uid", email: "owner@example.com", isAnonymous: false, providerData: [{ providerId: "google.com" }] });
const anonUser = () => ({ uid: "owner-uid", email: "", isAnonymous: true, providerData: [] });
const night = (id: string): PastSession => ({
  id, sessionId: "s-" + id, name: "Night", schedule: "", startedAt: NOW, endedAt: NOW + 1, resultMode: "score", pointsTo: 21, courts: [], players: [{ id: "a", name: "Andi", tier: "A", confirmed: true, host: false }], matches: [],
  kind: "full", savedFrom: "new", updatedAt: NOW, deletedAt: null,
});
const reg = (id: string, name: string, at = NOW) => ({ id, name, tier: "B" as const, tierConfirmed: true, isHost: false, inRankings: true, lastPlayedAt: null, nightsPlayed: 0, archived: false, createdAt: at, updatedAt: at, deletedAt: null });
const remoteOf = (regulars: object[], sessions: object[] = []) => ({ regulars: Object.fromEntries(regulars.map((r) => [(r as { id: string }).id, r])), sessions: Object.fromEntries(sessions.map((s) => [(s as { id: string }).id, s])) });

function setup(extra: Partial<Parameters<typeof useAccount>[0]> = {}) {
  const onIdentityChanged = vi.fn();
  const hook = renderHook(() => {
    const lib = useLibrary(true);
    const account = useAccount({ enabled: true, library: lib.library, libraryRef: lib.libraryRef, update: lib.update, drop: lib.drop, clear: lib.clear, setAside: lib.setAside, giveBack: lib.giveBack, keepIds: () => new Set(), hasLiveNight: () => false, onIdentityChanged, ...extra });
    return { lib, account };
  });
  return { ...hook, onIdentityChanged };
}
const stored = () => {
  const r = readLibrary(localStorage);
  return r.status === "ok" ? r.library : null;
};

describe("the owner's account on this phone", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    af.user = null;
    af.writes = [];
    af.subscribed = [];
    af.deleted = [];
    af.signedOut = 0;
    af.switchOk = true;
    af.redirect = null;
    af.controlSubscribed = [];
    af.onControl = null;
    af.removed = 0;
    af.onData = null;
    af.onGone = null;
    vi.mocked(accountFirebase.ensureGroup).mockClear();
    vi.mocked(accountFirebase.signInToExisting).mockClear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("without a Google sign-in everything stays on the phone, and says so", () => {
    af.user = anonUser();
    const { result } = setup();
    expect(result.current.account.available).toBe(true);
    expect(result.current.account.status).toBe("local");
    expect(result.current.account.signedIn).toBe(false);
    expect(accountFirebase.ensureGroup).not.toHaveBeenCalled();
    expect(af.subscribed).toEqual([]);
  });

  it("has no account at all on a phone that only watches or scores someone else's link", () => {
    af.user = googleUser();
    const { result } = setup({ enabled: false });
    expect(result.current.account.available).toBe(false);
    expect(result.current.account.status).toBe("local");
  });

  it("signed in with Google: finds or makes the group, listens to it, and is Waiting until the account has answered", async () => {
    af.user = googleUser();
    const { result } = setup();
    await waitFor(() => expect(af.subscribed).toEqual(["gtest1234"]));
    expect(result.current.account.signedIn).toBe(true);
    expect(result.current.account.email).toBe("owner@example.com");
    expect(result.current.account.status).toBe("waiting");
    act(() => af.onData!(remoteOf([])));
    await waitFor(() => expect(result.current.account.status).toBe("saved"));
  });

  it("sends what the phone has and the account lacks, and takes in what the account has", async () => {
    writeLibrary(addPastSession(addRegular(emptyLibrary(), { id: "r-phone", name: "Andi", tier: "A", tierConfirmed: true }, NOW), night("n-phone")), { storage: localStorage });
    af.user = googleUser();
    const { result } = setup();
    await waitFor(() => expect(af.onData).not.toBeNull());
    act(() => af.onData!(remoteOf([reg("r-account", "Budi")], [night("n-account")])));
    await waitFor(() => expect(af.writes.length).toBeGreaterThan(0));
    expect(af.writes[0].regulars.map((r) => r.id)).toEqual(["r-phone"]);
    expect(af.writes[0].sessions.map((s) => s.id)).toEqual(["n-phone"]);
    expect(result.current.lib.library.regulars.map((r) => r.id).sort()).toEqual(["r-account", "r-phone"]);
    expect(result.current.lib.library.sessions.map((s) => s.id).sort()).toEqual(["n-account", "n-phone"]);
    expect(stored()!.regulars).toHaveLength(2); // and saved on the phone too
  });

  it("sends a change made on the phone, and a delete", async () => {
    af.user = googleUser();
    const { result } = setup();
    await waitFor(() => expect(af.onData).not.toBeNull());
    act(() => af.onData!(remoteOf([reg("r1", "Andi", NOW - 10)])));
    af.writes = [];
    act(() => result.current.lib.update((l) => addRegular(l, { id: "r2", name: "Citra", tier: "C", tierConfirmed: false }, NOW)));
    await waitFor(() => expect(af.writes.map((w) => w.regulars.map((r) => r.id))).toEqual([["r2"]]));
    act(() => result.current.lib.update((l) => deleteRegular(l, "r1", NOW + 5)));
    await waitFor(() => expect(af.writes.some((w) => w.regulars.some((r) => r.id === "r1"))).toBe(true));
  });

  it("is Waiting for internet while it can't reach Firebase, then Saved", async () => {
    af.user = googleUser();
    const { result } = setup();
    await waitFor(() => expect(af.onData).not.toBeNull());
    act(() => af.onData!(remoteOf([])));
    await waitFor(() => expect(result.current.account.status).toBe("saved"));
    act(() => af.connectedCb!({ val: () => false }));
    await waitFor(() => expect(result.current.account.status).toBe("waiting"));
    act(() => af.connectedCb!({ val: () => true }));
    await waitFor(() => expect(result.current.account.status).toBe("saved"));
  });

  it("a Google account already used by the owner's other phone: nothing changes until the person agrees, with a warning when a night is going", async () => {
    af.user = anonUser();
    af.signIn = async () => ({ status: "already-used", credential: { id: "cred" } });
    const { result, onIdentityChanged } = setup({ hasLiveNight: () => true });
    await act(async () => result.current.account.signIn());
    expect(result.current.account.switching).toMatchObject({ hasLiveNight: true });
    expect(accountFirebase.signInToExisting).not.toHaveBeenCalled();
    act(() => result.current.account.cancelSwitch());
    expect(result.current.account.switching).toBeNull();
    expect(onIdentityChanged).not.toHaveBeenCalled();
    await act(async () => result.current.account.signIn());
    af.user = googleUser();
    await act(async () => result.current.account.confirmSwitch());
    expect(accountFirebase.signInToExisting).toHaveBeenCalledTimes(1);
    expect(onIdentityChanged).toHaveBeenCalledTimes(1);
    expect(result.current.account.switching).toBeNull();
  });

  it("the first phone of an account just links it, and the live link it started stays its own (the phone is not told its identity changed)", async () => {
    af.user = anonUser();
    af.signIn = async () => {
      af.user = googleUser();
      af.tokenCb?.(af.user); // Firebase announces the token with Google on it
      return { status: "linked" };
    };
    const { result, onIdentityChanged } = setup();
    await act(async () => result.current.account.signIn());
    await waitFor(() => expect(result.current.account.signedIn).toBe(true));
    await waitFor(() => expect(af.subscribed).toEqual(["gtest1234"]));
    expect(onIdentityChanged).not.toHaveBeenCalled();
  });

  it("pressing Sign in sends the page to Google and stays busy until it comes back", async () => {
    af.user = anonUser();
    af.signIn = async () => ({ status: "redirecting" });
    const { result } = setup();
    await act(async () => result.current.account.signIn());
    expect(result.current.account.busy).toBe(true);
    expect(result.current.account.error).toBeNull();
  });

  it("back from Google, linked: the account is picked up", async () => {
    af.user = googleUser();
    af.redirect = { status: "linked" };
    const { result, onIdentityChanged } = setup();
    await waitFor(() => expect(af.subscribed).toEqual(["gtest1234"]));
    expect(result.current.account.signedIn).toBe(true);
    expect(onIdentityChanged).not.toHaveBeenCalled();
  });

  it("back from Google, and that account already exists here (the owner has signed in to the dashboard before): asks before switching, with the live-link warning", async () => {
    af.user = anonUser();
    af.redirect = { status: "already-used", credential: { id: "cred" } };
    const { result, onIdentityChanged } = setup({ hasLiveNight: () => true });
    await waitFor(() => expect(result.current.account.switching).toMatchObject({ hasLiveNight: true }));
    expect(accountFirebase.signInToExisting).not.toHaveBeenCalled();
    expect(onIdentityChanged).not.toHaveBeenCalled();
  });

  it("back from Google with an error: says so", async () => {
    af.user = anonUser();
    af.redirect = { status: "failed", code: "auth/unauthorized-domain" };
    const { result } = setup();
    await waitFor(() => expect(result.current.account.error).toBe("auth/unauthorized-domain"));
  });

  it("says so when Google couldn't be reached, and carries on without the account", async () => {
    af.user = anonUser();
    af.signIn = async () => ({ status: "failed", code: "auth/unauthorized-domain" });
    const { result } = setup();
    await act(async () => result.current.account.signIn());
    expect(result.current.account.error).toBe("auth/unauthorized-domain");
    expect(result.current.account.status).toBe("local");
    af.signIn = async () => ({ status: "cancelled" });
    act(() => result.current.account.dismissError());
    await act(async () => result.current.account.signIn());
    expect(result.current.account.error).toBeNull();
  });

  it("signing out and keeping the data leaves the library on the phone; removing it empties the phone", async () => {
    for (const keep of [true, false]) {
      vi.stubGlobal("localStorage", memoryStorage());
      writeLibrary(addRegular(emptyLibrary(), { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW), { storage: localStorage });
      af.user = googleUser();
      const { result, onIdentityChanged, unmount } = setup();
      await waitFor(() => expect(af.onData).not.toBeNull());
      act(() => af.onData!(remoteOf([reg("r1", "Andi")])));
      await act(async () => result.current.account.signOut(keep));
      expect(af.signedOut).toBeGreaterThan(0);
      expect(onIdentityChanged).toHaveBeenCalledTimes(1);
      expect(result.current.lib.library.regulars).toHaveLength(keep ? 1 : 0);
      expect(stored()!.regulars).toHaveLength(keep ? 1 : 0);
      expect(localStorage.getItem("smashmatch.account.v1")).toBeNull();
      unmount();
    }
  });

  it("delete all saved data removes the account's data and the phone's copy, and doesn't start saving again by itself", async () => {
    writeLibrary(addRegular(emptyLibrary(), { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW), { storage: localStorage });
    af.user = googleUser();
    const { result } = setup();
    await waitFor(() => expect(af.onData).not.toBeNull());
    act(() => af.onData!(remoteOf([reg("r1", "Andi")])));
    await act(async () => result.current.account.deleteAll());
    expect(af.deleted).toEqual(["gtest1234"]);
    expect(result.current.lib.library.regulars).toEqual([]);
    expect(stored()!.regulars).toEqual([]);
    expect(result.current.account.detached).toBe(true);
    expect(result.current.account.status).toBe("local");
    vi.mocked(accountFirebase.ensureGroup).mockClear();
    act(() => result.current.lib.update((l) => addRegular(l, { id: "r2", name: "New", tier: "B", tierConfirmed: false }, NOW + 9)));
    await new Promise((r) => setTimeout(r, 30));
    expect(accountFirebase.ensureGroup).not.toHaveBeenCalled();
    // until the person asks
    act(() => result.current.account.saveAgain());
    await waitFor(() => expect(accountFirebase.ensureGroup).toHaveBeenCalled());
  });

  it("when the account's data is deleted from another phone, this phone keeps its copy and stops saving to the account", async () => {
    writeLibrary(addRegular(emptyLibrary(), { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW), { storage: localStorage });
    af.user = googleUser();
    const { result } = setup();
    await waitFor(() => expect(af.onGone).not.toBeNull());
    act(() => af.onGone!());
    await waitFor(() => expect(result.current.account.detached).toBe(true));
    expect(result.current.lib.library.regulars).toHaveLength(1);
    vi.mocked(accountFirebase.ensureGroup).mockClear();
    await new Promise((r) => setTimeout(r, 30));
    expect(accountFirebase.ensureGroup).not.toHaveBeenCalled();
  });

  it("drops what was deleted more than 30 days ago, here and in the account", async () => {
    const old = deleteRegular(addRegular(emptyLibrary(), { id: "r1", name: "Andi", tier: "A", tierConfirmed: true }, NOW - 90 * 86_400_000), "r1", NOW - 40 * 86_400_000);
    writeLibrary(old, { storage: localStorage });
    af.user = googleUser();
    const { result } = setup();
    expect(result.current.lib.library.regulars).toEqual([]); // gone from memory at once
    await waitFor(() => expect(stored()!.regulars).toEqual([])); // and off the disk
    await waitFor(() => expect(af.onData).not.toBeNull());
    act(() => af.onData!(remoteOf([{ ...reg("r1", "Andi", NOW - 90 * 86_400_000), updatedAt: NOW - 40 * 86_400_000, deletedAt: NOW - 40 * 86_400_000 }])));
    await waitFor(() => expect(af.writes.some((w) => w.remove.regulars.includes("r1"))).toBe(true));
  });
});

describe("the cohost's phone and the owner's cohost controls", () => {
  const anon = (uid: string) => ({ uid, email: "", isAnonymous: true, providerData: [] });
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    af.user = null;
    af.writes = [];
    af.subscribed = [];
    af.controlSubscribed = [];
    af.onControl = null;
    af.onData = null;
    af.removed = 0;
    af.redirect = null;
  });
  afterEach(() => vi.unstubAllGlobals());

  it("an owner reads the group's PIN, who holds the seat, and the current session", async () => {
    af.user = googleUser();
    const { result } = setup();
    await waitFor(() => expect(af.controlSubscribed).toEqual([{ gid: "gtest1234", canReadPin: true }]));
    expect(result.current.account.role).toBe("owner");
    expect(result.current.account.control).toBeNull();
    act(() => af.onControl!({ pin: "123456", cohostUid: null, currentSessionId: "s111111111" }));
    expect(result.current.account.control).toEqual({ pin: "123456", cohostUid: null, currentSessionId: "s111111111" });
  });

  it("only the owner can remove the cohost or change the PIN", async () => {
    af.user = googleUser();
    const { result } = setup();
    await waitFor(() => expect(af.controlSubscribed.length).toBe(1));
    let pin: string | null = null;
    await act(async () => {
      pin = await result.current.account.removeCohost();
    });
    expect(pin).toBe("654321");
    await act(async () => {
      pin = await result.current.account.changePin();
    });
    expect(pin).toBe("777777");
  });

  it("a phone holding the seat is a cohost: it works on the group's data, reads no PIN, and has no account panel", async () => {
    localStorage.setItem("smashmatch.cohost.v1", JSON.stringify({ groupId: "gcohost1", uid: "cohost-uid" }));
    af.user = anon("cohost-uid");
    const { result } = setup();
    await waitFor(() => expect(af.subscribed).toEqual(["gcohost1"]));
    expect(result.current.account.role).toBe("cohost");
    expect(result.current.account.available).toBe(false);
    expect(af.controlSubscribed).toEqual([{ gid: "gcohost1", canReadPin: false }]);
    act(() => af.onData!(remoteOf([reg("r1", "Andi")])));
    await waitFor(() => expect(result.current.lib.library.regulars.map((r) => r.id)).toEqual(["r1"]));
    act(() => af.onControl!({ pin: null, cohostUid: "cohost-uid", currentSessionId: "s222222222" }));
    expect(result.current.account.role).toBe("cohost");
  });

  it("a remembered seat is ignored by a phone that is signed in as someone else (a cleared browser)", async () => {
    localStorage.setItem("smashmatch.cohost.v1", JSON.stringify({ groupId: "gcohost1", uid: "someone-else" }));
    af.user = anon("fresh-uid");
    const { result } = setup();
    expect(result.current.account.role).toBeNull();
    expect(af.subscribed).toEqual([]);
  });

  it("when the owner takes the seat away, the phone stops being a cohost and forgets it", async () => {
    localStorage.setItem("smashmatch.cohost.v1", JSON.stringify({ groupId: "gcohost1", uid: "cohost-uid" }));
    af.user = anon("cohost-uid");
    const onSeatLost = vi.fn();
    const { result } = setup({ onSeatLost });
    await waitFor(() => expect(af.onControl).not.toBeNull());
    act(() => af.onControl!({ pin: null, cohostUid: null, currentSessionId: "s222222222" }));
    await waitFor(() => expect(result.current.account.role).toBeNull());
    expect(onSeatLost).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("smashmatch.cohost.v1")).toBeNull();
  });

  it("when someone else holds the seat now (the owner removed this cohost and another took it), it is lost just the same", async () => {
    localStorage.setItem("smashmatch.cohost.v1", JSON.stringify({ groupId: "gcohost1", uid: "cohost-uid" }));
    af.user = anon("cohost-uid");
    const onSeatLost = vi.fn();
    setup({ onSeatLost });
    await waitFor(() => expect(af.onControl).not.toBeNull());
    act(() => af.onControl!({ pin: null, cohostUid: "another-uid", currentSessionId: null }));
    await waitFor(() => expect(onSeatLost).toHaveBeenCalledTimes(1));
  });

  it("a cohost can't delete the account's data", async () => {
    localStorage.setItem("smashmatch.cohost.v1", JSON.stringify({ groupId: "gcohost1", uid: "cohost-uid" }));
    af.user = anon("cohost-uid");
    const { result } = setup();
    await waitFor(() => expect(af.onData).not.toBeNull());
    await act(async () => result.current.account.deleteAll());
    expect(af.deleted).toEqual([]);
  });
});

describe("a host's phone keeps its own regulars and past sessions apart from the group's", () => {
  const anon = (uid: string) => ({ uid, email: "", isAnonymous: true, providerData: [] });
  const seat = () => localStorage.setItem("smashmatch.cohost.v1", JSON.stringify({ groupId: "gcohost1", uid: "cohost-uid" }));
  /** What the host had on the phone from nights of their own. */
  const ownLibrary = () => addPastSession(addRegular(emptyLibrary(), { id: "r-own", name: "Own regular", tier: "A", tierConfirmed: true }, NOW), night("n-own"));
  const regularIds = () => {
    const r = readLibrary(localStorage);
    return r.status === "ok" ? r.library.regulars.map((x) => x.id).sort() : null;
  };
  const sentIds = () => af.writes.flatMap((w) => [...w.regulars.map((r) => r.id), ...w.sessions.map((x) => x.id)]);
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    af.user = anon("cohost-uid");
    af.writes = [];
    af.subscribed = [];
    af.onControl = null;
    af.onData = null;
    af.onGone = null;
    af.controlSubscribed = [];
  });
  afterEach(() => vi.unstubAllGlobals());

  it("nothing of the host's own goes to the group, and the phone shows only the group's", async () => {
    writeLibrary(ownLibrary());
    seat();
    const { result } = setup();
    await waitFor(() => expect(af.onData).not.toBeNull());
    act(() => af.onData!(remoteOf([reg("g1", "Group regular")], [night("n-group")])));
    await waitFor(() => expect(result.current.lib.library.regulars.map((r) => r.id)).toEqual(["g1"]));
    expect(result.current.lib.library.sessions.map((x) => x.id)).toEqual(["n-group"]);
    expect(sentIds()).not.toContain("r-own");
    expect(sentIds()).not.toContain("n-own");
    expect(regularIds()).toEqual(["g1"]);
  });

  it("what the host does for the group goes to the group", async () => {
    writeLibrary(ownLibrary());
    seat();
    const { result } = setup();
    await waitFor(() => expect(af.onData).not.toBeNull());
    act(() => af.onData!(remoteOf([])));
    act(() => result.current.lib.update((l) => addRegular(l, { id: "r-new", name: "New for the group", tier: "B", tierConfirmed: true }, NOW + 5)));
    await waitFor(() => expect(sentIds()).toContain("r-new"));
    expect(sentIds()).not.toContain("r-own");
  });

  it("when the owner removes the host, the group's data leaves the phone and the host's own library is back exactly as it was", async () => {
    writeLibrary(ownLibrary());
    const before = localStorage.getItem(LIBRARY_KEY);
    seat();
    const onSeatLost = vi.fn();
    const { result } = setup({ onSeatLost });
    await waitFor(() => expect(af.onData).not.toBeNull());
    act(() => af.onData!(remoteOf([reg("g1", "Group regular")], [night("n-group")])));
    await waitFor(() => expect(regularIds()).toEqual(["g1"]));
    act(() => af.onControl!({ pin: null, cohostUid: null, currentSessionId: null }));
    await waitFor(() => expect(onSeatLost).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem(LIBRARY_KEY)).toBe(before);
    expect(localStorage.getItem(STASH_KEY)).toBeNull();
    expect(result.current.lib.library.regulars.map((r) => r.id)).toEqual(["r-own"]);
    expect(result.current.lib.library.sessions.map((x) => x.id)).toEqual(["n-own"]);
    expect(sentIds()).not.toContain("r-own");
  });

  it("removed while the phone was off: the next time the app opens and reaches the group, the own library comes back", async () => {
    writeLibrary(ownLibrary());
    const own = localStorage.getItem(LIBRARY_KEY)!;
    // what the phone looked like when it was switched off: the group's copy on it, the host's own set aside
    localStorage.setItem(STASH_KEY, JSON.stringify({ v: 1, raw: own, at: 1 }));
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(addRegular(emptyLibrary(), { id: "g1", name: "Group regular", tier: "B", tierConfirmed: true }, NOW)));
    seat();
    const onSeatLost = vi.fn();
    const { result } = setup({ onSeatLost });
    await waitFor(() => expect(af.onControl).not.toBeNull());
    expect(result.current.lib.library.regulars.map((r) => r.id)).toEqual(["g1"]); // offline: still the group's
    act(() => af.onControl!({ pin: null, cohostUid: "another-uid", currentSessionId: null }));
    await waitFor(() => expect(onSeatLost).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem(LIBRARY_KEY)).toBe(own);
    expect(result.current.lib.library.regulars.map((r) => r.id)).toEqual(["r-own"]);
    expect(sentIds()).toEqual([]);
  });

  it("a phone that has a library set aside but no seat any more (the seat was forgotten) gets its own library back when it starts", async () => {
    writeLibrary(ownLibrary());
    const own = localStorage.getItem(LIBRARY_KEY)!;
    localStorage.setItem(STASH_KEY, JSON.stringify({ v: 1, raw: own, at: 1 }));
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(addRegular(emptyLibrary(), { id: "g1", name: "Group regular", tier: "B", tierConfirmed: true }, NOW)));
    // no seat remembered
    const { result } = setup();
    await waitFor(() => expect(localStorage.getItem(STASH_KEY)).toBeNull());
    expect(localStorage.getItem(LIBRARY_KEY)).toBe(own);
    expect(result.current.lib.library.regulars.map((r) => r.id)).toEqual(["r-own"]);
  });

  it("the group's data being deleted by the owner gives the own library back too", async () => {
    writeLibrary(ownLibrary());
    const own = localStorage.getItem(LIBRARY_KEY)!;
    seat();
    const { result } = setup();
    await waitFor(() => expect(af.onGone).not.toBeNull());
    act(() => af.onData!(remoteOf([reg("g1", "Group regular")])));
    await waitFor(() => expect(regularIds()).toEqual(["g1"]));
    act(() => af.onGone!());
    await waitFor(() => expect(localStorage.getItem(LIBRARY_KEY)).toBe(own));
    expect(result.current.lib.library.regulars.map((r) => r.id)).toEqual(["r-own"]);
  });

  it("if the own library can't be set aside, it stays as it is and nothing is sent to the group", async () => {
    writeLibrary(ownLibrary());
    const own = localStorage.getItem(LIBRARY_KEY)!;
    const store = memoryStorage();
    store.items.set(LIBRARY_KEY, own);
    store.setItem = (k: string, v: string) => {
      if (k === STASH_KEY) throw new Error("storage full");
      store.items.set(k, v);
    };
    vi.stubGlobal("localStorage", store);
    seat();
    const { result } = setup();
    await waitFor(() => expect(af.onData).not.toBeNull());
    act(() => af.onData!(remoteOf([reg("g1", "Group regular")])));
    await new Promise((r) => setTimeout(r, 50));
    expect(store.items.get(LIBRARY_KEY)).toBe(own);
    expect(result.current.lib.library.regulars.map((r) => r.id)).toEqual(["r-own"]);
    expect(af.writes).toEqual([]);
  });

  it("an owner's phone is not touched: its library is its own and goes to its own group", async () => {
    writeLibrary(ownLibrary());
    af.user = googleUser();
    const { result } = setup();
    await waitFor(() => expect(af.onData).not.toBeNull());
    act(() => af.onData!(remoteOf([reg("g1", "Group regular")])));
    await waitFor(() => expect(sentIds()).toContain("r-own"));
    expect(localStorage.getItem(STASH_KEY)).toBeNull();
    expect(result.current.lib.library.regulars.map((r) => r.id).sort()).toEqual(["g1", "r-own"]);
  });
});
