// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SessionStore } from "../../hooks/useSessionStore";
import { ScorekeeperSheet } from "./ScorekeeperSheet";

const props = (overrides: Partial<SessionStore["scorekeeper"]> = {}): SessionStore["scorekeeper"] => ({
  open: true,
  courtLabel: "Court 1",
  t1p1: "Ana",
  t1p2: "Budi",
  t2p1: "Citra",
  t2p2: "Dewi",
  t1: 3,
  t2: 2,
  isGameOver: false,
  isLikelyIncomplete: false,
  isImpossible: false,
  pointsTo: 21,
  isTie: false,
  isEditingCompleted: false,
  resultMode: "score",
  serve: null,
  serverChoices: [],
  onSwapReceivers() {},
  addT1() {},
  addT2() {},
  setT1() {},
  setT2() {},
  focusSelect() {},
  undo() {},
  saveFinal() {},
  close() {},
  onCancelMatch() {},
  ...overrides,
});

afterEach(cleanup);

describe("ScorekeeperSheet team buttons", () => {
  it("the whole team card under the score adds a point for that team", () => {
    const addT1 = vi.fn();
    const addT2 = vi.fn();
    render(<ScorekeeperSheet {...props({ addT1, addT2 })} />);
    fireEvent.click(screen.getByRole("button", { name: "+1 for Team A, Ana and Budi" }));
    fireEvent.click(screen.getByRole("button", { name: "+1 for Team B, Citra and Dewi" }));
    expect(addT1).toHaveBeenCalledTimes(1);
    expect(addT2).toHaveBeenCalledTimes(1);
  });

  it("no point can be added once the match is over", () => {
    render(<ScorekeeperSheet {...props({ isGameOver: true })} />);
    expect((screen.getByRole("button", { name: /\+1 for Team A/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("Save on an unfinished score asks 'Match ended early?' with both ways out (TC-66)", () => {
    const saveFinal = vi.fn();
    render(<ScorekeeperSheet {...props({ t1: 21, t2: 20, isLikelyIncomplete: true, saveFinal })} />);
    fireEvent.click(screen.getByRole("button", { name: "Save final result" }));
    expect(saveFinal).not.toHaveBeenCalled();
    expect(screen.getByText("Match ended early?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Count as final" }));
    expect(saveFinal).toHaveBeenCalledWith("final");
  });

  it("Save on a score that can't happen says 'Check the score', keeping both ways out (TC-66)", () => {
    const saveFinal = vi.fn();
    render(<ScorekeeperSheet {...props({ t1: 25, t2: 10, isLikelyIncomplete: true, isImpossible: true, saveFinal })} />);
    fireEvent.click(screen.getByRole("button", { name: "Save final result" }));
    expect(saveFinal).not.toHaveBeenCalled();
    expect(screen.getByText("Check the score")).toBeTruthy();
    expect(screen.getByText(/can't happen in a game to 21/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Count as final" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Don't count result" }));
    expect(saveFinal).toHaveBeenCalledWith("early");
  });

  it("a tie only offers not counting it", () => {
    render(<ScorekeeperSheet {...props({ t1: 20, t2: 20, isTie: true, isLikelyIncomplete: true })} />);
    fireEvent.click(screen.getByRole("button", { name: "Save final result" }));
    expect(screen.queryByRole("button", { name: "Count as final" })).toBeNull();
  });

  it("keeps the screen on while open and lets go on close (TC-67)", async () => {
    const release = vi.fn(async () => {});
    const request = vi.fn(async () => ({ released: false, release }));
    vi.stubGlobal("navigator", { ...navigator, wakeLock: { request } });
    const { rerender } = render(<ScorekeeperSheet {...props()} />);
    await Promise.resolve();
    expect(request).toHaveBeenCalledWith("screen");
    rerender(<ScorekeeperSheet {...props({ open: false })} />);
    expect(release).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
