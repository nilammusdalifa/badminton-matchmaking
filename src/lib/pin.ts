/** The umpire PIN and its guess limit: pure logic, no Firebase, so it can be
 * unit-tested. The database rules (database.rules.json) enforce the same
 * window and limit on the server; these only let the client predict them. */

export const PIN_DIGITS = 6;
/** Tries per device before the lock. */
export const MAX_PIN_TRIES = 5;
/** How long the lock lasts: 10 minutes after the last try. */
export const PIN_LOCK_MS = 600_000;

/** Six digits from a secure random source, zero-padded. Never Math.random. */
export function generateSessionPin(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return n.toString().padStart(PIN_DIGITS, "0");
}

/** 6 digits, or 4 for sessions made before the PIN got longer. */
export function isPinLength(pin: string): boolean {
  return /^(\d{4}|\d{6})$/.test(pin);
}

/** The count this device's next try gets: 1 if there is no earlier try or the
 * last one was a lock period ago, otherwise one more than before. */
export function nextAttempt(prev: { count: number; at: number } | null, nowMs: number): number {
  if (!prev || nowMs - prev.at >= PIN_LOCK_MS) return 1;
  return prev.count + 1;
}

/** True when this device has used all its tries and the last one is still
 * inside the lock period. The client then says "locked" without writing
 * another try, so pressing again never extends the lock. The fifth try itself
 * is still allowed and may succeed. */
export function isLocked(prev: { count: number; at: number } | null, nowMs: number): boolean {
  return prev !== null && nowMs - prev.at < PIN_LOCK_MS && prev.count >= MAX_PIN_TRIES;
}

/** Tries on one session, from every device together, before it stops taking
 * any for the lock period. A fresh anonymous sign-in gets a device its own 5
 * again; this is the limit that doesn't reset that way. An umpire already in
 * is never affected. */
export const MAX_SESSION_TRIES = 20;

type TryCount = { count: number; at: number } | null;

/** The session counts the next try may carry, best guess first: one more than
 * before (the rules always accept that while it's within the limit), or 1 when
 * the last try looks a lock period ago, with one more as the fallback in case
 * the server's clock disagrees. */
export function nextSessionTries(prev: TryCount, nowMs: number): number[] {
  if (!prev) return [1];
  return nowMs - prev.at >= PIN_LOCK_MS ? [1, prev.count + 1] : [prev.count + 1];
}

/** True when the session has had all its tries and the last is still inside
 * the lock period: say "locked" without writing one. */
export function isSessionLocked(prev: TryCount, nowMs: number): boolean {
  return prev !== null && nowMs - prev.at < PIN_LOCK_MS && prev.count >= MAX_SESSION_TRIES;
}

/** True for a PIN this device's own session should replace with a fresh
 * 6-digit one when the next session starts: a 4-digit PIN from before, or
 * anything else that isn't 6 digits. */
export function needsPinUpgrade(pin: string): boolean {
  return !/^\d{6}$/.test(pin);
}
