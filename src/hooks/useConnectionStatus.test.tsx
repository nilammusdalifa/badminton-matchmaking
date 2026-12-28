// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OFFLINE_AFTER_MS, useConnectionStatus } from "./useConnectionStatus";

/** A stand-in for Firebase's `.info/connected`: the test says when the connection comes and goes. */
function fakeConnection() {
  let listener: ((connected: boolean) => void) | null = null;
  const subscribe = (cb: (connected: boolean) => void) => {
    listener = cb;
    return () => {
      listener = null;
    };
  };
  return { subscribe, set: (connected: boolean) => act(() => listener?.(connected)), isListening: () => listener !== null };
}

const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe("useConnectionStatus", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 28, 20, 41, 0));
  });
  afterEach(() => vi.useRealTimers());

  it("says offline only after the connection has been gone 5 seconds", () => {
    const c = fakeConnection();
    const { result } = renderHook(() => useConnectionStatus(c.subscribe));
    c.set(true);
    expect(result.current.offline).toBe(false);
    c.set(false);
    wait(OFFLINE_AFTER_MS - 100);
    expect(result.current.offline).toBe(false);
    wait(200);
    expect(result.current.offline).toBe(true);
  });

  it("never says offline for a dropout that mends itself within 5 seconds", () => {
    const c = fakeConnection();
    const { result } = renderHook(() => useConnectionStatus(c.subscribe));
    c.set(true);
    c.set(false);
    wait(3000);
    c.set(true);
    wait(10_000);
    expect(result.current.offline).toBe(false);
  });

  it("clears by itself the moment the connection is back", () => {
    const c = fakeConnection();
    const { result } = renderHook(() => useConnectionStatus(c.subscribe));
    c.set(true);
    c.set(false);
    wait(6000);
    expect(result.current.offline).toBe(true);
    c.set(true);
    expect(result.current.offline).toBe(false);
  });

  it("does not flash while the page is still connecting for the first time", () => {
    const c = fakeConnection();
    const { result } = renderHook(() => useConnectionStatus(c.subscribe));
    c.set(false); // Firebase starts out "not connected" until it has connected
    wait(2000);
    expect(result.current.offline).toBe(false);
    c.set(true);
    wait(10_000);
    expect(result.current.offline).toBe(false);
  });

  it("a phone that opens with no connection at all is offline after the same 5 seconds", () => {
    const c = fakeConnection();
    const { result } = renderHook(() => useConnectionStatus(c.subscribe));
    c.set(false);
    wait(OFFLINE_AFTER_MS + 100);
    expect(result.current.offline).toBe(true);
  });

  it("remembers when it was last connected, for 'Last updated 20:41'", () => {
    const c = fakeConnection();
    const { result } = renderHook(() => useConnectionStatus(c.subscribe));
    expect(result.current.lastOnlineAt).toBeNull();
    c.set(true);
    const connectedAt = Date.now();
    wait(60_000 * 3);
    c.set(false);
    wait(OFFLINE_AFTER_MS + 100);
    expect(result.current.lastOnlineAt).toBe(connectedAt + 60_000 * 3);
  });

  it("stops listening when the screen goes away", () => {
    const c = fakeConnection();
    const { unmount } = renderHook(() => useConnectionStatus(c.subscribe));
    expect(c.isListening()).toBe(true);
    unmount();
    expect(c.isListening()).toBe(false);
  });
});
