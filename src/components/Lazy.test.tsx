// @vitest-environment jsdom
import { lazy } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { copy } from "../lib/copy";
import { Lazy } from "./Lazy";
import { lazyPart } from "./lazyPart";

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

  it("says so, with Try again, when the part cannot be fetched (a bad connection in the hall)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const Broken = lazy(() => Promise.reject(new Error("Failed to fetch dynamically imported module")));
    render(
      <Lazy>
        <Broken />
      </Lazy>,
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(copy.lazy.failed);
    expect(screen.getByRole("button", { name: copy.lazy.tryAgain })).toBeTruthy();
    spy.mockRestore();
  });
  it("is how App loads Manage, the set-up wizard and the share image: none of them is imported up front", () => {
    const app = readFileSync(join(__dirname, "..", "App.tsx"), "utf8");
    for (const name of ["ManageTab", "SetupWizardModal", "ShareRankingsModal"]) {
      expect(app, name).not.toMatch(new RegExp(`^import \\{[^}]*\\b${name}\\b[^}]*\\} from`, "m"));
      expect(app, name).toMatch(new RegExp(`lazyPart\\(\\(\\) => import\\([^)]*${name}`));
    }
  });
});

describe("Lazy parts: Try again retries only that part (TC-58)", () => {
  const online = (value: boolean) => vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(value);
  afterEach(() => vi.restoreAllMocks());

  it("Try again fetches the part again, with no reload of the page, and it then shows (React.lazy alone would remember the failure)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const importer = vi.fn().mockRejectedValueOnce(new Error("Failed to fetch dynamically imported module")).mockResolvedValue({ default: () => <div>the part</div> });
    const Part = lazyPart(importer);
    const onReload = vi.fn();
    render(
      <Lazy onRetry={Part.retry} onReload={onReload}>
        <Part />
      </Lazy>,
    );
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: copy.lazy.tryAgain }));
    expect(await screen.findByText("the part")).toBeTruthy();
    expect(importer).toHaveBeenCalledTimes(2);
    expect(onReload).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps offering Try again when the retry fails too", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const importer = vi.fn().mockRejectedValue(new Error("offline"));
    const Part = lazyPart(importer);
    render(
      <Lazy onRetry={Part.retry}>
        <Part />
      </Lazy>,
    );
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: copy.lazy.tryAgain }));
    await waitFor(() => expect(importer).toHaveBeenCalledTimes(2));
    expect((await screen.findByRole("alert")).textContent).toContain(copy.lazy.failed);
    expect(screen.getByRole("button", { name: copy.lazy.tryAgain })).toBeTruthy();
  });

  it("offers a full reload only when the phone is online (for example after a new version was published), never offline", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const Broken = lazyPart(() => Promise.reject(new Error("gone")));
    online(false);
    const offline = render(
      <Lazy onRetry={Broken.retry}>
        <Broken />
      </Lazy>,
    );
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: copy.lazy.reload })).toBeNull();
    // the connection comes back while the message is up: the Reload button appears
    online(true);
    act(() => void window.dispatchEvent(new Event("online")));
    expect(screen.getByRole("button", { name: copy.lazy.reload })).toBeTruthy();
    offline.unmount();
  });

  it("Reload reloads the page", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onReload = vi.fn();
    const Broken = lazyPart(() => Promise.reject(new Error("gone")));
    online(true);
    render(
      <Lazy onRetry={Broken.retry} onReload={onReload}>
        <Broken />
      </Lazy>,
    );
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: copy.lazy.reload }));
    expect(onReload).toHaveBeenCalledOnce();
  });

  it("a part that was fetched ahead shows at once, with no waiting message, and is fetched only once", async () => {
    const importer = vi.fn().mockResolvedValue({ default: () => <div>the part</div> });
    const Part = lazyPart(importer);
    await Part.preload();
    render(
      <Lazy fallback={<div>waiting</div>}>
        <Part />
      </Lazy>,
    );
    expect(screen.getByText("the part")).toBeTruthy();
    expect(screen.queryByText("waiting")).toBeNull();
    expect(importer).toHaveBeenCalledTimes(1);
  });

  it("fetching ahead never throws, and a failed attempt can be made again", async () => {
    const importer = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ default: () => <div>x</div> });
    const Part = lazyPart(importer);
    await expect(Part.preload()).resolves.toBeUndefined();
    await Part.preload();
    expect(importer).toHaveBeenCalledTimes(2);
  });

  it("the failure message fits a 320 px phone: the buttons can wrap, each at least 44 px tall", () => {
    const css = readFileSync(join(__dirname, "Lazy.module.css"), "utf8");
    expect(css).toMatch(/flex-wrap:\s*wrap/);
    expect(css).toMatch(/min-height:\s*44px/);
  });
});
