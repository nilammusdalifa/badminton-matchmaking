// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LiveEntry, Points } from "../lib/livePoints";
import type { Match } from "../types";
import { useLivePoints, type LiveTransport } from "./useLivePoints";

const match = (id: string, s1 = 0, s2 = 0, over: Partial<Match> = {}): Match => ({
  id,
  round: 0,
  num: 1,
  courtId: "1",
  status: "in_progress",
  t1: ["a", "b"],
  t2: ["c", "d"],
  s1,
  s2,
  elapsedAtTick0: 0,
  ...over,
});

/** The database's `live` path, shared by every phone in a test: whoever writes, everyone subscribed hears. */
function fakeServer() {
  let entries: Record<string, LiveEntry> = {};
  const listeners = new Set<(e: Record<string, LiveEntry>) => void>();
  const log: { op: "push" | "remove"; id: string; s1?: number; s2?: number; by?: string }[] = [];
  let refuse = false;
  const emit = () => listeners.forEach((l) => l({ ...entries }));
  const transport = (): LiveTransport => ({
    subscribe: (_session, cb) => {
      listeners.add(cb);
      cb({ ...entries });
      return () => void listeners.delete(cb);
    },
    push: async (_session, id, p: Points, by) => {
      if (refuse) return false;
      log.push({ op: "push", id, s1: p.s1, s2: p.s2, by });
      entries = { ...entries, [id]: { s1: p.s1, s2: p.s2, by, at: Date.now() } };
      emit();
      return true;
    },
    remove: async (_session, id) => {
      log.push({ op: "remove", id });
      const { [id]: _gone, ...rest } = entries;
      void _gone;
      entries = rest;
      emit();
    },
  });
  return { transport, log, entries: () => entries, refuse: (v: boolean) => void (refuse = v) };
}

const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe("useLivePoints", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const scorer = (server: ReturnType<typeof fakeServer>, onRemotePoints = vi.fn()) => {
    const hook = renderHook((p: { matches: Match[] }) => useLivePoints({ sessionId: "s1", enabled: true, canWrite: true, matches: p.matches, onRemotePoints, transport: server.transport() }), {
      initialProps: { matches: [match("m1")] },
    });
    return { ...hook, onRemotePoints };
  };

  it("sends the first point at once", async () => {
    const server = fakeServer();
    const { rerender } = scorer(server);
    rerender({ matches: [match("m1", 1, 0)] });
    await tick(0);
    expect(server.log).toMatchObject([{ op: "push", id: "m1", s1: 1, s2: 0 }]);
  });

  it("sends a burst of taps as one write every 2 seconds, and the last tap always goes out", async () => {
    const server = fakeServer();
    const { rerender } = scorer(server);
    rerender({ matches: [match("m1", 1, 0)] });
    await tick(0);
    rerender({ matches: [match("m1", 2, 0)] });
    await tick(300);
    rerender({ matches: [match("m1", 3, 0)] });
    await tick(300);
    rerender({ matches: [match("m1", 4, 0)] });
    await tick(300);
    expect(server.log.filter((l) => l.op === "push")).toHaveLength(1);
    await tick(1200);
    const pushes = server.log.filter((l) => l.op === "push");
    expect(pushes).toHaveLength(2);
    expect(pushes[1]).toMatchObject({ s1: 4, s2: 0 });
  });

  it("sends nothing for a match nobody has scored", async () => {
    const server = fakeServer();
    scorer(server);
    await tick(5000);
    expect(server.log).toEqual([]);
  });

  it("removes the entry when the match is saved, cancelled or deleted", async () => {
    const server = fakeServer();
    const { rerender } = scorer(server);
    rerender({ matches: [match("m1", 5, 2)] });
    await tick(0);
    expect(Object.keys(server.entries())).toEqual(["m1"]);
    rerender({ matches: [match("m1", 21, 15, { status: "completed" })] });
    await tick(0);
    expect(server.entries()).toEqual({});
  });

  it("does not send points of a match that finished before they were due", async () => {
    const server = fakeServer();
    const { rerender } = scorer(server);
    rerender({ matches: [match("m1", 1, 0)] });
    await tick(0);
    rerender({ matches: [match("m1", 2, 0)] });
    rerender({ matches: [match("m1", 21, 9, { status: "completed" })] });
    await tick(3000);
    expect(server.log.filter((l) => l.op === "push")).toHaveLength(1);
    expect(server.entries()).toEqual({});
  });

  it("a phone that only watches never sends, and learns which matches have live points", async () => {
    const server = fakeServer();
    const onRemotePoints = vi.fn();
    const watcher = renderHook(() => useLivePoints({ sessionId: "s1", enabled: true, canWrite: false, matches: [match("m1")], onRemotePoints, transport: server.transport() }));
    expect(watcher.result.current.liveIds.size).toBe(0);
    const { rerender } = scorer(server);
    rerender({ matches: [match("m1", 3, 1)] });
    await tick(0);
    expect(onRemotePoints).toHaveBeenCalledWith("m1", { s1: 3, s2: 1 });
    expect(watcher.result.current.liveIds.has("m1")).toBe(true);
    expect(server.log.every((l) => l.by !== undefined || l.op === "remove")).toBe(true);
  });

  it("never hands a phone its own points back", async () => {
    const server = fakeServer();
    const { rerender, onRemotePoints } = scorer(server);
    rerender({ matches: [match("m1", 6, 2)] });
    await tick(0);
    expect(onRemotePoints).not.toHaveBeenCalled();
  });

  it("two phones: the one that did not score shows the scorer's points", async () => {
    const server = fakeServer();
    const a = scorer(server);
    const shownOnB = vi.fn();
    renderHook(() => useLivePoints({ sessionId: "s1", enabled: true, canWrite: true, matches: [match("m1")], onRemotePoints: shownOnB, transport: server.transport() }));
    a.rerender({ matches: [match("m1", 8, 4)] });
    await tick(0);
    expect(shownOnB).toHaveBeenCalledWith("m1", { s1: 8, s2: 4 });
  });

  it("keeps the points just entered here when another phone's older entry arrives, and then sends them", async () => {
    const server = fakeServer();
    const { rerender, onRemotePoints } = scorer(server);
    rerender({ matches: [match("m1", 1, 0)] });
    await tick(0);
    rerender({ matches: [match("m1", 2, 0)] }); // within 2 seconds: held back, not yet sent
    // another phone writes in the meantime
    const other = server.transport();
    await act(async () => void (await other.push("s1", "m1", { s1: 0, s2: 1 }, "other-phone")));
    expect(onRemotePoints).not.toHaveBeenCalled();
    await tick(2100);
    expect(server.entries().m1).toMatchObject({ s1: 2, s2: 0 });
  });

  it("takes another phone's points when nothing is waiting to be sent here", async () => {
    const server = fakeServer();
    const { rerender, onRemotePoints } = scorer(server);
    rerender({ matches: [match("m1", 1, 0)] });
    await tick(2500);
    const other = server.transport();
    await act(async () => void (await other.push("s1", "m1", { s1: 1, s2: 3 }, "other-phone")));
    expect(onRemotePoints).toHaveBeenCalledWith("m1", { s1: 1, s2: 3 });
  });

  it("does not send back points it took from another phone", async () => {
    const server = fakeServer();
    const onRemotePoints = vi.fn();
    const { rerender } = renderHook((p: { matches: Match[] }) => useLivePoints({ sessionId: "s1", enabled: true, canWrite: true, matches: p.matches, onRemotePoints, transport: server.transport() }), {
      initialProps: { matches: [match("m1")] },
    });
    const other = server.transport();
    await act(async () => void (await other.push("s1", "m1", { s1: 5, s2: 5 }, "other-phone")));
    expect(onRemotePoints).toHaveBeenCalledWith("m1", { s1: 5, s2: 5 });
    rerender({ matches: [match("m1", 5, 5)] }); // the store applied them
    await tick(3000);
    expect(server.log.filter((l) => l.op === "push" && l.by !== "other-phone")).toEqual([]);
  });

  it("keeps going when the database refuses the points", async () => {
    const server = fakeServer();
    server.refuse(true);
    const { rerender } = scorer(server);
    rerender({ matches: [match("m1", 1, 0)] });
    await tick(0);
    rerender({ matches: [match("m1", 2, 0)] });
    await tick(3000);
    server.refuse(false);
    rerender({ matches: [match("m1", 3, 0)] });
    await tick(2100);
    expect(server.entries().m1).toMatchObject({ s1: 3, s2: 0 });
  });

  it("does nothing while disabled", async () => {
    const server = fakeServer();
    const onRemotePoints = vi.fn();
    const { rerender } = renderHook((p: { matches: Match[] }) => useLivePoints({ sessionId: "s1", enabled: false, canWrite: true, matches: p.matches, onRemotePoints, transport: server.transport() }), {
      initialProps: { matches: [match("m1")] },
    });
    rerender({ matches: [match("m1", 3, 0)] });
    await tick(3000);
    expect(server.log).toEqual([]);
  });
});
