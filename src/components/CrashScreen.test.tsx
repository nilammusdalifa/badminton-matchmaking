// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../lib/copy";
import { memoryStorage } from "../test/memoryStorage";
import { CrashBoundary } from "./CrashScreen";

function Boom({ message }: { message: string }): never {
  throw new Error(message);
}

describe("when the app crashes while it opens", () => {
  const reload = vi.fn();
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    reload.mockClear();
    vi.stubGlobal("localStorage", memoryStorage());
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("shows a screen with the error's words instead of a blank page", () => {
    render(<CrashBoundary reload={reload}><Boom message="x.map is not a function" /></CrashBoundary>);
    expect(screen.getByText(copy.crash.title)).toBeTruthy();
    expect(screen.getByText(/x\.map is not a function/)).toBeTruthy();
  });

  it("renders the app untouched when nothing goes wrong", () => {
    render(<CrashBoundary reload={reload}><p>All fine</p></CrashBoundary>);
    expect(screen.getByText("All fine")).toBeTruthy();
    expect(screen.queryByText(copy.crash.title)).toBeNull();
  });

  it("reloads on request without touching anything saved", () => {
    localStorage.setItem("smashmatch.v1", "night");
    render(<CrashBoundary reload={reload}><Boom message="no" /></CrashBoundary>);
    fireEvent.click(screen.getByRole("button", { name: copy.crash.reload }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("smashmatch.v1")).toBe("night");
  });

  it("clears only this phone's copy of the night, after a second tap, and keeps regulars, past sessions, the link and the account", () => {
    const keep = ["smashmatch.library.v1", "smashmatch.identity.v1", "smashmatch.outbox.v1", "smashmatch.account.v1", "smashmatch.cohost.v1", "smashmatch.umpire.v1.s1"];
    for (const k of keep) localStorage.setItem(k, "keep");
    localStorage.setItem("smashmatch.v1", "night");
    localStorage.setItem("smashmatch.sync.v1", "base");
    render(<CrashBoundary reload={reload}><Boom message="no" /></CrashBoundary>);

    fireEvent.click(screen.getByRole("button", { name: copy.crash.clear }));
    expect(localStorage.getItem("smashmatch.v1")).toBe("night"); // the first tap only asks
    expect(reload).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: copy.crash.clearSure }));
    expect(localStorage.getItem("smashmatch.v1")).toBeNull();
    expect(localStorage.getItem("smashmatch.sync.v1")).toBeNull();
    for (const k of keep) expect(localStorage.getItem(k)).toBe("keep");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("still shows the screen when the error has no message", () => {
    function Odd(): never {
      throw "plain text";
    }
    render(<CrashBoundary reload={reload}><Odd /></CrashBoundary>);
    expect(screen.getByText(copy.crash.title)).toBeTruthy();
  });
});
