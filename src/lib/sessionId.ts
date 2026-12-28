/** How many random digits follow the "s". With the "s" this is exactly the longest id the database rule accepts
 * (`/^s[0-9]{6,20}$/`), so new links pass it, and so do all the older, shorter ones. */
export const SESSION_ID_DIGITS = 20;

/** A new live link's id: "s" and 20 digits from the secure random source (about 66 bits), never Math.random and never
 * the time. The old ids were "s" and the time in milliseconds, so anyone who knew roughly when a night started could
 * guess its link and read it. Older links keep working; nothing reads a time out of an id. */
export function newSessionId(): string {
  let digits = "";
  while (digits.length < SESSION_ID_DIGITS) {
    for (const byte of crypto.getRandomValues(new Uint8Array(SESSION_ID_DIGITS * 2))) {
      // 250 is the largest multiple of 10 that fits in a byte: the bytes above it are skipped so every digit is equally likely
      if (byte < 250 && digits.length < SESSION_ID_DIGITS) digits += byte % 10;
    }
  }
  return "s" + digits;
}
