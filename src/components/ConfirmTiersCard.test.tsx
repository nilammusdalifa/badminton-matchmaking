// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ConfirmTierEntry } from "../types.viewmodel";
import { copy } from "../lib/copy";
import { ConfirmTiersCard } from "./ConfirmTiersCard";

const row = (over: Partial<ConfirmTierEntry> = {}): ConfirmTierEntry => ({ id: "a", name: "Gita", level: "B", onSet: () => {}, ...over });

afterEach(cleanup);

describe("ConfirmTiersCard", () => {
  it("shows each player with the four tiers, the listed one marked", () => {
    render(<ConfirmTiersCard rows={[row()]} onConfirmAll={() => {}} />);
    expect(screen.getByText(copy.confirmTiers.title)).toBeTruthy();
    expect(screen.getByText("Gita")).toBeTruthy();
    const group = screen.getByRole("group", { name: copy.confirmTiers.pickFor("Gita") });
    const buttons = Array.from(group.querySelectorAll("button"));
    expect(buttons.map((b) => b.textContent)).toEqual(["A", "B", "C", "D"]);
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true", "false", "false"]);
  });

  it("one tap on the tier already marked still confirms it", () => {
    const onSet = vi.fn();
    render(<ConfirmTiersCard rows={[row({ onSet })]} onConfirmAll={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "B" }));
    expect(onSet).toHaveBeenCalledWith("B");
  });

  it("taps another tier to change and confirm it", () => {
    const onSet = vi.fn();
    render(<ConfirmTiersCard rows={[row({ onSet })]} onConfirmAll={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "A" }));
    expect(onSet).toHaveBeenCalledWith("A");
  });

  it("has Confirm all as listed", () => {
    const onConfirmAll = vi.fn();
    render(<ConfirmTiersCard rows={[row(), row({ id: "b", name: "Hana" })]} onConfirmAll={onConfirmAll} />);
    fireEvent.click(screen.getByRole("button", { name: copy.confirmTiers.confirmAll }));
    expect(onConfirmAll).toHaveBeenCalledTimes(1);
  });

  it("is gone when nobody is left", () => {
    const { container } = render(<ConfirmTiersCard rows={[]} onConfirmAll={() => {}} />);
    expect(container.textContent).toBe("");
  });
});
