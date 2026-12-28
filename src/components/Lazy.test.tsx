// @vitest-environment jsdom
import { lazy } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { copy } from "../lib/copy";
import { Lazy } from "./Lazy";

afterEach(cleanup);

describe("Lazy: code that loads only when it is needed (F22)", () => {
  it("shows the fallback while the part loads, then the part", async () => {
    const Part = lazy(() => Promise.resolve({ default: () => <div>the part</div> }));
    render(
      <Lazy fallback={<div>waiting</div>}>
        <Part />
      </Lazy>,
    );
    expect(screen.getByText("waiting")).toBeTruthy();
    expect(await screen.findByText("the part")).toBeTruthy();
  });

  it("says so, with a Reload button, when the part cannot be fetched (a bad connection in the hall)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const onReload = vi.fn();
    const Broken = lazy(() => Promise.reject(new Error("Failed to fetch dynamically imported module")));
    render(
      <Lazy onReload={onReload}>
        <Broken />
      </Lazy>,
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(copy.lazy.failed);
    fireEvent.click(screen.getByRole("button", { name: copy.lazy.reload }));
    expect(onReload).toHaveBeenCalledOnce();
    spy.mockRestore();
  });

  it("is how App loads Manage, the set-up wizard and the share image: none of them is imported up front", () => {
    const app = readFileSync(join(__dirname, "..", "App.tsx"), "utf8");
    for (const name of ["ManageTab", "SetupWizardModal", "ShareRankingsModal"]) {
      expect(app, name).not.toMatch(new RegExp(`^import \\{[^}]*\\b${name}\\b[^}]*\\} from`, "m"));
      expect(app, name).toMatch(new RegExp(`lazy\\(\\(\\) => import\\([^)]*${name}`));
    }
  });
});
