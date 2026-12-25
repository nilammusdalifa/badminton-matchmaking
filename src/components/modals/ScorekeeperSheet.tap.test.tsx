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
});
