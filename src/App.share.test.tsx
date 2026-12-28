// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { makeBlankPlayer } from "./lib/session";

// html2canvas can't draw in jsdom: a stand-in that counts how often the card is photographed.
const html2canvas = vi.fn(async () => ({ toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(["png"], { type: "image/png" })) }));
vi.mock("html2canvas", () => ({ default: html2canvas }));

import App from "./App";

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}

const T = Date.UTC(2026, 11, 25, 19, 0, 0);
const night = () => {
  const players = ["Ana", "Budi", "Citra", "Dewi"].map((n, i) => makeBlankPlayer("p" + i, n, "B", "ready"));
  const done = (n: number) => ({ id: "m" + (T + n * 60000), round: 0, num: n, courtId: "1", status: "completed", t1: ["p0", "p1"], t2: ["p2", "p3"], s1: 21, s2: 10, elapsedAtTick0: 0 });
  return {
    players,
    matches: [done(1), done(2), done(3), done(4)],
    courts: [{ id: "1", name: "Court 1" }],
    completedCount: 4,
    totalEstimate: 0,
    sessionName: "Share night",
    sessionSchedule: "",
    sessionEnded: false,
    sessionResultMode: "winner",
    requestedPairs: [],
    history: [],
    photoReminderShown: false,
    queue: [],
    planAhead: true,
    hardGames: true,
    hardEvery: 2,
  };
};

describe("Share rankings: the picture is ready before the host taps Save image", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
    Object.defineProperty(document, "fonts", { value: { ready: Promise.resolve() }, configurable: true });
    localStorage.setItem("smashmatch.v1", JSON.stringify(night()));
    html2canvas.mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("is made as soon as the share window has loaded, with no tap needed (a phone's share sheet only opens right at the tap)", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /^Rankings/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Share rankings/ }));
    // the window is fetched on demand, so it arrives a moment after the tap
    await screen.findByRole("button", { name: /Save image/ }, { timeout: 4000 });
    await waitFor(() => expect(html2canvas).toHaveBeenCalledTimes(1), { timeout: 4000 });
  });
});
