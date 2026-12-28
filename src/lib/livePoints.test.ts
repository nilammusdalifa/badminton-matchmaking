import { describe, expect, it } from "vitest";
import type { Match } from "../types";
import { LIVE_SEND_EVERY_MS, parseLivePoints, pointsChanges, withHeldPoints } from "./livePoints";

const match = (id: string, over: Partial<Match> = {}): Match => ({
  id,
  round: 0,
  num: 1,
  courtId: "1",
  status: "in_progress",
  t1: ["a", "b"],
  t2: ["c", "d"],
  s1: 0,
  s2: 0,
  elapsedAtTick0: 0,
  ...over,
});

describe("what the scorer's phone has to send", () => {
  it("nothing for a match nobody has scored yet", () => {
    const r = pointsChanges([match("m1")], {});
    expect(r.send).toEqual([]);
    expect(r.seen).toEqual({ m1: { s1: 0, s2: 0 } });
  });

  it("the new points, once they differ from what was last seen", () => {
    const first = pointsChanges([match("m1")], {});
    const r = pointsChanges([match("m1", { s1: 1, s2: 0 })], first.seen);
    expect(r.send).toEqual([{ id: "m1", s1: 1, s2: 0 }]);
    expect(r.seen.m1).toEqual({ s1: 1, s2: 0 });
  });

  it("nothing when the points have not moved", () => {
    const r = pointsChanges([match("m1", { s1: 4, s2: 3 })], { m1: { s1: 4, s2: 3 } });
    expect(r.send).toEqual([]);
  });

  it("a match first seen already scored is not sent: this phone did not score it just now", () => {
    expect(pointsChanges([match("m1", { s1: 9, s2: 7 })], {}).send).toEqual([]);
  });

  it("points that a remote entry put there are not sent back", () => {
    const r = pointsChanges([match("m1", { s1: 5, s2: 3 })], { m1: { s1: 2, s2: 2 } }, { m1: { s1: 5, s2: 3 } });
    expect(r.send).toEqual([]);
    expect(r.seen.m1).toEqual({ s1: 5, s2: 3 });
  });

  it("drops the entry of a match that is no longer being played", () => {
    const r = pointsChanges([match("m1", { status: "completed", s1: 21, s2: 10 }), match("m2", { s1: 1, s2: 0 })], { m1: { s1: 20, s2: 10 }, m2: { s1: 0, s2: 0 } });
    expect(r.drop).toEqual(["m1"]);
    expect(r.seen).toEqual({ m2: { s1: 1, s2: 0 } });
    expect(r.send).toEqual([{ id: "m2", s1: 1, s2: 0 }]);
  });

  it("drops the entry of a match that was deleted", () => {
    expect(pointsChanges([], { m9: { s1: 3, s2: 3 } }).drop).toEqual(["m9"]);
  });

  it("sends at most every 2 seconds", () => {
    expect(LIVE_SEND_EVERY_MS).toBe(2000);
  });
});

describe("reading what the database holds", () => {
  it("keeps well-formed entries and ignores anything else", () => {
    const parsed = parseLivePoints({
      m1: { s1: 12, s2: 9, by: "abc", at: 1798000000000 },
      m2: { s1: "12", s2: 9, by: "abc", at: 1 },
      m3: { s1: -1, s2: 0, by: "abc", at: 1 },
      m4: { s1: 100, s2: 0, by: "abc", at: 1 },
      m5: { s1: 1.5, s2: 0, by: "abc", at: 1 },
      m6: null,
      m7: { s1: 3, s2: 4 },
    });
    expect(Object.keys(parsed)).toEqual(["m1"]);
    expect(parsed.m1).toEqual({ s1: 12, s2: 9, by: "abc", at: 1798000000000 });
  });

  it("is empty for nothing, or for something that is not a list of entries", () => {
    expect(parseLivePoints(null)).toEqual({});
    expect(parseLivePoints("x")).toEqual({});
    expect(parseLivePoints([1, 2])).toEqual({});
  });
});

describe("a copy of the night from the database never changes points already on this phone", () => {
  it("keeps the points of a match that is being played here, and takes everything else from the copy", () => {
    const mine = [match("m1", { s1: 7, s2: 5, serve: undefined })];
    const theirs = [match("m1", { s1: 2, s2: 1, num: 1 }), match("m2", { s1: 0, s2: 0, num: 2 })];
    const out = withHeldPoints(theirs, mine);
    expect(out.map((m) => [m.id, m.s1, m.s2])).toEqual([["m1", 7, 5], ["m2", 0, 0]]);
  });

  it("takes the copy's result when the match has finished there", () => {
    const mine = [match("m1", { s1: 7, s2: 5 })];
    const theirs = [match("m1", { status: "completed", s1: 21, s2: 15 })];
    expect(withHeldPoints(theirs, mine)[0]).toMatchObject({ status: "completed", s1: 21, s2: 15 });
  });

  it("takes the copy's points when the match here is not being played", () => {
    const mine = [match("m1", { status: "completed", s1: 21, s2: 15 })];
    const theirs = [match("m1", { status: "completed", s1: 21, s2: 18 })];
    expect(withHeldPoints(theirs, mine)[0]).toMatchObject({ s1: 21, s2: 18 });
  });

  it("keeps who serves with the held points", () => {
    const serve: Match["serve"] = { serving: "t1", right: { t1: 0, t2: 0 } };
    const mine = [match("m1", { s1: 7, s2: 5, serve })];
    const theirs = [match("m1", { s1: 2, s2: 1 })];
    expect(withHeldPoints(theirs, mine)[0].serve).toBe(serve);
  });
});
