import { act } from "@testing-library/react";
import { readLibrary } from "../lib/library";
import { makeBlankPlayer } from "../lib/session";
import type { useSessionStore } from "./useSessionStore";

// Shared by the tests that play a whole night through the store (past scores, uncounted matches).
export const KEY = "smashmatch.v1";
export const fresh = () => ({
  players: Array.from({ length: 8 }, (_, i) => makeBlankPlayer("p" + i, "Player" + i, (["A", "B", "C", "D"] as const)[i % 4], "ready")),
  matches: [],
  courts: [{ id: "1", name: "Court 1" }],
  completedCount: 0,
  totalEstimate: 0,
  sessionName: "Wednesday",
  sessionSchedule: "",
  sessionEnded: false,
  sessionResultMode: "score",
  pointsTo: 21,
  requestedPairs: [],
  history: [],
  photoReminderShown: false,
  queue: [],
});
export function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k), clear: () => items.clear() };
}
export type R = { current: ReturnType<typeof useSessionStore> };
export const type = (n: number) => ({ target: { value: String(n) } }) as unknown as React.ChangeEvent<HTMLInputElement>;

/** Starts the suggested match on Court 1, types the score and saves it: what a host does on the night. */
export function play(r: R, a: number, b: number, mode: "final" | "early" = "final") {
  act(() => r.current.session.courtsVM[0].suggestion!.onStart());
  act(() => r.current.session.courtsVM[0].match!.onEnterScore());
  act(() => r.current.scorekeeper.setT1(type(a)));
  act(() => r.current.scorekeeper.setT2(type(b)));
  act(() => r.current.scorekeeper.saveFinal(mode));
}
export const SCORES: [number, number][] = [[21, 12], [15, 21], [21, 19], [21, 8], [18, 21], [21, 16], [21, 14], [12, 21]];
export const playNight = (r: R, n = 6) => SCORES.slice(0, n).forEach(([a, b]) => play(r, a, b));

/** What the Rankings tab shows tonight: name → score, for everyone with a counted match. */
export const rankingsNow = (r: R) => Object.fromEntries(r.current.rankings.rankingsVM.filter((x) => x.played > 0 && x.inRankings).map((x) => [x.name, x.score]));
export const lib = () => {
  const l = readLibrary(localStorage);
  return l.status === "ok" ? l.library : null;
};
export const typed = (r: R, name: string) => {
  act(() => r.current.setup.onNewPlayerNameChange({ target: { value: name } } as React.ChangeEvent<HTMLInputElement>));
  act(() => r.current.setup.onAddPlayer());
};
export const startNewSession = async (r: R) => {
  act(() => r.current.header.onOpenSetup());
  for (const n of ["Pia", "Qori", "Rina", "Sari"]) typed(r, n);
  await act(async () => r.current.setup.finish());
};
export const scoresOnPast = (r: R, id: string) => Object.fromEntries(r.current.library.past.detail(id)!.rankings.filter((x) => x.score !== null).map((x) => [x.name, x.score]));

