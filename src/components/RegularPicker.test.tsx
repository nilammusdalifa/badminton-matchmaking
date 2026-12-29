// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { RegularPicker, type RegularChip } from "./RegularPicker";

const chips: RegularChip[] = [
  { id: "a", name: "Gita", tierText: "B", here: true },
  { id: "b", name: "Hana", tierText: "A", here: false },
];

afterEach(cleanup);

describe("RegularPicker, who is coming tonight", () => {
  it("a player who is coming has a check mark, a player who is not has none", () => {
    render(<RegularPicker chips={chips} mode="setup" onPick={() => {}} />);
    const gita = screen.getByRole("button", { name: /Gita/ });
    const hana = screen.getByRole("button", { name: /Hana/ });
    expect(gita.getAttribute("aria-pressed")).toBe("true");
    expect(gita.textContent).toContain("✓");
    expect(hana.getAttribute("aria-pressed")).toBe("false");
    expect(hana.textContent).not.toContain("✓");
  });

  it("the check mark is only for the eye: a screen reader already hears 'pressed'", () => {
    render(<RegularPicker chips={chips} mode="setup" onPick={() => {}} />);
    const mark = screen.getByRole("button", { name: /Gita/ }).querySelector("[aria-hidden='true']");
    expect(mark?.textContent).toBe("✓");
    // so the name the button is known by does not change
    expect(screen.getByRole("button", { name: "Gita B" })).toBeTruthy();
  });

  it("when a player is checked off the list the mark goes with them", () => {
    const { rerender } = render(<RegularPicker chips={chips} mode="setup" onPick={() => {}} />);
    rerender(<RegularPicker chips={chips.map((c) => ({ ...c, here: false }))} mode="setup" onPick={() => {}} />);
    expect(screen.queryByText("✓")).toBeNull();
  });

  it("in Manage, a regular who is already here says 'Here' and has no check mark (it is a late-arrival list, not a pick list)", () => {
    render(<RegularPicker chips={chips} mode="manage" onPick={() => {}} />);
    expect(screen.queryByText("✓")).toBeNull();
    expect(screen.getByRole("button", { name: /Gita/ }).textContent).toContain("Here");
  });
});
