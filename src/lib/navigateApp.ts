/** Opens the app itself (without a `?view=` link) in this tab. A cohost who has just taken the seat, or a member opening one
 * of the group's links, runs the night from the app, not from the watching screen. One place, so tests can replace it. */
export function openApp(): void {
  window.location.replace(window.location.origin + window.location.pathname);
}

/** Opens a live link as a watcher in this tab: where a phone goes when its cohost seat is taken away. */
export function openWatch(sessionId: string): void {
  window.location.replace(`${window.location.origin}${window.location.pathname}?view=${sessionId}`);
}
