// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { warmUp } from "./warmUp";

// After the first screen is up, the parts used later (Manage, set-up, the share picture) are fetched quietly, so they open
// with no signal in the hall (TC-58).
const part = () => ({ preload: vi.fn(() => Promise.resolve()) });

describe("fetching the later parts of the app in the background", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("waits for the first screen: nothing is fetched at once", () => {
    const a = part();
    warmUp([a]);
    expect(a.preload).not.toHaveBeenCalled();
  });

  it("then fetches each part, one after the other, not all together", async () => {
    const order: string[] = [];
    const slow = (name: string) => ({
      preload: vi.fn(async () => {
        order.push(name + " start");
        await Promise.resolve();
        order.push(name + " end");
      }),
    });
    warmUp([slow("manage"), slow("setup")]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(order).toEqual(["manage start", "manage end", "setup start", "setup end"]);
  });

  it("can be stopped before it starts (the screen closed, or the phone became a viewer)", async () => {
    const a = part();
    const stop = warmUp([a]);
    stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(a.preload).not.toHaveBeenCalled();
  });

  it("tries again when the connection comes back, for the parts that did not arrive (the app was opened with no signal)", async () => {
    let arrived = false;
    const a = { preload: vi.fn(async () => void (arrived = true)), loaded: () => arrived };
    const failing = { preload: vi.fn(() => Promise.resolve()), loaded: () => false };
    warmUp([a, failing]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(failing.preload).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(failing.preload).toHaveBeenCalledTimes(2); // not loaded: asked again
    expect(a.preload).toHaveBeenCalledTimes(1); // loaded: left alone
  });
});
