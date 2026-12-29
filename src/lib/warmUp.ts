// Fetches the parts of the app that are used later (Manage, the set-up wizard, the share picture) quietly after the first
// screen is up, so they open with no signal in the hall. One part at a time, in idle moments, never before the first screen
// is done; a part that did not arrive (the app was opened with no signal) is asked for again when the connection returns.
// No service worker: this only brings the code that would be fetched on first use forward.
export interface WarmPart {
  preload: () => Promise<void>;
  /** True once the part has arrived (so it is not asked for again). */
  loaded?: () => boolean;
}

const START_AFTER_MS = 1500;

type IdleWindow = Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };

/** Starts fetching `parts` soon after the first screen. Returns a function that stops it. */
export function warmUp(parts: WarmPart[]): () => void {
  let stopped = false;
  let running = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let idle: number | undefined;
  const w = window as IdleWindow;

  const run = async (onlyMissing: boolean) => {
    if (running) return;
    running = true;
    for (const part of parts) {
      if (stopped) break;
      if (onlyMissing && part.loaded?.() !== false) continue;
      await part.preload();
      // a short breather between parts keeps the phone free for what the person is doing
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    running = false;
  };
  const onOnline = () => void run(true);

  timer = setTimeout(() => {
    timer = undefined;
    const start = () => void run(false);
    if (w.requestIdleCallback) idle = w.requestIdleCallback(start, { timeout: 4000 });
    else start();
  }, START_AFTER_MS);
  window.addEventListener("online", onOnline);

  return () => {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
    if (idle !== undefined) w.cancelIdleCallback?.(idle);
    window.removeEventListener("online", onOnline);
  };
}

let canvasLoaded = false;
/** The library that draws the share picture; it is loaded by name when the picture is made, so this just brings it forward. */
export const html2canvasPart: WarmPart = {
  preload: () =>
    import("html2canvas").then(
      () => void (canvasLoaded = true),
      () => undefined,
    ),
  loaded: () => canvasLoaded,
};
