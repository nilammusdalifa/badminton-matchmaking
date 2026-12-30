// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useWakeLock } from "./useWakeLock";

// QA TC-67: the scoring screen keeps the phone awake while it is open.
function fakeWakeLock() {
  const sentinels: { released: boolean; release: ReturnType<typeof vi.fn> }[] = [];
  const request = vi.fn(async () => {
    const s = { released: false, release: vi.fn(async () => void (s.released = true)) };
    sentinels.push(s);
    return s;
  });
  vi.stubGlobal("navigator", { ...navigator, wakeLock: { request } });
  return { request, sentinels };
}
const flush = () => new Promise((r) => setTimeout(r, 0));
const setVisibility = (v: "visible" | "hidden") => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v });
  document.dispatchEvent(new Event("visibilitychange"));
};

describe("useWakeLock", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setVisibility("visible");
  });

  it("asks for the screen lock while active, and lets go on close", async () => {
    const { request, sentinels } = fakeWakeLock();
    const { rerender, unmount } = renderHook(({ on }) => useWakeLock(on), { initialProps: { on: true } });
    await flush();
    expect(request).toHaveBeenCalledWith("screen");
    rerender({ on: false });
    expect(sentinels[0].release).toHaveBeenCalled();
    unmount();
  });

  it("does nothing while not active", async () => {
    const { request } = fakeWakeLock();
    renderHook(() => useWakeLock(false));
    await flush();
    expect(request).not.toHaveBeenCalled();
  });

  it("asks again when the app comes back to the front (the phone drops the lock when it is hidden)", async () => {
    const { request, sentinels } = fakeWakeLock();
    renderHook(() => useWakeLock(true));
    await flush();
    sentinels[0].released = true; // the phone let it go while the app was hidden
    setVisibility("hidden");
    setVisibility("visible");
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("lets go when closed even if the request is still on its way", async () => {
    const { sentinels } = fakeWakeLock();
    const { unmount } = renderHook(() => useWakeLock(true));
    unmount();
    await flush();
    expect(sentinels[0].release).toHaveBeenCalled();
  });

  it("shows no error when the phone has no wake lock", async () => {
    vi.stubGlobal("navigator", { ...navigator, wakeLock: undefined });
    expect(() => renderHook(() => useWakeLock(true))).not.toThrow();
  });

  it("shows no error when the phone refuses", async () => {
    const request = vi.fn(async () => {
      throw new DOMException("no", "NotAllowedError");
    });
    vi.stubGlobal("navigator", { ...navigator, wakeLock: { request } });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    renderHook(() => useWakeLock(true));
    await flush();
    expect(request).toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
  });
});
