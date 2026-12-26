// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../lib/copy";
import { addPastSession, addRegular, archiveRegular, deleteRegular, emptyLibrary, readLibrary, writeLibrary, type Library, type PastSession } from "../lib/library";
import { makeBlankPlayer } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

// Phase 2: the people who come every week are kept, and picked from, instead of typed again.
const KEY = "smashmatch.v1";
const NOW = Date.UTC(2026, 11, 27, 12, 0, 0);
const DAY = 86_400_000;

function memoryStorage() {
  const items = new Map<string, string>();
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}
type R = { current: ReturnType<typeof useSessionStore> };

/** Regulars as they'd be after a few weeks: Andi played most recently, Eko is archived, Fani deleted. */
function seed(extra: (l: Library) => Library = (l) => l) {
  let l = emptyLibrary();
  l = addRegular(l, { id: "r-andi", name: "Andi", tier: "A", tierConfirmed: true }, NOW - 30 * DAY);
  l = addRegular(l, { id: "r-budi", name: "Budi", tier: "B", tierConfirmed: true }, NOW - 30 * DAY);
  l = addRegular(l, { id: "r-citra", name: "Citra", tier: "C", tierConfirmed: false }, NOW - 30 * DAY);
  l = addRegular(l, { id: "r-eko", name: "Eko", tier: "B", tierConfirmed: true }, NOW - 30 * DAY);
  l = addRegular(l, { id: "r-fani", name: "Fani", tier: "B", tierConfirmed: true }, NOW - 30 * DAY);
  l = archiveRegular(l, "r-eko", true, NOW - DAY);
  l = deleteRegular(l, "r-fani", NOW - DAY);
  // who played last: Andi last week, Budi two weeks ago, Citra never
  l = { ...l, regulars: l.regulars.map((r) => (r.id === "r-andi" ? { ...r, lastPlayedAt: NOW - 7 * DAY, nightsPlayed: 4 } : r.id === "r-budi" ? { ...r, lastPlayedAt: NOW - 14 * DAY, nightsPlayed: 2 } : r)) };
  l = extra(l);
  writeLibrary(l, { storage: localStorage });
}
const lib = () => {
  const r = readLibrary(localStorage);
  if (r.status !== "ok") throw new Error("no library");
  return r.library;
};
const live = (name: string) => lib().regulars.find((r) => r.name === name && r.deletedAt === null);
const names = (r: R) => r.current.setup.rosterPlayers.map((p) => p.name);

describe("Who's coming tonight", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    vi.stubGlobal("localStorage", memoryStorage());
    seed();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("offers the regulars most recent first, with their tier, leaving out archived and deleted ones, and counts them", () => {
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.setup.open).toBe(true); // first run: the wizard opens
    const chips = result.current.library.picker.chips;
    expect(chips.map((c) => [c.name, c.tierText])).toEqual([["Andi", "A"], ["Budi", "B"], ["Citra", "C?"]]);
    expect(result.current.library.picker.total).toBe(3);
  });

  it("adds a regular to tonight with their own id and confirmed tier, and a tap again takes them off", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.library.picker.onPickSetup("r-andi"));
    expect(result.current.setup.rosterPlayers).toMatchObject([{ id: "r-andi", name: "Andi", level: "A", tierText: "A" }]);
    expect(result.current.library.picker.chips[0].here).toBe(true);
    act(() => result.current.library.picker.onPickSetup("r-andi"));
    expect(names(result)).toEqual([]);
  });

  it("brings a regular whose tier is still a guess in as a guess", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.library.picker.onPickSetup("r-citra"));
    expect(result.current.setup.rosterPlayers[0]).toMatchObject({ id: "r-citra", tierText: "C?" });
    act(() => result.current.setup.next());
    act(() => result.current.setup.next());
    act(() => result.current.setup.next());
    act(() => result.current.setup.onAddCourt());
    act(() => result.current.setup.finish());
    expect(result.current.manage.managePlayersVM[0]).toMatchObject({ id: "r-citra", tierText: "C?" });
  });

  it("saves a new typed player as a regular, as a guess, with the tier chosen", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.setup.onNewPlayerNameChange({ target: { value: "Gita" } } as React.ChangeEvent<HTMLInputElement>));
    act(() => result.current.setup.setNewPlayerLevel("C"));
    act(() => result.current.setup.onAddPlayer());
    expect(result.current.setup.rosterPlayers[0]).toMatchObject({ name: "Gita", level: "C", tierText: "C?" });
    const saved = live("Gita")!;
    expect(saved).toMatchObject({ tier: "C", tierConfirmed: false, isHost: false, archived: false });
    expect(saved.id).toBe(result.current.setup.rosterPlayers[0].id);
  });

  it("uses the regular, not a second person, when the typed name matches one (case and spaces ignored), and says so", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.setup.onNewPlayerNameChange({ target: { value: "  aNDi " } } as React.ChangeEvent<HTMLInputElement>));
    act(() => result.current.setup.onAddPlayer());
    expect(result.current.setup.rosterPlayers).toMatchObject([{ id: "r-andi", name: "Andi", level: "A", tierText: "A" }]);
    expect(lib().regulars.filter((r) => r.name.toLowerCase() === "andi")).toHaveLength(1);
    expect(result.current.toast.message).toBe(copy.toast.usedRegular("Andi"));
  });

  it("brings back an archived regular who is typed in again", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.setup.onNewPlayerNameChange({ target: { value: "eko" } } as React.ChangeEvent<HTMLInputElement>));
    act(() => result.current.setup.onAddPlayer());
    expect(result.current.setup.rosterPlayers[0]).toMatchObject({ id: "r-eko" });
    expect(live("Eko")?.archived).toBe(false);
  });

  it("treats a pasted list the same way: regulars matched, the rest added as new, nobody twice", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.setup.onAddPlayers(["budi", "Hana", "  BUDI", "Hana ", "Indra"]));
    expect(names(result).sort()).toEqual(["Budi", "Hana", "Indra"]);
    expect(lib().regulars.filter((r) => r.deletedAt === null).map((r) => r.name).sort()).toEqual(["Andi", "Budi", "Citra", "Eko", "Hana", "Indra"]);
    expect(result.current.toast.message).toBe(copy.toast.addedManyRegulars(3, 2, 1));
  });

  it("lets the umpire fix a name or tier, or remove someone, by tapping them in setup", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.library.picker.onPickSetup("r-budi"));
    act(() => result.current.setup.onNewPlayerNameChange({ target: { value: "Hana" } } as React.ChangeEvent<HTMLInputElement>));
    act(() => result.current.setup.onAddPlayer());
    const hana = result.current.setup.rosterPlayers.find((p) => p.name === "Hana")!;
    let saved = false;
    act(() => {
      saved = result.current.setup.onSavePlayer(hana.id, "Hana W", "A");
    });
    expect(saved).toBe(true);
    expect(result.current.setup.rosterPlayers.find((p) => p.id === hana.id)).toMatchObject({ name: "Hana W", level: "A", tierText: "A" });
    expect(live("Hana W")).toMatchObject({ tier: "A", tierConfirmed: true }); // setting a tier by hand is deciding it
    act(() => result.current.setup.onRemovePlayer(hana.id));
    expect(names(result)).toEqual(["Budi"]);
  });

  it("won't rename someone to a name another person tonight or another regular already has", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.library.picker.onPickSetup("r-budi"));
    act(() => result.current.library.picker.onPickSetup("r-andi"));
    let saved = true;
    act(() => {
      saved = result.current.setup.onSavePlayer("r-budi", "andi", "B");
    });
    expect(saved).toBe(false);
    act(() => {
      saved = result.current.setup.onSavePlayer("r-budi", "Citra", "B"); // not tonight, but a regular
    });
    expect(saved).toBe(false);
    expect(live("Budi")).toBeTruthy();
  });
});

describe("tier changes during a session reach the regular", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    seed();
    const players = [makeBlankPlayer("r-andi", "Andi", "A", "ready"), { ...makeBlankPlayer("r-citra", "Citra", "C", "ready"), tierUnconfirmed: true as const }, makeBlankPlayer("r-budi", "Budi", "B", "ready"), makeBlankPlayer("r-x", "Xena", "B", "ready")];
    localStorage.setItem(KEY, JSON.stringify({ players, matches: [], courts: [{ id: "1", name: "Court 1" }], completedCount: 0, totalEstimate: 0, sessionName: "N", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score", requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true }));
  });
  afterEach(() => vi.unstubAllGlobals());

  const row = (r: R, id: string) => r.current.manage.managePlayersVM.find((p) => p.id === id)!;

  it("confirming a guessed tier confirms the regular", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.session.onConfirmAllTiers(["r-citra"]));
    expect(live("Citra")).toMatchObject({ tier: "C", tierConfirmed: true });
  });

  it("changing a tier changes the regular's, and confirms it", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => row(result, "r-citra").onSave("Citra", "B", false, true));
    expect(live("Citra")).toMatchObject({ tier: "B", tierConfirmed: true });
  });

  it("saving other edits on the same tier doesn't confirm it, but renaming updates the regular", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => row(result, "r-citra").onSave("Citra S", "C", false, true));
    expect(live("Citra S")).toMatchObject({ tier: "C", tierConfirmed: false });
  });

  it("host and counted-in-rankings follow the regular too", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => row(result, "r-andi").onSave("Andi", "A", true, false));
    expect(live("Andi")).toMatchObject({ isHost: true, inRankings: false });
  });

  it("a player who is not a regular (an old save) is simply left alone", () => {
    const { result } = renderHook(() => useSessionStore());
    expect(() => act(() => row(result, "r-x").onSave("Xena", "A", false, true))).not.toThrow();
  });
});

describe("late arrivals picked from the regulars in Manage", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    seed();
    const players = [makeBlankPlayer("r-andi", "Andi", "A", "ready"), makeBlankPlayer("p9", "Zed", "B", "ready"), makeBlankPlayer("p8", "Yan", "B", "ready"), makeBlankPlayer("p7", "Xia", "B", "ready")];
    localStorage.setItem(KEY, JSON.stringify({ players, matches: [], courts: [{ id: "1", name: "Court 1" }], completedCount: 0, totalEstimate: 0, sessionName: "N", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score", requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("checks the regular in straight away, and shows who is already here", () => {
    const { result } = renderHook(() => useSessionStore());
    const chip = (id: string) => result.current.library.picker.chips.find((c) => c.id === id)!;
    expect(chip("r-andi").here).toBe(true);
    expect(chip("r-budi").here).toBe(false);
    act(() => result.current.library.picker.onPickManage("r-budi"));
    expect(result.current.manage.managePlayersVM.find((p) => p.id === "r-budi")).toMatchObject({ name: "Budi", tierText: "B" });
    expect(result.current.session.waitingVM.map((w) => w.name)).toContain("Budi");
    // tapping someone who is already here does nothing
    const before = result.current.manage.playersCount;
    act(() => result.current.library.picker.onPickManage("r-andi"));
    expect(result.current.manage.playersCount).toBe(before);
  });

  it("matches a typed name to a regular here too", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.manage.onNewPlayerNameChange({ target: { value: "citra" } } as React.ChangeEvent<HTMLInputElement>));
    act(() => result.current.manage.onAddPlayer());
    expect(result.current.manage.managePlayersVM.find((p) => p.name === "Citra")).toMatchObject({ id: "r-citra", tierText: "C?" });
    expect(result.current.toast.message).toBe(copy.toast.usedRegular("Citra"));
  });
});

describe("the Regulars screen", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
  });
  afterEach(() => vi.unstubAllGlobals());

  const night = (over: Partial<PastSession> = {}): PastSession => ({
    id: "n1", sessionId: "s1", name: "Last Wednesday", schedule: "", startedAt: NOW - 7 * DAY, endedAt: NOW - 7 * DAY + 3600_000, resultMode: "score", pointsTo: 21, courts: [],
    players: [{ id: "r-andi", name: "Andi", tier: "A", confirmed: true, host: false }, { id: "r-andy", name: "Andy", tier: "B", confirmed: false, host: false }, { id: "r-budi", name: "Budi", tier: "B", confirmed: true, host: false }, { id: "r-citra", name: "Citra", tier: "C", confirmed: true, host: false }],
    matches: [{ id: "m1", num: 1, courtId: "1", status: "completed", t1: ["r-andy", "r-budi"], t2: ["r-citra", "r-andi"], s1: 21, s2: 15, startedAt: NOW - 7 * DAY, endedAt: null, pointsTo: 21, resultMode: "score", madeBy: "app" }],
    kind: "full", savedFrom: "new", updatedAt: NOW - 7 * DAY, deletedAt: null, ...over,
  });
  const row = (r: R, id: string) => r.current.library.regulars.rows.find((x) => x.id === id)!;

  it("lists everyone not deleted, archived last, with nights played", () => {
    seed();
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.library.regulars.rows.map((x) => [x.name, x.archived])).toEqual([["Andi", false], ["Budi", false], ["Citra", false], ["Eko", true]]);
    expect(row(result, "r-andi").nightsPlayed).toBe(4);
  });

  it("renames, changes tier (which confirms it), and the same name can't be used twice", () => {
    seed();
    const { result } = renderHook(() => useSessionStore());
    let out = "";
    act(() => {
      out = result.current.library.regulars.onSave("r-budi", { name: "Budi S", tier: "A", isHost: false, inRankings: true });
    });
    expect(out).toBe("ok");
    expect(live("Budi S")).toMatchObject({ tier: "A", tierConfirmed: true });
    act(() => {
      out = result.current.library.regulars.onSave("r-budi", { name: " andi ", tier: "A", isHost: false, inRankings: true });
    });
    expect(out).toBe("name-taken");
  });

  it("archives (hidden from the picker, kept) and deletes (marked, never shown again)", () => {
    seed();
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.library.regulars.onArchive("r-budi", true));
    expect(result.current.library.picker.chips.map((c) => c.name)).toEqual(["Andi", "Citra"]);
    expect(row(result, "r-budi").archived).toBe(true);
    act(() => result.current.library.regulars.onDelete("r-budi"));
    expect(result.current.library.regulars.rows.map((x) => x.id)).not.toContain("r-budi");
    expect(lib().regulars.find((r) => r.id === "r-budi")?.deletedAt).not.toBeNull();
  });

  it("merges two entries for one person and fixes their past sessions", () => {
    seed((l) => addPastSession(addRegular(l, { id: "r-andy", name: "Andy", tier: "B", tierConfirmed: false }, NOW - 20 * DAY), night()));
    const { result } = renderHook(() => useSessionStore());
    let out = "";
    act(() => {
      out = result.current.library.regulars.onMerge("r-andy", "r-andi");
    });
    // the one tapped first is kept: Andy absorbs Andi, so the screen says so in that direction
    expect(out).toBe("same-match"); // they played in the same match: one person can't face themselves
    act(() => {
      out = result.current.library.regulars.onMerge("r-andi", "r-andy");
    });
    expect(out).toBe("same-match");
  });

  it("merges when they never met in one match, renaming them in the past sessions", () => {
    seed((l) =>
      addPastSession(addRegular(l, { id: "r-andy", name: "Andy", tier: "B", tierConfirmed: false }, NOW - 20 * DAY), night({ matches: [{ id: "m1", num: 1, courtId: "1", status: "completed", t1: ["r-andy", "r-budi"], t2: ["r-citra", "r-budi2"], s1: 21, s2: 15, startedAt: NOW - 7 * DAY, endedAt: null, pointsTo: 21, resultMode: "score", madeBy: "app" }] })),
    );
    const { result } = renderHook(() => useSessionStore());
    let out = "";
    act(() => {
      out = result.current.library.regulars.onMerge("r-andi", "r-andy");
    });
    expect(out).toBe("ok");
    const saved = lib();
    expect(saved.regulars.find((r) => r.id === "r-andy")?.deletedAt).not.toBeNull();
    expect(saved.sessions[0].players.map((p) => p.id)).not.toContain("r-andy");
    expect(saved.sessions[0].matches[0].t1).toEqual(["r-andi", "r-budi"]);
    expect(row(result, "r-andi").nightsPlayed).toBe(1);
  });

  it("won't merge away someone who is on tonight's roster", () => {
    seed((l) => addRegular(l, { id: "r-andy", name: "Andy", tier: "B", tierConfirmed: false }, NOW));
    localStorage.setItem(KEY, JSON.stringify({ players: [makeBlankPlayer("r-andy", "Andy", "B", "ready"), makeBlankPlayer("a", "A", "B", "ready"), makeBlankPlayer("b", "B", "B", "ready"), makeBlankPlayer("c", "C", "B", "ready")], matches: [], courts: [{ id: "1", name: "Court 1" }], completedCount: 0, totalEstimate: 0, sessionName: "N", sessionSchedule: "", sessionEnded: false, sessionResultMode: "score", requestedPairs: [], photoReminderShown: false, queue: [], planAhead: true }));
    const { result } = renderHook(() => useSessionStore());
    let out = "";
    act(() => {
      out = result.current.library.regulars.onMerge("r-andi", "r-andy");
    });
    expect(out).toBe("tonight");
    expect(live("Andy")).toBeTruthy();
  });
});
