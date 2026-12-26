// Starting a new session moves to a new live link. The old night keeps its link and shows its final result there;
// this file holds the pieces for that: the last copy of a night, and the outbox that keeps it until Firebase has it.
import type { Match, Player } from "../types";
import type { PersistedState } from "./persistence";
import { reverseCounterSnapshot } from "./session";

/** A night ended, as "End & see results" ends it: a match still on court is dropped and its players are put back as
 * they were before it started (it never counted), the rest is kept. */
export function endNightState(players: Player[], matches: Match[]): { players: Player[]; matches: Match[] } {
  // newest first, so a nested unwind (two courts started close together) restores correctly
  const stillActive = [...matches].reverse().filter((m) => m.status === "in_progress");
  return {
    players: stillActive.reduce((acc, m) => reverseCounterSnapshot(acc, m.counterSnapshot), players),
    matches: matches.filter((m) => m.status !== "in_progress"),
  };
}

/** The version of a night that stays at its old link: ended, so people watching see the result and not a night
 * still going. */
export function finalCopy(night: PersistedState): PersistedState {
  const { players, matches } = endNightState(night.players, night.matches);
  return { ...night, players, matches, sessionEnded: true };
}

// ---- the outbox ----------------------------------------------------------------

/** A final copy waiting to reach its link. `base` and `baseRev` are what the phone last knew the server held, so
 * the send is a merge on top of whatever another phone did meanwhile, not an overwrite. */
export interface OutboxItem {
  sessionId: string;
  base: PersistedState | null;
  baseRev: number;
  final: PersistedState;
  queuedAt: number;
  /** How many times a send has failed. */
  attempts: number;
}

export const OUTBOX_KEY = "smashmatch.outbox.v1";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Copies the phone couldn't save (storage full): held here until sent, so they are still sent while the app stays open. */
let memory: OutboxItem[] = [];
export function resetMemoryOutbox() {
  memory = [];
}

type Disk = { status: "ok"; items: OutboxItem[] } | { status: "empty" } | { status: "damaged" } | { status: "unavailable" };

function readDisk(storage: StorageLike): Disk {
  let raw: string | null;
  try {
    raw = storage.getItem(OUTBOX_KEY);
  } catch {
    return { status: "unavailable" };
  }
  if (raw === null) return { status: "empty" };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.items)) return { status: "damaged" };
    const items = parsed.items.filter(
      (i: unknown): i is OutboxItem => !!i && typeof i === "object" && typeof (i as OutboxItem).sessionId === "string" && !!(i as OutboxItem).final && typeof (i as OutboxItem).baseRev === "number",
    );
    return { status: "ok", items: items.map((i: OutboxItem) => ({ ...i, attempts: typeof i.attempts === "number" ? i.attempts : 0 })) };
  } catch {
    return { status: "damaged" };
  }
}

function writeDisk(items: OutboxItem[], storage: StorageLike): boolean {
  try {
    storage.setItem(OUTBOX_KEY, JSON.stringify({ version: 1, items }));
    return true;
  } catch {
    return false;
  }
}

/** Everything waiting: what is on the phone, and what is only held in memory. */
export function readOutbox(storage: StorageLike = localStorage): OutboxItem[] {
  const disk = readDisk(storage);
  const onDisk = disk.status === "ok" ? disk.items : [];
  return [...onDisk, ...memory.filter((m) => !onDisk.some((d) => d.sessionId === m.sessionId))];
}

/** Keeps a final copy until it has been sent. A newer copy for the same night replaces the older one. False when the
 * phone couldn't save it (it is then held in memory, and a damaged outbox is never overwritten). */
export function enqueueOutbox(item: Omit<OutboxItem, "attempts">, storage: StorageLike = localStorage): boolean {
  const full: OutboxItem = { ...item, attempts: 0 };
  memory = memory.filter((m) => m.sessionId !== item.sessionId);
  const disk = readDisk(storage);
  if (disk.status === "damaged" || disk.status === "unavailable") {
    memory.push(full);
    return false;
  }
  const items = [...(disk.status === "ok" ? disk.items : []).filter((i) => i.sessionId !== item.sessionId), full];
  if (writeDisk(items, storage)) return true;
  memory.push(full);
  return false;
}

function dropFromOutbox(sessionId: string, storage: StorageLike) {
  memory = memory.filter((m) => m.sessionId !== sessionId);
  const disk = readDisk(storage);
  if (disk.status === "ok") writeDisk(disk.items.filter((i) => i.sessionId !== sessionId), storage);
}

function countFailure(sessionId: string, storage: StorageLike) {
  memory = memory.map((m) => (m.sessionId === sessionId ? { ...m, attempts: m.attempts + 1 } : m));
  const disk = readDisk(storage);
  if (disk.status === "ok") writeDisk(disk.items.map((i) => (i.sessionId === sessionId ? { ...i, attempts: i.attempts + 1 } : i)), storage);
}

let flushing: Promise<{ sent: number; kept: number }> | null = null;

/** Sends what is waiting, one at a time, and takes each off the list only once it was accepted. A second call while
 * one is running joins it. Never throws. */
export function flushOutbox(push: (item: OutboxItem) => Promise<{ ok: boolean }>, storage: StorageLike = localStorage): Promise<{ sent: number; kept: number }> {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    let kept = 0;
    for (const item of readOutbox(storage)) {
      let ok = false;
      try {
        ok = (await push(item)).ok;
      } catch {
        ok = false;
      }
      if (ok) {
        dropFromOutbox(item.sessionId, storage);
        sent += 1;
      } else {
        countFailure(item.sessionId, storage);
        kept += 1;
      }
    }
    return { sent, kept };
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

/** A save to Firebase that gives up waiting after `ms`. Offline, Firebase leaves a save waiting instead of failing;
 * the save may still land later, which is harmless: sending the same copy again changes nothing. */
export function withPushTimeout<R extends { ok: boolean }>(push: Promise<R>, ms: number): Promise<R | { ok: false; code: "TIMEOUT" }> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: false, code: "TIMEOUT" }), ms);
    push.then(
      (r) => {
        clearTimeout(timer);
        resolve(r);
      },
      () => {
        clearTimeout(timer);
        resolve({ ok: false, code: "TIMEOUT" });
      },
    );
  });
}
