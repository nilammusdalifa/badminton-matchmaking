/** How much of the layout viewport the on-screen keyboard covers, kept in the
 * `--sm-kb` CSS variable on <html>. iOS Safari doesn't shrink the page when the
 * keyboard opens, so a bottom sheet (position: fixed; bottom: 0) would sit
 * behind it; `.sm-backdrop` pads itself by this much to stay above it.
 * Returns the cleanup. A no-op where visualViewport isn't available. */
export function trackKeyboardInset(win: Window = window): () => void {
  const vv = win.visualViewport;
  if (!vv) return () => {};
  const root = win.document.documentElement;
  const update = () => {
    const covered = Math.max(0, Math.round(win.innerHeight - vv.height - vv.offsetTop));
    // Small differences are browser chrome sliding, not a keyboard.
    root.style.setProperty("--sm-kb", covered > 80 ? `${covered}px` : "0px");
  };
  update();
  vv.addEventListener("resize", update);
  vv.addEventListener("scroll", update);
  return () => {
    vv.removeEventListener("resize", update);
    vv.removeEventListener("scroll", update);
    root.style.removeProperty("--sm-kb");
  };
}
