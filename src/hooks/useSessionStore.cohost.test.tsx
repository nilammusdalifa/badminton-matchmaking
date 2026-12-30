// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FirebasePayload } from "../lib/firebaseSync";
import type { Match, Player } from "../types";
import { copy } from "../lib/copy";
import { readLibrary } from "../lib/library";
import { OUTBOX_KEY, resetMemoryOutbox } from "../lib/sessionSwitch";
import { makeBlankPlayer, markReady } from "../lib/session";

// Phase 6 in the store, with Firebase faked: the join screen and the cohost seat, who may do what, and two phones following
// the group's one current session. The rules themselves are tested on the emulator (firebase.cohost.emulator.test.ts).
const fb = vi.hoisted(() => ({
  user: null as null | { uid: string; email: string; isAnonymous: boolean; providerData: { providerId: string }[] },
  connected: true,
  connectedCb: null as null | ((s: { val: () => boolean }) => void),
  sessionListeners: {} as Record<string, ((p: unknown) => void) | undefined>,
  pushes: [] as { id: string; mine: { players: { name: string }[]; matches: { id: string }[]; sessionEnded: boolean } }[],
  controlCb: null as null | ((c: unknown) => void),
  controlFor: [] as { gid: string; canReadPin: boolean }[],
  claims: [] as { gid: string; uid: string; pin: string }[],
  seatResult: "ok" as string,
  groupOfLink: null as string | null,
  casCalls: [] as { gid: string; expected: string | null; next: string }[],
  casResult: null as null | { won: boolean; current: string | null },
  removed: 0,
  opened: 0,
  legacyClaims: [] as string[],
  watched: [] as string[],
}));
vi.mock("../lib/firebase", () => ({
  firebaseConfigured: true,
  auth: { get currentUser() { return fb.user; } },
  database: {},
  ensureAnonymousAuth: () => Promise.resolve("anon"),
}));
vi.mock("firebase/auth", () => ({
  onIdTokenChanged: (_a: unknown, cb: (u: unknown) => void) => {
    cb(fb.user);
    return () => {};
  },
}));
vi.mock("firebase/database", () => ({
  ref: (_db: unknown, path: string) => ({ path }),
  onValue: (r: { path: string }, cb: (s: { val: () => boolean }) => void) => {
    // only the connection flag is faked here; other listeners (live points) get nothing
    if (r.path !== ".info/connected") return () => {};
    fb.connectedCb = cb;
    cb({ val: () => fb.connected });
    return () => {};
  },
}));
vi.mock("../lib/navigateApp", () => ({ openApp: () => void (fb.opened += 1), openWatch: (id: string) => void fb.watched.push(id) }));
vi.mock("../lib/accountFirebase", () => ({
  isGoogleUser: (u: { providerData?: { providerId: string }[] } | null) => !!u && (u.providerData?.some((p) => p.providerId === "google.com") ?? false),
  ensureGroup: vi.fn(async () => "gowned1"),
  subscribeAccount: vi.fn((_db: unknown, _gid: string, onData: (d: { regulars: unknown; sessions: unknown }) => void) => {
    onData({ regulars: null, sessions: null });
    return () => {};
  }),
  writeAccountItems: vi.fn(async () => undefined),
  startGoogleSignIn: vi.fn(),
  finishGoogleRedirect: vi.fn(async () => null),
  signInToExisting: vi.fn(),
  signOutAccount: vi.fn(),
  deleteAccount: vi.fn(),
}));
vi.mock("../lib/groupAccess", () => ({
  readSessionGroup: vi.fn(async () => fb.groupOfLink),
  claimCohostSeat: vi.fn(async (_db: unknown, gid: string, uid: string, pin: string) => {
    fb.claims.push({ gid, uid, pin });
    return fb.seatResult;
  }),
  subscribeGroupControl: vi.fn((_db: unknown, gid: string, canReadPin: boolean, cb: (c: unknown) => void) => {
    fb.controlFor.push({ gid, canReadPin });
    fb.controlCb = cb;
    return () => {};
  }),
  claimCurrentSession: vi.fn(async (_db: unknown, gid: string, expected: string | null, next: string) => {
    fb.casCalls.push({ gid, expected, next });
    return fb.casResult ?? { won: true, current: next };
  }),
  removeCohost: vi.fn(async () => {
    fb.removed += 1;
    return "654321";
  }),
  changeGroupPin: vi.fn(async () => "777777"),
}));
vi.mock("../lib/firebaseSync", async (orig) => {
  const real = await orig<typeof import("../lib/firebaseSync")>();
  return {
    ...real,
    pushSessionOwnership: () => {},
    // live sharing's connection is not under test here: the phone counts as connected
    subscribeToConnection: () => () => {},
    subscribeToRemoteSession: (id: string, cb: (p: unknown) => void) => {
      fb.sessionListeners[id] = cb;
      return () => {};
    },
    fetchSessionLabel: async () => ({ name: "Tonight", schedule: "" }),
    claimUmpireAccess: vi.fn(async (id: string) => {
      fb.legacyClaims.push(id);
      return "ok" as const;
    }),
    pushSessionMerged: vi.fn(async (id: string, _base: unknown, baseRev: number, mine: (typeof fb.pushes)[number]["mine"]) => {
      fb.pushes.push({ id, mine });
      return { ok: true, committed: { ...mine, rev: baseRev + 1 }, dropped: [] };
    }),
    confirmSessionEnded: async () => true,
  };
});

const { useSessionStore } = await import("./useSessionStore");

const KEY = "smashmatch.v1";
const T0 = 1_798_000_000_000;
const A = "s1798000000001";
const B = "s1798000000002";
const anon = (uid: string) => ({ uid, email: "", isAnonymous: true, providerData: [] });
const googleUser = () => ({ uid: "owner-uid", email: "o@example.com", isAnonymous: false, providerData: [{ providerId: "google.com" }] });

function memoryStorage() {
  const items = new Map<string, string>();
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}
const done = (n: number, ids: [string, string, string, string]): Match => ({ id: "m" + (T0 + n * 1000), round: 0, num: n, courtId: "1", status: "completed", t1: [ids[0], ids[1]], t2: [ids[2], ids[3]], s1: 21, s2: 12, elapsedAtTick0: 0, madeBy: "app" });
const night = (name = "Tonight", extra: Record<string, unknown> = {}) => ({
  players: ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => markReady(makeBlankPlayer(id, id.toUpperCase(), "B", "ready"), T0)) as Player[],
  matches: [done(1, ["a", "b", "c", "d"]), done(2, ["e", "f", "g", "h"])],
  courts: [{ id: "1", name: "Court 1" }], completedCount: 2, totalEstimate: 0, sessionName: name, sessionSchedule: "", sessionEnded: false, sessionResultMode: "score" as const,
  requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true, hardGames: true, hardEvery: 2, pointsTo: 21,
  ...extra,
});
type Store = { current: ReturnType<typeof useSessionStore> };
const control = (c: { pin?: string | null; cohostUid?: string | null; currentSessionId?: string | null }) => act(() => fb.controlCb!({ pin: null, cohostUid: null, currentSessionId: null, ...c }));
const lib = () => {
  const r = readLibrary(localStorage);
  return r.status === "ok" ? r.library : null;
};
const typed = (r: Store, name: string) => {
  act(() => r.current.setup.onNewPlayerNameChange({ target: { value: name } } as React.ChangeEvent<HTMLInputElement>));
  act(() => r.current.setup.onAddPlayer());
};
const startNew = async (r: Store) => {
  act(() => r.current.header.onOpenSetup());
  for (const n of ["Pia", "Qori", "Rina", "Sari"]) typed(r, n);
  act(() => r.current.setup.onAddCourt());
  await act(async () => r.current.setup.finish());
};

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
  resetMemoryOutbox();
  fb.user = null;
  fb.connected = true;
  fb.sessionListeners = {};
  fb.pushes = [];
  fb.controlCb = null;
  fb.controlFor = [];
  fb.claims = [];
  fb.seatResult = "ok";
  fb.groupOfLink = null;
  fb.casCalls = [];
  fb.casResult = null;
  fb.removed = 0;
  fb.opened = 0;
  fb.legacyClaims = [];
  fb.watched = [];
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

describe("the join screen: Watch, or Host with the group's PIN", () => {
  beforeEach(() => {
    fb.user = anon("visitor-uid");
    window.history.replaceState(null, "", "/?view=sLINK");
  });
  const enter = async (pin = "123456") => {
    const hook = renderHook(() => useSessionStore());
    act(() => hook.result.current.remote.chooseRole("umpire"));
    expect(hook.result.current.remote.roleStep).toBe("pin");
    await act(async () => hook.result.current.remote.submitPin(pin));
    return hook;
  };

  it("a link made by a group takes the group's PIN: the right one gets the seat, is remembered, and opens the app to run the night", async () => {
    fb.groupOfLink = "gGROUP";
    await enter();
    expect(fb.claims).toEqual([{ gid: "gGROUP", uid: "visitor-uid", pin: "123456" }]);
    expect(JSON.parse(localStorage.getItem("smashmatch.cohost.v1")!)).toEqual({ groupId: "gGROUP", uid: "visitor-uid" });
    expect(fb.opened).toBe(1);
    expect(fb.legacyClaims).toEqual([]);
  });

  it("when the seat is taken, even the right PIN is refused with the plain message, and nothing is remembered", async () => {
    fb.groupOfLink = "gGROUP";
    fb.seatResult = "taken";
    const { result } = await enter();
    expect(result.current.remote.pinError).toBe("This session already has a host.");
    expect(localStorage.getItem("smashmatch.cohost.v1")).toBeNull();
    expect(fb.opened).toBe(0);
  });

  it("a wrong PIN, a locked phone and no connection each say so", async () => {
    fb.groupOfLink = "gGROUP";
    for (const [result, message] of [["wrong-pin", copy.gate.wrongPin], ["locked", copy.gate.locked], ["unavailable", copy.gate.syncUnavailable]] as const) {
      fb.seatResult = result;
      const { result: r, unmount } = await enter("000000");
      expect(r.current.remote.pinError).toBe(message);
      unmount();
    }
    expect(localStorage.getItem("smashmatch.cohost.v1")).toBeNull();
  });

  it("an older link, from before groups, keeps its own PIN and the scoring role it had", async () => {
    fb.groupOfLink = null;
    const { result } = await enter("424242");
    expect(fb.legacyClaims).toEqual(["sLINK"]);
    expect(fb.claims).toEqual([]);
    expect(result.current.remote.role).toBe("umpire");
  });

  it("the join screen names the two ways in: Watch, and Host with a PIN", () => {
    expect(copy.gate.watch).toBe("Watch");
    expect(`${copy.gate.umpire} · ${copy.gate.umpireSub}`).toBe("Host · PIN needed");
  });

  it("the cohost's own phone opens a link of the group straight into the app, without the PIN", async () => {
    localStorage.setItem("smashmatch.cohost.v1", JSON.stringify({ groupId: "gGROUP", uid: "visitor-uid" }));
    fb.groupOfLink = "gGROUP";
    renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.opened).toBe(1));
  });

  it("a link of another group, or a phone with no seat, stays on the join screen", async () => {
    localStorage.setItem("smashmatch.cohost.v1", JSON.stringify({ groupId: "gGROUP", uid: "visitor-uid" }));
    fb.groupOfLink = "gOTHER";
    renderHook(() => useSessionStore());
    await new Promise((r) => setTimeout(r, 40));
    expect(fb.opened).toBe(0);
    localStorage.clear();
    fb.groupOfLink = "gGROUP";
    renderHook(() => useSessionStore());
    await new Promise((r) => setTimeout(r, 40));
    expect(fb.opened).toBe(0);
  });

  it("the cohost's seat belongs to their anonymous user: a different one (a cleared browser) is a visitor again", async () => {
    localStorage.setItem("smashmatch.cohost.v1", JSON.stringify({ groupId: "gGROUP", uid: "someone-else" }));
    fb.groupOfLink = "gGROUP";
    renderHook(() => useSessionStore());
    await new Promise((r) => setTimeout(r, 40));
    expect(fb.opened).toBe(0);
  });

  it("the owner opening their own group's link goes to the app too", async () => {
    fb.user = googleUser();
    localStorage.setItem("smashmatch.account.v1", JSON.stringify({ uid: "owner-uid", groupId: "gOWNED", detached: false }));
    fb.groupOfLink = "gOWNED";
    renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.opened).toBe(1));
  });
});

describe("a cohost's phone", () => {
  beforeEach(() => {
    fb.user = anon("cohost-uid");
    localStorage.setItem("smashmatch.cohost.v1", JSON.stringify({ groupId: "gGROUP", uid: "cohost-uid" }));
  });

  it("opens straight into the app with no setup screen, and can run everything but the owner's own things", async () => {
    const { result } = renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.controlCb).not.toBeNull());
    expect(result.current.setup.open).toBe(false);
    expect(fb.controlFor).toEqual([{ gid: "gGROUP", canReadPin: false }]);
    expect(result.current.library.access.role).toBe("cohost");
    expect(result.current.manage.canSetup).toBe(true);
    expect(result.current.manage.canManageAccess).toBe(false);
    expect(result.current.library.account.available).toBe(false);
    expect(result.current.manage.sessionPin).toBe("");
  });

  it("takes the group's current night: it moves onto that link, empty, and sends nothing until the night has arrived", async () => {
    const { result } = renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.controlCb).not.toBeNull());
    control({ cohostUid: "cohost-uid", currentSessionId: A });
    await waitFor(() => expect(JSON.parse(localStorage.getItem("smashmatch.identity.v1")!).sessionId).toBe(A));
    await waitFor(() => expect(fb.sessionListeners[A]).toBeDefined());
    act(() => fb.sessionListeners[A]!(null)); // the link has nothing yet
    await new Promise((r) => setTimeout(r, 40));
    expect(fb.pushes).toEqual([]);
    act(() => fb.sessionListeners[A]!({ ...night(), rev: 4 } as FirebasePayload));
    await waitFor(() => expect(result.current.manage.playersCount).toBe(8));
    expect(result.current.setup.open).toBe(false);
    expect(fb.pushes.filter((p) => p.id === A && p.mine.players.length === 0)).toEqual([]);
  });

  it("can change setup like the owner: a court, a player, a new session", async () => {
    const { result } = renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.controlCb).not.toBeNull());
    control({ cohostUid: "cohost-uid", currentSessionId: A });
    await waitFor(() => expect(fb.sessionListeners[A]).toBeDefined());
    act(() => fb.sessionListeners[A]!({ ...night(), rev: 4 } as FirebasePayload));
    await waitFor(() => expect(result.current.manage.playersCount).toBe(8));
    act(() => result.current.manage.onAddCourt());
    expect(result.current.manage.courtsCount).toBe(2);
    expect(typeof result.current.header.onOpenSetup).toBe("function");
    act(() => result.current.header.onOpenSetup());
    expect(result.current.setup.open).toBe(true);
  });

  it("loses all of that the moment the owner takes the seat away", async () => {
    const { result } = renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.controlCb).not.toBeNull());
    control({ cohostUid: "cohost-uid", currentSessionId: A });
    expect(result.current.manage.canSetup).toBe(true);
    control({ cohostUid: null, currentSessionId: A });
    await waitFor(() => expect(result.current.manage.canSetup).toBe(false));
    expect(result.current.toast.message).toBe(copy.cohost.seatLostToast);
    expect(localStorage.getItem("smashmatch.cohost.v1")).toBeNull();
    // and nothing they do changes the night any more
    const before = result.current.manage.courtsCount;
    act(() => result.current.manage.onAddCourt());
    expect(result.current.manage.courtsCount).toBe(before);
    // after a moment to read why, the phone forgets the copy of the night and opens the group's night to watch
    await waitFor(() => expect(fb.watched).toEqual([A]), { timeout: 6000 });
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(localStorage.getItem("smashmatch.identity.v1")).toBeNull();
  });

  it("waits, and says so, while the owner hasn't started a session", async () => {
    const { result } = renderHook(() => useSessionStore());
    await waitFor(() => expect(fb.controlCb).not.toBeNull());
    control({ cohostUid: "cohost-uid", currentSessionId: null });
    expect(result.current.library.access.waitingForSession).toBe(true);
  });
});

describe("the owner's phone in a group", () => {
  const openOwner = (extra: Record<string, unknown> = {}) => {
    fb.user = googleUser();
    localStorage.setItem("smashmatch.account.v1", JSON.stringify({ uid: "owner-uid", groupId: "gOWNED", detached: false }));
    localStorage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: A, sessionPin: "123456" }));
    localStorage.setItem(KEY, JSON.stringify({ ...night(), sessionId: A, ...extra }));
    return renderHook(() => useSessionStore());
  };

  it("its night becomes the group's current session when the group has none", async () => {
    openOwner();
    await waitFor(() => expect(fb.controlCb).not.toBeNull());
    control({ pin: "246810", cohostUid: null, currentSessionId: null });
    await waitFor(() => expect(fb.casCalls).toEqual([{ gid: "gOWNED", expected: null, next: A }]));
  });

  it("sees the group's PIN and whether the seat is taken, and can remove the cohost, which makes a new PIN", async () => {
    const { result } = openOwner();
    await waitFor(() => expect(fb.controlCb).not.toBeNull());
    expect(fb.controlFor).toEqual([{ gid: "gOWNED", canReadPin: true }]);
    control({ pin: "246810", cohostUid: null, currentSessionId: A });
    expect(result.current.library.access).toMatchObject({ role: "owner", canManage: true, pin: "246810", cohostJoined: false });
    control({ pin: "246810", cohostUid: "someone", currentSessionId: A });
    expect(result.current.library.access.cohostJoined).toBe(true);
    await act(async () => result.current.library.access.onRemoveCohost());
    expect(fb.removed).toBe(1);
  });

  it("has no session PIN of its own once it has a group: the cohost PIN is the group's", async () => {
    const { result } = openOwner();
    await waitFor(() => expect(fb.controlCb).not.toBeNull());
    expect(result.current.manage.sessionPin).toBe("");
  });

  it("when the cohost starts a new night, the old night is kept with the scores Rankings showed (TC-74)", async () => {
    const { result } = openOwner();
    await waitFor(() => expect(fb.controlCb).not.toBeNull());
    control({ pin: "246810", cohostUid: "cohost-uid", currentSessionId: A });
    const shown = Object.fromEntries(result.current.rankings.rankingsVM.filter((x) => x.played > 0).map((x) => [x.name, x.score]));
    expect(Object.keys(shown)).toHaveLength(8);
    control({ pin: "246810", cohostUid: "cohost-uid", currentSessionId: B });
    await waitFor(() => expect(lib()!.sessions).toHaveLength(1));
    const night = lib()!.sessions[0];
    expect(Object.fromEntries(night.players.filter((p) => p.score !== undefined).map((p) => [p.name, p.score]))).toEqual(shown);
    const past = result.current.library.past.detail(night.id)!;
    expect(past.canShareRankings).toBe(true);
    expect(Object.fromEntries(past.rankings.map((x) => [x.name, x.score]))).toEqual(shown);
  });

  it("when the cohost starts a new night, moves onto it, keeps the old night in Past sessions, and says so", async () => {
    const { result } = openOwner();
    await waitFor(() => expect(fb.controlCb).not.toBeNull());
    control({ pin: "246810", cohostUid: "cohost-uid", currentSessionId: A });
    expect(fb.casCalls).toEqual([]);
    control({ pin: "246810", cohostUid: "cohost-uid", currentSessionId: B });
    await waitFor(() => expect(JSON.parse(localStorage.getItem("smashmatch.identity.v1")!).sessionId).toBe(B));
    expect(result.current.toast.message).toBe(copy.cohost.switched);
    expect(lib()!.sessions).toHaveLength(1);
    expect(lib()!.sessions[0]).toMatchObject({ id: "n" + A, sessionId: A, kind: "full" });
    expect(lib()!.sessions[0].matches).toHaveLength(2);
    // the old night's final copy is on its way to its own link, ended
    await waitFor(() => expect(fb.pushes.find((p) => p.id === A && p.mine.sessionEnded)).toBeTruthy());
    // and tonight is whatever is on the new link
    await waitFor(() => expect(fb.sessionListeners[B]).toBeDefined());
    expect(result.current.manage.playersCount).toBe(0);
    act(() => fb.sessionListeners[B]!({ ...night("New night", { matches: [], completedCount: 0 }), rev: 2 } as FirebasePayload));
    await waitFor(() => expect(result.current.manage.playersCount).toBe(8));
    expect(fb.pushes.filter((p) => p.id === B && p.mine.players.length === 0)).toEqual([]);
  });

  it("a wizard left open is closed when the other phone starts a night, and nothing of it is kept", async () => {
    const { result } = openOwner();
    await waitFor(() => expect(fb.controlCb).not.toBeNull());
    control({ pin: "246810", cohostUid: null, currentSessionId: A });
    act(() => result.current.header.onOpenSetup());
    typed(result, "Pia");
    expect(result.current.setup.open).toBe(true);
    control({ pin: "246810", cohostUid: null, currentSessionId: B });
    await waitFor(() => expect(result.current.setup.open).toBe(false));
    expect(lib()!.sessions[0]).toMatchObject({ id: "n" + A });
    expect(lib()!.sessions[0].matches).toHaveLength(2); // the night that was put away, not the draft
  });

  describe("starting a new session", () => {
    it("makes it the group's current session first, only if the current one is still this phone's, then switches", async () => {
      const { result } = openOwner();
      await waitFor(() => expect(fb.controlCb).not.toBeNull());
      control({ pin: "246810", cohostUid: null, currentSessionId: A });
      await startNew(result);
      expect(fb.casCalls).toHaveLength(1);
      expect(fb.casCalls[0]).toMatchObject({ gid: "gOWNED", expected: A });
      const next = fb.casCalls[0].next;
      expect(JSON.parse(localStorage.getItem("smashmatch.identity.v1")!).sessionId).toBe(next);
      expect(result.current.manage.playersCount).toBe(4);
      expect(lib()!.sessions[0]).toMatchObject({ id: "n" + A });
    });

    it("when the other phone started first, follows that night instead, keeps this one's old night, and says so", async () => {
      const { result } = openOwner();
      await waitFor(() => expect(fb.controlCb).not.toBeNull());
      control({ pin: "246810", cohostUid: "cohost-uid", currentSessionId: A });
      fb.casResult = { won: false, current: B };
      await startNew(result);
      await waitFor(() => expect(JSON.parse(localStorage.getItem("smashmatch.identity.v1")!).sessionId).toBe(B));
      expect(result.current.toast.message).toBe(copy.cohost.startedFirst);
      expect(result.current.setup.open).toBe(false);
      expect(lib()!.sessions).toHaveLength(1);
      expect(lib()!.sessions[0]).toMatchObject({ id: "n" + A });
    });

    it("without a connection it doesn't start (two phones could each end up on a night of their own), and nothing changes", async () => {
      const { result } = openOwner();
      await waitFor(() => expect(fb.controlCb).not.toBeNull());
      control({ pin: "246810", cohostUid: null, currentSessionId: A });
      act(() => fb.connectedCb!({ val: () => false }));
      act(() => result.current.header.onOpenSetup());
      typed(result, "Pia");
      act(() => result.current.setup.onAddCourt());
      await act(async () => result.current.setup.finish());
      expect(fb.casCalls).toEqual([]);
      expect(result.current.toast.message).toBe(copy.cohost.needsConnection);
      expect(result.current.setup.open).toBe(true);
      expect(JSON.parse(localStorage.getItem("smashmatch.identity.v1")!).sessionId).toBe(A);
      expect(lib()!.sessions).toHaveLength(0);
    });
  });

  it("a phone with no group (no Google account yet) starts a session as it always did", async () => {
    fb.user = anon("plain-uid");
    localStorage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: A, sessionPin: "123456" }));
    localStorage.setItem(KEY, JSON.stringify({ ...night(), sessionId: A }));
    const { result } = renderHook(() => useSessionStore());
    await startNew(result);
    expect(fb.casCalls).toEqual([]);
    expect(JSON.parse(localStorage.getItem("smashmatch.identity.v1")!).sessionId).not.toBe(A);
    expect(result.current.library.access.role).toBeNull();
    expect(result.current.library.access.canManage).toBe(true); // told to sign in to add a cohost
    expect(result.current.manage.sessionPin).toBe("123456"); // its own PIN, as before
    void OUTBOX_KEY;
  });
});
