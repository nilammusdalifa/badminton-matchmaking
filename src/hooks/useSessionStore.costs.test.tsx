// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../lib/copy";
import { formatRp } from "../lib/locale";
import { mergeCostBooks, type CostBook } from "../lib/costs";
import { HOST_COSTS_KEY, OWN_COSTS_KEY, readCosts } from "../lib/costsStorage";
import { addRegular, emptyLibrary } from "../lib/library";
import { buildBackup } from "../lib/libraryImport";
import { snapshotNight } from "../lib/pastSession";
import { makeBlankPlayer } from "../lib/session";
import { KEY, fresh, lib, memoryStorage, play, playNight, startNewSession, type R } from "./playNight.testutil";
import { useSessionStore } from "./useSessionStore";

// Costs through the real path: a night played in the store, costs entered on the results screen, and what happens to them
// when the night is put away, erased, reopened, deleted, restored or backed up. Nothing here is a night made by hand.
const LINK = "s123456";
const NIGHT = "n" + LINK;
const sheet = (r: R) => r.current.costs!.sheet!;
const open = (r: R) => act(() => r.current.costs!.openTonight());
const enterCosts = (r: R, court = "300000", shuttle = "85000", note = "Bank 123") => {
  act(() => sheet(r).setAmount("court", court));
  act(() => sheet(r).setAmount("shuttle", shuttle));
  act(() => sheet(r).setPaymentNote(note));
};
const saved = (key = OWN_COSTS_KEY) => readCosts(key, localStorage).book;
/** After an erase everyone is "not checked in": the host checks them in again with the real button, then a match can start. */
const checkEveryoneIn = (r: R) => {
  for (const row of r.current.manage.managePlayersVM) {
    const checkIn = row.actions.find((a) => a.label === copy.status.checkIn);
    if (checkIn) act(() => checkIn.onClick());
  }
};

describe("costs follow a night", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
    window.history.replaceState(null, "", "/");
    localStorage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: LINK, sessionPin: "123456" }));
    localStorage.setItem(KEY, JSON.stringify(fresh()));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("the message to share is the night's own list, with who has paid and where to pay", () => {
    const { result } = renderHook(() => useSessionStore());
    playNight(result, 6);
    open(result);
    enterCosts(result);
    const first = sheet(result).result.rows[0];
    act(() => sheet(result).setPaid(first.id, true));
    const text = sheet(result).message;
    expect(text.split("\n")[0]).toMatch(/^\*Wednesday\* · /);
    expect(text).toContain("Total: Rp 385.000");
    expect(text).toContain(`1. ${first.name}: ${formatRp(first.owes)} (paid)`);
    expect(text).toContain("Pay to:\nBank 123");
  });

  it("the date is the night's last activity, not today: a day later the sheet, the message and Past sessions still agree", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-02T05:00:00Z")); // Sat 2 Jan, midday in Jakarta
    const { result } = renderHook(() => useSessionStore());
    playNight(result, 6);
    open(result);
    expect(sheet(result).dateLabel).toBe("Sat, 2 Jan 2027");
    act(() => sheet(result).onClose());
    vi.setSystemTime(new Date("2027-01-03T05:00:00Z")); // the next day
    open(result);
    expect(sheet(result).dateLabel).toBe("Sat, 2 Jan 2027");
    expect(sheet(result).message.split("\n")[0]).toContain("Sat, 2 Jan 2027");
    act(() => sheet(result).onClose());
    await startNewSession(result);
    act(() => result.current.costs!.openNight(lib()!.sessions[0].id));
    expect(sheet(result).dateLabel).toBe("Sat, 2 Jan 2027");
    expect(sheet(result).message.split("\n")[0]).toContain("Sat, 2 Jan 2027");
  });

  it("a night that runs past midnight is dated by its last activity, everywhere the same", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-02T16:30:00Z")); // 23:30 in Jakarta
    const { result } = renderHook(() => useSessionStore());
    playNight(result, 3);
    vi.setSystemTime(new Date("2027-01-02T17:20:00Z")); // 00:20 on Sun 3 Jan
    play(result, 21, 16);
    vi.setSystemTime(new Date("2027-01-04T09:00:00Z")); // two days later, when the host opens the costs
    open(result);
    expect(sheet(result).dateLabel).toBe("Sun, 3 Jan 2027");
    act(() => sheet(result).onClose());
    await startNewSession(result);
    act(() => result.current.costs!.openNight(lib()!.sessions[0].id));
    expect(sheet(result).dateLabel).toBe("Sun, 3 Jan 2027");
  });

  it("costs entered on the results screen are there in Past sessions after a new session", async () => {
    const { result } = renderHook(() => useSessionStore());
    playNight(result, 6);
    expect(result.current.costs!.canSplitTonight).toBe(true);
    open(result);
    enterCosts(result);
    const who = sheet(result).result.rows.map((r) => r.id);
    act(() => sheet(result).setPaid(who[0], true));
    const rows = sheet(result).result.rows.length;
    act(() => sheet(result).onClose());
    expect(result.current.costs!.sheet).toBeNull();

    await startNewSession(result);
    const id = lib()!.sessions[0].id;
    expect(id).toBe(NIGHT);
    act(() => result.current.costs!.openNight(id));
    expect(sheet(result).details).toMatchObject({ court: 300000, shuttle: 85000, paymentNote: "Bank 123" });
    expect(sheet(result).result.total).toBe(385000);
    expect(sheet(result).result.rows).toHaveLength(rows);
    expect(sheet(result).result.rows.find((r) => r.id === who[0])?.paid).not.toBeNull();
  });

  it("erase moves the costs to the saved copy, and the next night on the same link has none", () => {
    const { result } = renderHook(() => useSessionStore());
    playNight(result, 6);
    open(result);
    enterCosts(result);
    act(() => sheet(result).setPaid(sheet(result).result.rows[0].id, true));
    act(() => sheet(result).onClose());

    act(() => result.current.manage.onResetSession());
    act(() => result.current.confirm.onConfirm());
    const copyId = lib()!.sessions[0].id;
    expect(copyId).not.toBe(NIGHT);
    act(() => result.current.costs!.openNight(copyId));
    expect(sheet(result).details.court).toBe(300000);
    expect(sheet(result).result.rows.some((r) => r.paid !== null)).toBe(true);
    act(() => sheet(result).onClose());

    // the next night on the same link
    expect(result.current.costs!.canSplitTonight).toBe(false);
    checkEveryoneIn(result);
    play(result, 21, 12);
    open(result);
    expect(sheet(result).details).toMatchObject({ court: 0, shuttle: 0, paymentNote: "Bank 123" }); // the note and price carry over, the costs don't
    expect(sheet(result).result.rows).toHaveLength(4);
    expect(sheet(result).result.rows.every((r) => r.paid === null)).toBe(true);
  });

  it("an old phone coming back later can't put the erased costs into the new night", () => {
    const { result } = renderHook(() => useSessionStore());
    playNight(result, 6);
    open(result);
    enterCosts(result);
    act(() => sheet(result).setPaid(sheet(result).result.rows[0].id, true));
    act(() => sheet(result).onClose());
    const whatAnotherPhoneStillHas = saved();
    expect(Object.keys(whatAnotherPhoneStillHas[NIGHT].people).length).toBeGreaterThan(0);

    act(() => result.current.manage.onResetSession());
    act(() => result.current.confirm.onConfirm());
    checkEveryoneIn(result);
    play(result, 21, 12);
    // it reconnects, and both copies are joined the way the account does it
    const joined = mergeCostBooks(saved(), whatAnotherPhoneStillHas);
    expect(joined[NIGHT].people).toEqual({});
    expect(joined[NIGHT].details).toMatchObject({ court: 0, shuttle: 0 });
  });

  it("erase with no finished match leaves no costs for the next night", () => {
    const book: CostBook = {
      [NIGHT]: {
        details: { nightId: NIGHT, mode: "split", court: 100000, shuttle: 0, other: 0, price: 0, paymentNote: "Old bank", clearedAt: 0, updatedAt: 10 },
        people: { p0: { id: "p0", name: "Player0", included: true, custom: null, paid: 25000, updatedAt: 10 } },
      },
    };
    localStorage.setItem(OWN_COSTS_KEY, JSON.stringify({ version: 1, nights: book }));
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.costs!.canSplitTonight).toBe(false);
    act(() => result.current.manage.onResetSession());
    act(() => result.current.confirm.onConfirm());
    expect(lib()!.sessions).toHaveLength(0); // nothing was finished, so no copy is kept
    checkEveryoneIn(result);
    play(result, 21, 12);
    open(result);
    expect(sheet(result).details).toMatchObject({ court: 0, paymentNote: "Old bank" });
    expect(sheet(result).result.rows.every((r) => r.paid === null)).toBe(true);
    expect(Object.keys(saved()).filter((id) => id !== NIGHT)).toEqual([]); // and nothing went anywhere else
  });

  it("reopening keeps the costs and adds someone who plays after", () => {
    const { result } = renderHook(() => useSessionStore());
    play(result, 21, 12);
    open(result);
    enterCosts(result, "100000", "0");
    const first = sheet(result).result.rows.map((r) => r.id);
    expect(first).toHaveLength(4);
    act(() => sheet(result).setPaid(first[0], true));
    act(() => sheet(result).onClose());
    act(() => result.current.manage.onEndSession());
    act(() => result.current.confirm.onConfirm());
    act(() => result.current.review.onReopen!());
    play(result, 15, 21);
    play(result, 21, 19);
    open(result);
    const rows = sheet(result).result.rows;
    expect(rows.length).toBeGreaterThan(4);
    expect(first.every((id) => rows.some((r) => r.id === id))).toBe(true);
    expect(rows.find((r) => r.id === first[0])?.paid).not.toBeNull();
    expect(sheet(result).details.court).toBe(100000);
  });

  it("deleting a night hides its costs, and restoring it brings them back", async () => {
    const { result } = renderHook(() => useSessionStore());
    playNight(result, 6);
    open(result);
    enterCosts(result);
    act(() => sheet(result).onClose());
    await startNewSession(result);
    const id = lib()!.sessions[0].id;

    act(() => result.current.library.past.onDelete(id));
    act(() => result.current.costs!.openNight(id));
    expect(result.current.costs!.sheet).toBeNull();

    act(() => {
      expect(result.current.library.deleted.onRestore("session", id)).toBe("ok");
    });
    act(() => result.current.costs!.openNight(id));
    expect(sheet(result).details.court).toBe(300000);
  });

  it("a night with only a summary has no costs sheet", () => {
    const { result } = renderHook(() => useSessionStore());
    act(() => result.current.costs!.openNight("legacy-1"));
    expect(result.current.costs!.sheet).toBeNull();
  });

  it("nobody is charged before a match is finished, and opening tonight then does nothing", () => {
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.costs!.canSplitTonight).toBe(false);
    act(() => result.current.costs!.openTonight());
    expect(result.current.costs!.sheet).toBeNull();
  });

  it("changes are saved on the phone as they are made, and only in the costs key", () => {
    const { result } = renderHook(() => useSessionStore());
    play(result, 21, 12);
    open(result);
    enterCosts(result, "80000", "0");
    expect(saved()[NIGHT].details).toMatchObject({ court: 80000, paymentNote: "Bank 123" });
    expect(localStorage.getItem(HOST_COSTS_KEY)).toBeNull();
    expect(localStorage.getItem(KEY)).not.toContain("Bank 123");
  });

  it("someone can be removed, put back, or added when they didn't play", () => {
    const { result } = renderHook(() => useSessionStore());
    play(result, 21, 12);
    open(result);
    enterCosts(result, "80000", "0");
    const [a, b] = sheet(result).result.rows;
    act(() => sheet(result).setIncluded(a.id, false));
    expect(sheet(result).result.rows.map((r) => r.id)).not.toContain(a.id);
    expect(sheet(result).canAdd.map((p) => p.id)).toContain(a.id);
    act(() => sheet(result).setIncluded(a.id, true));
    expect(sheet(result).result.rows.map((r) => r.id)).toContain(a.id);
    const idle = sheet(result).canAdd[0];
    expect(idle).toBeDefined();
    act(() => sheet(result).setIncluded(idle.id, true));
    expect(sheet(result).result.rows.map((r) => r.id)).toContain(idle.id);
    // someone who paid can't be removed
    act(() => sheet(result).setPaid(b.id, true));
    act(() => sheet(result).setIncluded(b.id, false));
    expect(sheet(result).result.rows.map((r) => r.id)).toContain(b.id);
  });

  it("an own amount, Free, and a tick that records what was owed", () => {
    const { result } = renderHook(() => useSessionStore());
    play(result, 21, 12);
    open(result);
    enterCosts(result, "100000", "0");
    const [a, b, c] = sheet(result).result.rows;
    act(() => sheet(result).setCustom(a.id, 0));
    act(() => sheet(result).setCustom(b.id, 20000));
    expect(sheet(result).result.rows.find((r) => r.id === a.id)?.owes).toBe(0);
    expect(sheet(result).result.rows.find((r) => r.id === b.id)?.owes).toBe(20000);
    expect(sheet(result).result.rows.find((r) => r.id === c.id)?.owes).toBe(40000);
    act(() => sheet(result).setPaid(c.id, true));
    act(() => sheet(result).setAmount("court", "200000")); // the amounts change later
    const row = sheet(result).result.rows.find((r) => r.id === c.id)!;
    expect([row.paid, row.owes, row.left]).toEqual([40000, 90000, 50000]);
    act(() => sheet(result).setCustom(b.id, null));
    expect(sheet(result).result.rows.find((r) => r.id === b.id)?.custom).toBeNull();
    act(() => sheet(result).setPaid(c.id, false));
    expect(sheet(result).result.rows.find((r) => r.id === c.id)?.paid).toBeNull();
  });

  it("Paid the rest: ticking again records everything they owe now, after the amounts changed", () => {
    const { result } = renderHook(() => useSessionStore());
    playNight(result, 6);
    open(result);
    act(() => sheet(result).setAmount("court", "330000"));
    const id = sheet(result).result.rows[0].id;
    const share = sheet(result).result.each;
    act(() => sheet(result).setPaid(id, true));
    expect(sheet(result).result.rows.find((r) => r.id === id)?.paid).toBe(share);
    act(() => sheet(result).setAmount("shuttle", "120000")); // costs went up: they owe more now
    const owesNow = sheet(result).result.rows.find((r) => r.id === id)!;
    expect(owesNow.owes).toBeGreaterThan(share);
    expect(owesNow.left).toBe(owesNow.owes - share);
    act(() => sheet(result).setPaid(id, true));
    const after = sheet(result).result.rows.find((r) => r.id === id)!;
    expect(after.paid).toBe(after.owes);
    expect(after.left).toBe(0);
  });

  it("the way of charging and the price", () => {
    const { result } = renderHook(() => useSessionStore());
    play(result, 21, 12);
    open(result);
    act(() => sheet(result).setMode("fixed"));
    act(() => sheet(result).setAmount("price", "Rp 35.000"));
    expect(sheet(result).result.rows.map((r) => r.owes)).toEqual([35000, 35000, 35000, 35000]);
    expect(sheet(result).result.total).toBe(140000);
  });
});

describe("who has costs", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
    localStorage.setItem(KEY, JSON.stringify(fresh()));
  });
  afterEach(() => {
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
  });

  it("someone scoring with tonight's PIN or watching a link has costs === null", () => {
    window.history.replaceState(null, "", "/?view=sLINK");
    localStorage.setItem(OWN_COSTS_KEY, JSON.stringify({ version: 1, nights: {} }));
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.remote.isRemoteMode).toBe(true);
    expect(result.current.costs).toBeNull();
  });

  it("the owner's phone has costs", () => {
    const { result } = renderHook(() => useSessionStore());
    expect(result.current.costs).not.toBeNull();
  });
});

describe("backup", () => {
  const NOW = 1_798_000_000_000;
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
    window.history.replaceState(null, "", "/");
    localStorage.setItem("smashmatch.identity.v1", JSON.stringify({ sessionId: LINK, sessionPin: "123456" }));
    localStorage.setItem(KEY, JSON.stringify(fresh()));
  });
  afterEach(() => vi.unstubAllGlobals());

  /** A saved night of another phone, whose people have the same names as this phone's regulars under other ids. */
  const otherPhone = (paid: number | null) => {
    const players = Array.from({ length: 4 }, (_, i) => makeBlankPlayer("x" + i, "Player" + i, "B", "ready"));
    const night = snapshotNight({
      state: { players, matches: [], courts: [], sessionName: "Other night", sessionSchedule: "", sessionResultMode: "score", pointsTo: 21 },
      sessionId: "sOther1",
      now: NOW,
      savedFrom: "new",
      id: "nsOther1",
    });
    let library = emptyLibrary();
    for (const p of players) library = addRegular(library, { id: p.id, name: p.name, tier: "B", tierConfirmed: true }, NOW);
    library = { ...library, sessions: [night] };
    const book: CostBook = {
      nsOther1: {
        details: { nightId: "nsOther1", mode: "fixed", court: 0, shuttle: 0, other: 0, price: 30000, paymentNote: "Bank 123", clearedAt: 0, updatedAt: NOW },
        people: Object.fromEntries(players.map((p, i) => [p.id, { id: p.id, name: p.name, included: true, custom: null, paid: i === 0 ? paid : null, updatedAt: NOW }])),
      },
    };
    return { library, book };
  };

  it("a backup carries costs, and restoring onto a phone with the same people under other ids keeps who paid", async () => {
    const { library, book } = otherPhone(30000);
    const { result } = renderHook(() => useSessionStore());
    await act(() => result.current.library.backup.chooseFile(new File([buildBackup(library, NOW, book)], "b.json")));
    expect(result.current.library.backup.pending).not.toBeNull();
    act(() => result.current.library.backup.confirm());
    const night = lib()!.sessions.find((n) => n.id === "nsOther1")!;
    expect(night.players.map((p) => p.id).sort()).toEqual(["p0", "p1", "p2", "p3"]); // the same people as here
    act(() => result.current.costs!.openNight("nsOther1"));
    const rows = sheet(result).result.rows;
    expect(rows.map((r) => r.id).sort()).toEqual(["p0", "p1", "p2", "p3"]);
    expect(rows.find((r) => r.id === "p0")).toMatchObject({ name: "Player0", paid: 30000 });
    expect(sheet(result).details.paymentNote).toBe("Bank 123");
    expect(saved().nsOther1.people.p0.paid).toBe(30000);
  });

  it("a file with only new costs is not 'nothing to restore'", async () => {
    const { result } = renderHook(() => useSessionStore());
    await act(() => result.current.library.backup.chooseFile(new File([buildBackup(lib()!, NOW, otherPhone(30000).book)], "b.json")));
    expect(result.current.library.backup.pending).toMatchObject({ nothing: false });
  });

  it("a backup with no costs and nothing new says nothing to restore", async () => {
    const { result } = renderHook(() => useSessionStore());
    await act(() => result.current.library.backup.chooseFile(new File([buildBackup(lib()!, NOW)], "b.json")));
    expect(result.current.library.backup.pending).toMatchObject({ nothing: true });
  });

  it("a backup from before costs still restores", async () => {
    const { library } = otherPhone(null);
    const old = JSON.parse(buildBackup(library, NOW)) as Record<string, unknown>;
    expect("costs" in old).toBe(false);
    const { result } = renderHook(() => useSessionStore());
    await act(() => result.current.library.backup.chooseFile(new File([JSON.stringify(old)], "old.json")));
    act(() => result.current.library.backup.confirm());
    expect(lib()!.sessions.some((n) => n.id === "nsOther1")).toBe(true);
    expect(saved()).toEqual({});
  });

  it("a backup made here has the costs", async () => {
    const { result } = renderHook(() => useSessionStore());
    play(result, 21, 12);
    open(result);
    enterCosts(result, "80000", "0", "SECRET-NOTE-123");
    act(() => sheet(result).onClose());
    const made: string[] = [];
    const share = vi.fn(async (data: { files: File[] }) => void made.push(await data.files[0].text()));
    vi.stubGlobal("navigator", { ...navigator, share, canShare: () => true });
    await act(() => result.current.library.backup.save());
    expect(made).toHaveLength(1);
    expect(JSON.parse(made[0]).costs[NIGHT].details).toMatchObject({ court: 80000, paymentNote: "SECRET-NOTE-123" });
  });
});
