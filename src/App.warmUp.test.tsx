// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

// Which parts of the app are fetched ahead (TC-58): the phone that runs the night gets Manage, set-up, the costs sheet and the share picture;
// a phone that only watches a link gets only what it might use, the share picture.
const warmUp = vi.hoisted(() => vi.fn(() => () => {}));
vi.mock("./lib/warmUp", async (importOriginal) => ({ ...(await importOriginal<typeof import("./lib/warmUp")>()), warmUp }));

import App from "./App";

function memoryStorage() {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
}

describe("App fetches the later parts ahead", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    window.scrollTo = vi.fn();
    warmUp.mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  it("the phone that runs the night: Manage, the set-up wizard, the share picture and the library that draws it", () => {
    render(<App />);
    expect(warmUp).toHaveBeenCalledTimes(1);
    const parts = (warmUp.mock.calls[0] as unknown as [unknown[]])[0];
    expect(parts).toHaveLength(5); // Manage, set-up, the costs sheet, the share picture and the library that draws it
  });

  it("a phone that only watches a link: the share picture only, no Manage and no set-up", () => {
    window.history.replaceState(null, "", "/?view=s123456789");
    render(<App />);
    expect(warmUp).toHaveBeenCalledTimes(1);
    const parts = (warmUp.mock.calls[0] as unknown as [unknown[]])[0];
    expect(parts).toHaveLength(2);
  });
});
