// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { trackKeyboardInset } from "./keyboardInset";

function fakeWindow(innerHeight: number, vvHeight: number) {
  const listeners: Record<string, () => void> = {};
  const vv = { height: vvHeight, offsetTop: 0, addEventListener: (t: string, f: () => void) => (listeners[t] = f), removeEventListener: () => {} };
  const win = { innerHeight, visualViewport: vv, document } as unknown as Window;
  return { win, vv, fire: () => listeners.resize?.() };
}

describe("trackKeyboardInset", () => {
  it("sets --sm-kb to the height the keyboard covers, and back to 0 when it closes", () => {
    const { win, vv, fire } = fakeWindow(800, 800);
    const stop = trackKeyboardInset(win);
    expect(document.documentElement.style.getPropertyValue("--sm-kb")).toBe("0px");
    vv.height = 460;
    fire();
    expect(document.documentElement.style.getPropertyValue("--sm-kb")).toBe("340px");
    vv.height = 800;
    fire();
    expect(document.documentElement.style.getPropertyValue("--sm-kb")).toBe("0px");
    stop();
  });

  it("ignores small changes from the browser bar sliding", () => {
    const { win, vv, fire } = fakeWindow(800, 800);
    const stop = trackKeyboardInset(win);
    vv.height = 740;
    fire();
    expect(document.documentElement.style.getPropertyValue("--sm-kb")).toBe("0px");
    stop();
  });
});
