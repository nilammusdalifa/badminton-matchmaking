// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../lib/copy";
import { LIBRARY_KEY, readLibrary } from "../lib/library";
import { buildBackup } from "../lib/libraryImport";
import { addRegular, emptyLibrary } from "../lib/library";
import { makeBlankPlayer } from "../lib/session";
import { useSessionStore } from "./useSessionStore";

// Phase 1: what the phone keeps for itself (regulars, past sessions), apart from the live session.
const KEY = "smashmatch.v1";
const NOW = Date.UTC(2026, 11, 27, 12, 0, 0);

const savedState = (extra: Record<string, unknown> = {}) => ({
  players: [
    { ...makeBlankPlayer("p1", "Andi", "A", "ready") },
    { ...makeBlankPlayer("p2", "Budi", "B", "ready"), tierUnconfirmed: true },
    { ...makeBlankPlayer("p3", "Citra", "C", "ready"), isHost: true },
    makeBlankPlayer("p4", "Dewi", "C", "ready"),
  ],
  matches: [],
  courts: [{ id: "1", name: "Court 1" }],
  completedCount: 0,
  totalEstimate: 0,
  sessionName: "Wednesday",
  sessionSchedule: "",
  sessionEnded: false,
  sessionResultMode: "score",
  requestedPairs: [],
  photoReminderShown: false,
  queue: [],
  planAhead: true,
  ...extra,
});
const oldHistory = [{ id: "s1", name: "Old night", schedule: "Wed", endedAt: new Date(NOW - 86_400_000).toISOString(), completedCount: 9, playersCount: 8, courtsCount: 2, topRankings: [{ rank: 1, name: "Andi", wins: 5, losses: 1 }] }];

function memoryStorage() {
  const items = new Map<string, string>();
  return { items, getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}
const lib = () => {
  const r = readLibrary(localStorage);
  return r.status === "ok" ? r.library : null;
};

describe("first run: what is already on this phone becomes regulars", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    vi.stubGlobal("localStorage", memoryStorage());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("makes regulars of the players on the phone, keeping ids and confirmed tiers, and saves them under their own key", () => {
    localStorage.setItem(KEY, JSON.stringify(savedState({ history: oldHistory })));
    renderHook(() => useSessionStore());
    const saved = lib()!;
    expect(saved.regulars.map((r) => [r.id, r.name, r.tier, r.tierConfirmed, r.isHost])).toEqual([
      ["p1", "Andi", "A", true, false],
      ["p2", "Budi", "B", false, false],
      ["p3", "Citra", "C", true, true],
      ["p4", "Dewi", "C", true, false],
    ]);
  });

  it("shows old history as summary only past sessions, then stops writing history to the live save", () => {
    localStorage.setItem(KEY, JSON.stringify(savedState({ history: oldHistory })));
    const { result } = renderHook(() => useSessionStore());
    expect(lib()!.sessions.map((s) => [s.kind, s.name, s.savedFrom])).toEqual([["summary", "Old night", "legacy"]]);
    act(() => result.current.session.courtsVM[0].suggestion!.onStart()); // any change saves the session again
    expect(JSON.parse(localStorage.getItem(KEY)!).history).toBeUndefined();
  });

  it("keeps the old history in the live save until the library has really been saved", () => {
    localStorage.setItem(KEY, JSON.stringify(savedState({ history: oldHistory })));
    const real = localStorage as unknown as ReturnType<typeof memoryStorage>;
    // the phone is full for the library but not for the live save
    vi.stubGlobal("localStorage", { ...real, setItem: (k: string, v: string) => { if (k === LIBRARY_KEY) throw Object.assign(new Error("full"), { name: "QuotaExceededError" }); real.setItem(k, v); } });
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.session.courtsVM[0].suggestion!.onStart());
    expect(JSON.parse(real.getItem(KEY)!).history).toHaveLength(1);
  });

  it("opens an old save that has history and no library, and an old save with nothing at all", () => {
    localStorage.setItem(KEY, JSON.stringify(savedState({ history: oldHistory })));
    expect(renderHook(() => useSessionStore()).result.current.manage.playersCount).toBe(4);
    localStorage.clear();
    expect(() => renderHook(() => useSessionStore())).not.toThrow();
  });

  it("does not make regulars again on the next start", () => {
    localStorage.setItem(KEY, JSON.stringify(savedState()));
    renderHook(() => useSessionStore());
    const once = lib()!.regulars.length;
    renderHook(() => useSessionStore());
    expect(lib()!.regulars).toHaveLength(once);
  });
});

describe("a library that is damaged, newer or can't be saved", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem(KEY, JSON.stringify(savedState()));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("opens the app with the live session when the saved library is garbage, keeps a copy, and says so", () => {
    localStorage.setItem(LIBRARY_KEY, "{not json");
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.manage.playersCount).toBe(4);
    expect(result.current.library.notice).toBe(copy.library.noticeUnreadableKept);
    const kept = [...(localStorage as unknown as ReturnType<typeof memoryStorage>).items.entries()].find(([k]) => k.includes(".unreadable."));
    expect(kept?.[1]).toBe("{not json");
  });

  it("leaves a newer app's library alone", () => {
    const raw = JSON.stringify({ version: 7, regulars: [], sessions: [] });
    localStorage.setItem(LIBRARY_KEY, raw);
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.library.notice).toBe(copy.library.noticeNewer);
    expect(localStorage.getItem(LIBRARY_KEY)).toBe(raw);
  });

  it("keeps the live session working when the phone is full, and tells the organizer", () => {
    const real = localStorage as unknown as ReturnType<typeof memoryStorage>;
    vi.stubGlobal("localStorage", { ...real, setItem: (k: string, v: string) => { if (k === LIBRARY_KEY) throw Object.assign(new Error("full"), { name: "QuotaExceededError" }); real.setItem(k, v); } });
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.library.notice).toBe(copy.library.saveFull);
    act(() => result.current.session.courtsVM[0].suggestion!.onStart());
    expect(result.current.session.courtsVM[0].suggestion).toBeNull(); // a match is on court
    expect(JSON.parse(real.getItem(KEY)!).matches).toHaveLength(1);
  });
});

describe("asking the phone to keep the data", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks for persistent storage once where the browser supports it", async () => {
    vi.stubGlobal("localStorage", memoryStorage());
    const persist = vi.fn().mockResolvedValue(true);
    vi.stubGlobal("navigator", { ...navigator, storage: { persist, persisted: vi.fn().mockResolvedValue(false) } });
    renderHook(() => useSessionStore());
    await waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
  });

  it("does nothing where it isn't supported", () => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("navigator", { ...navigator, storage: undefined });
    expect(() => renderHook(() => useSessionStore())).not.toThrow();
  });
});

describe("backup and restore", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    localStorage.setItem(KEY, JSON.stringify(savedState()));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("saves one JSON file through the share sheet", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, canShare: () => true, share });
    const { result } = renderHook(() => useSessionStore());
    await act(() => result.current.library.backup.save());
    expect(share).toHaveBeenCalledTimes(1);
    const file = share.mock.calls[0][0].files[0] as File;
    expect(file.name).toMatch(/^smashmatch-backup-.*\.json$/);
    const parsed = JSON.parse(await file.text());
    expect(parsed.kind).toBe("smashmatch-backup");
    expect(parsed.library.regulars).toHaveLength(4);
  });

  it("falls back to a download when the phone can't share files", async () => {
    vi.stubGlobal("navigator", { ...navigator, canShare: undefined, share: undefined });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const { result } = renderHook(() => useSessionStore());
    await act(() => result.current.library.backup.save());
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });

  it("checks a file before it changes anything, shows what will change, and merges only after a yes", async () => {
    const { result } = renderHook(() => useSessionStore());
    const backup = addRegular(addRegular(emptyLibrary(), { id: "x1", name: "Eko", tier: "B", tierConfirmed: true }, NOW), { id: "x2", name: "andi", tier: "A", tierConfirmed: true }, NOW);
    await act(() => result.current.library.backup.chooseFile(new File([buildBackup(backup, NOW)], "b.json")));
    expect(result.current.library.backup.pending).toMatchObject({ plan: { regulars: { added: 1, sameByName: 1 } } });
    expect(lib()!.regulars).toHaveLength(4); // nothing changed yet
    act(() => result.current.library.backup.confirm());
    expect(result.current.library.backup.pending).toBeNull();
    expect(lib()!.regulars.filter((r) => r.deletedAt === null).map((r) => r.name).sort()).toEqual(["Andi", "Budi", "Citra", "Dewi", "Eko"]);
  });

  it("refuses a file that isn't a backup, with a plain message, and changes nothing", async () => {
    const { result } = renderHook(() => useSessionStore());
    await act(() => result.current.library.backup.chooseFile(new File(["hello"], "notes.txt")));
    expect(result.current.library.backup.pending).toBeNull();
    expect(result.current.toast.message).toBe(copy.library.restoreNotBackup);
    expect(lib()!.regulars).toHaveLength(4);
  });

  it("cancelling leaves everything as it was", async () => {
    const { result } = renderHook(() => useSessionStore());
    const backup = addRegular(emptyLibrary(), { id: "x1", name: "Eko", tier: "B", tierConfirmed: true }, NOW);
    await act(() => result.current.library.backup.chooseFile(new File([buildBackup(backup, NOW)], "b.json")));
    act(() => result.current.library.backup.cancel());
    expect(result.current.library.backup.pending).toBeNull();
    expect(lib()!.regulars).toHaveLength(4);
  });
});
