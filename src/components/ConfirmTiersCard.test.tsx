// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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

describe("ConfirmTiersCard list layout (polish)", () => {
  const css = readFileSync(join(__dirname, "ConfirmTiersCard.module.css"), "utf8");
  const rule = (selector: string) => css.match(new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[2] ?? "";

  it("each player is one row: the name on the left, A B C D on the right", () => {
    const row = rule(".row");
    expect(row).toMatch(/display:\s*flex/);
    expect(row).not.toMatch(/flex-direction:\s*column/);
    expect(row).toMatch(/align-items:\s*center/);
    expect(row).toMatch(/justify-content:\s*space-between/);
  });

  it("the rows sit close: no gap between them beyond their own padding, so 12 players are about half the height", () => {
    expect(rule(".list")).toMatch(/display:\s*flex/);
    expect(rule(".list")).not.toMatch(/gap:\s*[1-9]/);
    expect(rule(".row")).toMatch(/padding:\s*4px 0/);
  });

  it("a long name wraps in the space left; the four buttons never shrink", () => {
    expect(rule(".name")).toMatch(/min-width:\s*0/);
    expect(rule(".name")).toMatch(/overflow-wrap:\s*anywhere/);
    expect(rule(".name")).toMatch(/flex:\s*1/);
    expect(rule(".tiers")).toMatch(/flex-shrink:\s*0/);
  });

  it("the tiers sit in their own box on the right of the name", () => {
    render(card({ rows: [row()], reviewOpen: true }));
    const group = screen.getByRole("group", { name: copy.confirmTiers.pickFor("Gita") });
    expect(group.parentElement?.className).toContain("tiers");
    expect(group.parentElement?.parentElement?.parentElement?.className).toContain("list");
    expect(group.parentElement?.previousElementSibling?.textContent).toBe("Gita");
  });
});
