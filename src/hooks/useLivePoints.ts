// Live points between phones (see lib/livePoints.ts for the data and why it is apart from the session copy).
//
// The phone that is scoring sends its points as they change, at most every LIVE_SEND_EVERY_MS and always the last
// change; every phone reads them and puts another phone's points on its own match. Two rules keep points from being
// lost: a phone never takes points from the database while it has points of its own waiting to be sent (its own
// come last, so the latest change wins everywhere), and it never takes back its own entry or one it took from another phone.
import { useEffect, useRef, useState } from "react";
import { LIVE_SEND_EVERY_MS, pointsChanges, pushLivePoints, removeLivePoints, subscribeToLivePoints, type LiveEntry, type Points } from "../lib/livePoints";
import type { Match } from "../types";

/** Where the points go and come from: the database in the app, a stand-in in tests. */
export interface LiveTransport {
  subscribe: (sessionId: string, onEntries: (entries: Record<string, LiveEntry>) => void) => () => void;
  push: (sessionId: string, matchId: string, points: Points, by: string) => Promise<boolean>;
  remove: (sessionId: string, matchId: string) => Promise<void>;
}

const firebaseTransport: LiveTransport = { subscribe: subscribeToLivePoints, push: pushLivePoints, remove: removeLivePoints };

export interface LivePointsOptions {
  /** The session whose points these are; null while there is none (a joining phone that has not picked a role yet). */
  sessionId: string | null;
  /** Live sharing works at all and this phone may use it (signed in, a role chosen). */
  enabled: boolean;
  /** This phone may score: the owner, a host. A phone that only watches reads and never sends. */
  canWrite: boolean;
  /** This phone's matches. */
  matches: Match[];
  /** Another phone's points for a match being played here: put them on the match. */
  onRemotePoints: (matchId: string, points: Points) => void;
  transport?: LiveTransport;
}

const newPhoneId = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4);

/** Returns the ids of the matches that have live points in the database, so a viewer can tell "no points yet" from a
 * score of 0–0 and show "In play" until they are there. */
export function useLivePoints(opts: LivePointsOptions): { liveIds: ReadonlySet<string> } {
  const { sessionId, enabled, canWrite, matches } = opts;
  const active = enabled && sessionId !== null;
  const transportRef = useRef(opts.transport ?? firebaseTransport);
  transportRef.current = opts.transport ?? firebaseTransport;
  const onRemoteRef = useRef(opts.onRemotePoints);
  onRemoteRef.current = opts.onRemotePoints;
  const matchesRef = useRef(matches);
  matchesRef.current = matches;
  const sessionRef = useRef(sessionId);
  sessionRef.current = sessionId;
  const canWriteRef = useRef(canWrite);
  canWriteRef.current = canWrite;

  const me = useRef(newPhoneId());
  /** The points as of the last look at the matches. */
  const seen = useRef<Record<string, Points>>({});
  /** Points another phone's entry put on a match here, until the match shows them. */
  const fromOthers = useRef<Record<string, Points>>({});
  /** Points scored here that are not sent yet. */
  const pending = useRef<Record<string, Points>>({});
  const lastSent = useRef<Record<string, number>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  /** What the database holds, as far as this phone knows (its own sends included, the moment they go out). */
  const entries = useRef<Record<string, LiveEntry>>({});
  const [liveIds, setLiveIds] = useState<ReadonlySet<string>>(() => new Set());

  const clearTimers = () => {
    Object.values(timers.current).forEach(clearTimeout);
    timers.current = {};
  };

  /** Puts another phone's points on the matches here that differ from them, unless this phone has points of its own to send. */
  const takeOthersPoints = () => {
    for (const [id, e] of Object.entries(entries.current)) {
      if (e.by === me.current) continue;
      const local = matchesRef.current.find((m) => m.id === id && m.status === "in_progress");
      if (!local || (local.s1 === e.s1 && local.s2 === e.s2)) continue;
      if (pending.current[id]) continue;
      fromOthers.current[id] = { s1: e.s1, s2: e.s2 };
      onRemoteRef.current(id, { s1: e.s1, s2: e.s2 });
    }
  };

  const send = (id: string) => {
    const points = pending.current[id];
    const session = sessionRef.current;
    delete pending.current[id];
    delete timers.current[id];
    if (!points || session === null) return;
    lastSent.current[id] = Date.now();
    entries.current = { ...entries.current, [id]: { ...points, by: me.current, at: Date.now() } };
    void transportRef.current.push(session, id, points, me.current);
  };

  const schedule = (id: string) => {
    const wait = LIVE_SEND_EVERY_MS - (Date.now() - (lastSent.current[id] ?? -Infinity));
    if (wait <= 0) {
      clearTimeout(timers.current[id]);
      send(id);
    } else if (timers.current[id] === undefined) {
      timers.current[id] = setTimeout(() => send(id), wait);
    }
  };

  // A new link starts from nothing.
  useEffect(() => {
    seen.current = {};
    fromOthers.current = {};
    pending.current = {};
    lastSent.current = {};
    entries.current = {};
    setLiveIds((prev) => (prev.size === 0 ? prev : new Set()));
    return clearTimers;
  }, [sessionId]);

  // Everyone reads.
  useEffect(() => {
    if (!active || sessionId === null) return;
    return transportRef.current.subscribe(sessionId, (next) => {
      entries.current = next;
      setLiveIds((prev) => {
        const ids = Object.keys(next);
        return prev.size === ids.length && ids.every((id) => prev.has(id)) ? prev : new Set(ids);
      });
      takeOthersPoints();
    });
    // takeOthersPoints reads only refs
  }, [active, sessionId]);

  // Whenever the matches change: send what was scored here, remove what is no longer being played, and take another
  // phone's points for a match that only now exists here (a viewer's copy of the night can arrive after its first entry).
  useEffect(() => {
    const result = pointsChanges(matches, seen.current, fromOthers.current);
    seen.current = result.seen;
    for (const [id, p] of Object.entries(fromOthers.current)) {
      const now = result.seen[id];
      if (!now || (now.s1 === p.s1 && now.s2 === p.s2)) delete fromOthers.current[id];
    }
    if (active && canWrite && sessionId !== null) {
      for (const s of result.send) {
        pending.current[s.id] = { s1: s.s1, s2: s.s2 };
        schedule(s.id);
      }
      for (const id of result.drop) {
        clearTimeout(timers.current[id]);
        delete timers.current[id];
        delete pending.current[id];
        delete lastSent.current[id];
        void transportRef.current.remove(sessionId, id);
      }
    }
    if (active) takeOthersPoints();
    // schedule and takeOthersPoints read only refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matches, active, canWrite, sessionId]);

  return { liveIds };
}
