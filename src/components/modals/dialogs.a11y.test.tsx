// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionStore } from "../../hooks/useSessionStore";
import { ConfirmModal } from "./ConfirmModal";
import { ScorekeeperSheet } from "./ScorekeeperSheet";

const scorekeeper = (close: () => void): SessionStore["scorekeeper"] => ({
  open: true,
  courtLabel: "Court 1",
  t1p1: "Ana",
  t1p2: "Budi",
  t2p1: "Citra",
  t2p2: "Dewi",
  t1: 3,
  t2: 2,
  isGameOver: false,
  isLikelyIncomplete: true,
  isImpossible: false,
  pointsTo: 21,
  gamePoint: { a: false, b: false },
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
  close,
  onCancelMatch() {},
});

const confirm = (close: () => void): SessionStore["confirm"] => ({
  open: true,
  title: "Cancel this match?",
  body: "Court 1 goes back to free.",
  actionLabel: "Cancel match",
  cancelLabel: "Go back",
  onConfirm() {},
  close,
});

const escape = () => fireEvent.keyDown(document, { key: "Escape" });

describe("pop-ups for keyboards and screen readers", () => {
  afterEach(cleanup);

  it("the score sheet is announced as a dialog named after its court, and Escape closes it", () => {
    const close = vi.fn();
    render(<ScorekeeperSheet {...scorekeeper(close)} />);
    expect(screen.getByRole("dialog", { name: "Court 1" })).toBeTruthy();
    escape();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("a confirmation is an alert dialog with its question as the name, and Escape backs out", () => {
    const close = vi.fn();
    render(<ConfirmModal {...confirm(close)} />);
    const dialog = screen.getByRole("alertdialog", { name: "Cancel this match?" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    escape();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("with a confirmation over the score sheet, Escape closes only the confirmation", () => {
    const closeSheet = vi.fn();
    const closeConfirm = vi.fn();
    render(
      <>
        <ScorekeeperSheet {...scorekeeper(closeSheet)} />
        <ConfirmModal {...confirm(closeConfirm)} />
      </>,
    );
    escape();
    expect(closeConfirm).toHaveBeenCalledTimes(1);
    expect(closeSheet).not.toHaveBeenCalled();
  });

  it("moves focus into a dialog when it opens", () => {
    render(<ConfirmModal {...confirm(() => {})} />);
    expect(screen.getByRole("alertdialog").contains(document.activeElement)).toBe(true);
  });
});
