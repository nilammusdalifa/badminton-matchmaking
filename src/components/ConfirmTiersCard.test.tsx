// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ConfirmTierEntry } from "../types.viewmodel";
import { copy } from "../lib/copy";
import { ConfirmTiersCard } from "./ConfirmTiersCard";

const row = (over: Partial<ConfirmTierEntry> = {}): ConfirmTierEntry => ({ id: "a", name: "Gita", level: "B", onSet: () => {}, ...over });
const noop = () => {};
const card = (over: Partial<Parameters<typeof ConfirmTiersCard>[0]> = {}) => (
  <ConfirmTiersCard rows={[row()]} guessesCountInFull={false} onConfirmAll={noop} reviewOpen={false} onReview={noop} onCloseReview={noop} {...over} />
);

afterEach(cleanup);

describe("ConfirmTiersCard", () => {
  it("is one short row: how many tiers are guesses, Review and Confirm all, no player list", () => {
    render(card({ rows: [row(), row({ id: "b", name: "Hana" }), row({ id: "c", name: "Indra" })] }));
    expect(screen.getByText(copy.confirmTiers.summary(3))).toBeTruthy();
    expect(screen.getByRole("button", { name: copy.confirmTiers.review })).toBeTruthy();
    expect(screen.getByRole("button", { name: copy.confirmTiers.confirmAll })).toBeTruthy();
    expect(screen.queryByText("Gita")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("when most of the group is new, says teams use the tier shown (a guess counts in full)", () => {
    render(card({ guessesCountInFull: true }));
    expect(screen.getByText("Teams use the tier shown until you confirm it.")).toBeTruthy();
    expect(screen.queryByText(copy.confirmTiers.summaryHintHalf)).toBeNull();
  });

  it("otherwise says a guessed tier counts as half until it is confirmed (TC-59)", () => {
    render(card({ guessesCountInFull: false }));
    expect(screen.getByText("A guessed tier counts as half until you confirm it.")).toBeTruthy();
    expect(screen.queryByText(copy.confirmTiers.summaryHint)).toBeNull();
  });

  it("says 'is a guess' for one player", () => {
    render(card());
    expect(screen.getByText(copy.confirmTiers.summary(1))).toBeTruthy();
    expect(copy.confirmTiers.summary(1)).toBe("1 tier is a guess");
    expect(copy.confirmTiers.summary(18)).toBe("18 tiers are guesses");
  });

  it("Review asks to open the list", () => {
    const onReview = vi.fn();
    render(card({ onReview }));
    fireEvent.click(screen.getByRole("button", { name: copy.confirmTiers.review }));
    expect(onReview).toHaveBeenCalledTimes(1);
  });

  it("the list shows each player with the four tiers, the listed one marked", () => {
    render(card({ reviewOpen: true }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Gita")).toBeTruthy();
    const group = screen.getByRole("group", { name: copy.confirmTiers.pickFor("Gita") });
    const buttons = Array.from(group.querySelectorAll("button"));
    expect(buttons.map((b) => b.textContent)).toEqual(["A", "B", "C", "D"]);
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true", "false", "false"]);
  });

  it("one tap on the tier already marked still confirms it", () => {
    const onSet = vi.fn();
    render(card({ rows: [row({ onSet })], reviewOpen: true }));
    fireEvent.click(screen.getByRole("button", { name: "B" }));
    expect(onSet).toHaveBeenCalledWith("B");
  });

  it("taps another tier to change and confirm it", () => {
    const onSet = vi.fn();
    render(card({ rows: [row({ onSet })], reviewOpen: true }));
    fireEvent.click(screen.getByRole("button", { name: "A" }));
    expect(onSet).toHaveBeenCalledWith("A");
  });

  it("the list can be closed", () => {
    const onCloseReview = vi.fn();
    render(card({ reviewOpen: true, onCloseReview }));
    fireEvent.click(screen.getByRole("button", { name: copy.confirmTiers.close }));
    expect(onCloseReview).toHaveBeenCalledTimes(1);
  });

  it("has Confirm all, on the row and in the list", () => {
    const onConfirmAll = vi.fn();
    const { unmount } = render(card({ rows: [row(), row({ id: "b", name: "Hana" })], onConfirmAll }));
    fireEvent.click(screen.getByRole("button", { name: copy.confirmTiers.confirmAll }));
    expect(onConfirmAll).toHaveBeenCalledTimes(1);
    unmount();
    render(card({ rows: [row(), row({ id: "b", name: "Hana" })], onConfirmAll, reviewOpen: true }));
    const buttons = screen.getAllByRole("button", { name: copy.confirmTiers.confirmAll });
    fireEvent.click(buttons[buttons.length - 1]);
    expect(onConfirmAll).toHaveBeenCalledTimes(2);
  });

  it("is gone when nobody is left", () => {
    const { container } = render(card({ rows: [], reviewOpen: true }));
    expect(container.textContent).toBe("");
  });
});
