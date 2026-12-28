// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Toast } from "./Toast";

afterEach(cleanup);

describe("Toast", () => {
  it("shows nothing without a message", () => {
    const { container } = render(<Toast message={null} />);
    expect(container.textContent).toBe("");
  });

  it("is a status area that is on the page even with no message, so a screen reader hears the next one", () => {
    const { rerender } = render(<Toast message={null} />);
    const region = screen.getByRole("status");
    expect(region.textContent).toBe("");
    rerender(<Toast message="Result saved" />);
    expect(screen.getByRole("status")).toBe(region);
    expect(region.textContent).toBe("Result saved");
  });

  it("sits at the bottom, above the tab bar, on a plain screen", () => {
    render(<Toast message="Result saved" />);
    expect(screen.getByText("Result saved").closest("[data-placement]")?.getAttribute("data-placement")).toBe("bottom");
  });

  it("moves to the top while a sheet is open, so it never covers the sheet's text or buttons", () => {
    render(<Toast message="Result saved" aboveSheet />);
    expect(screen.getByText("Result saved").closest("[data-placement]")?.getAttribute("data-placement")).toBe("top");
  });

  it("shows an action such as Undo next to the message, and runs it when tapped", () => {
    const run = vi.fn();
    render(<Toast message="Result saved" undo={{ label: "Undo", run }} />);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("has no button when there is nothing to undo", () => {
    render(<Toast message="Result saved" />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
