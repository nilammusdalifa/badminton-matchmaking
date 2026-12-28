// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Toast } from "./Toast";

afterEach(cleanup);

describe("Toast", () => {
  it("shows nothing without a message", () => {
    const { container } = render(<Toast message={null} />);
    expect(container.textContent).toBe("");
  });

  it("sits at the bottom, above the tab bar, on a plain screen", () => {
    render(<Toast message="Result saved" />);
    expect(screen.getByText("Result saved").getAttribute("data-placement")).toBe("bottom");
  });

  it("moves to the top while a sheet is open, so it never covers the sheet's text or buttons", () => {
    render(<Toast message="Result saved" aboveSheet />);
    expect(screen.getByText("Result saved").getAttribute("data-placement")).toBe("top");
  });
});
