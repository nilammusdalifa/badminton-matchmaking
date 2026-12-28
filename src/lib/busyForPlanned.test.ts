import { describe, expect, it } from "vitest";
import { busyForPlanned } from "./session";
import type { Court, Match, QueueItem } from "../types";

const court = (id: string): Court => ({ id, name: "Court " + id });
const running = (id: string, courtId: string, ids: [string, string, string, string]): Match => ({
  id, round: 0, num: Number(id.slice(1)), courtId, status: "in_progress", t1: [ids[0], ids[1]], t2: [ids[2], ids[3]], s1: 0, s2: 0, elapsedAtTick0: 0,
});
const item = (ids: [string, string, string, string]): QueueItem => ({ team1: [ids[0], ids[1]], team2: [ids[2], ids[3]], seed: 0, reasons: [], balanceNote: null });
const now = new Date(2026, 11, 29, 20, 0);

describe("who a planned match can't use yet", () => {
  const twoBusy = [running("m1", "1", ["a", "b", "c", "d"]), running("m2", "2", ["e", "f", "g", "h"])];
  const courts = [court("1"), court("2")];

  it("the next match, with every court busy: all eight on court are still playing, each on its own court", () => {
    const busy = busyForPlanned({ index: 0, plan: [], matches: twoBusy, courts, now });
    expect([...busy.keys()].sort()).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
    expect(busy.get("a")).toEqual({ kind: "court", courtId: "1" });
    expect(busy.get("g")).toEqual({ kind: "court", courtId: "2" });
  });

  it("the match after: the court that finishes first is free by then, so its four can be picked", () => {
    const busy = busyForPlanned({ index: 1, plan: [item(["i", "j", "k", "l"])], matches: twoBusy, courts, now });
    expect(busy.has("a")).toBe(false);
    expect(busy.has("d")).toBe(false);
    expect(busy.get("e")).toEqual({ kind: "court", courtId: "2" });
    expect(busy.get("i")).toEqual({ kind: "planned" }); // already in the match before it
  });

  it("three matches on, with a court free at the start: the first finished matches are free again, the latest planned one is busy", () => {
    const one = [twoBusy[0]];
    const plan = [item(["i", "j", "k", "l"]), item(["m", "n", "o", "p"])];
    const busy = busyForPlanned({ index: 2, plan, matches: one, courts, now });
    expect(busy.has("a")).toBe(false); // the court playing now has finished by then
    expect(busy.has("i")).toBe(false); // so has the first planned match
    expect(busy.get("m")).toEqual({ kind: "planned" });
  });

  it("with a court free right now, the next match starts there at once: only the court that is playing is busy", () => {
    const busy = busyForPlanned({ index: 0, plan: [], matches: [twoBusy[0]], courts, now });
    expect([...busy.keys()].sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("nobody is busy when nothing is playing", () => {
    expect(busyForPlanned({ index: 0, plan: [], matches: [], courts, now }).size).toBe(0);
  });
});
