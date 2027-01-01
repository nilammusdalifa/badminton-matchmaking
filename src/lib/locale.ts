/** One place for how the app writes dates, times and weekday names. Session
 * times are the organizers' wall clock in Jakarta no matter where the phone
 * thinks it is, so they are always read and written in this zone. */
export const APP_LOCALE = "en-GB";
export const APP_TIME_ZONE = "Asia/Jakarta";

/** Offset of `timeZone` from UTC at an instant, in ms (positive = east). */
function zoneOffsetMs(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(new Date(ms));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** Calendar date of an instant as seen in `timeZone`. */
export function zonedDate(ms: number, timeZone: string = APP_TIME_ZONE): { year: number; month: number; day: number } {
  const shifted = new Date(ms + zoneOffsetMs(ms, timeZone));
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() };
}

/** The instant at which the wall clock in `timeZone` reads `minutes` after
 * midnight on the given date. `minutes` may run past 1440 (into the next day). */
export function zonedToEpoch(date: { year: number; month: number; day: number }, minutes: number, timeZone: string = APP_TIME_ZONE): number {
  const naive = Date.UTC(date.year, date.month - 1, date.day, 0, minutes);
  const first = naive - zoneOffsetMs(naive, timeZone);
  return naive - zoneOffsetMs(first, timeZone); // second pass settles a zone that changes offset in between
}

/** "20:35": the time of day, in the app's locale and zone. */
export function formatClock(ms: number): string {
  return new Intl.DateTimeFormat(APP_LOCALE, { timeZone: APP_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
}

/** "Wed 23 Dec 2026": the date of an instant, in the app's locale and zone. */
export function formatDate(ms: number): string {
  return new Intl.DateTimeFormat(APP_LOCALE, { timeZone: APP_TIME_ZONE, weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date(ms));
}

/** "23 Dec": a date short enough for a list row; the year only when it isn't this year. */
export function formatDateShort(ms: number, nowMs: number = Date.now()): string {
  const year = (t: number) => new Intl.DateTimeFormat(APP_LOCALE, { timeZone: APP_TIME_ZONE, year: "numeric" }).format(new Date(t));
  const withYear = year(ms) !== year(nowMs);
  return new Intl.DateTimeFormat(APP_LOCALE, { timeZone: APP_TIME_ZONE, day: "numeric", month: "short", ...(withYear ? { year: "numeric" as const } : {}) }).format(new Date(ms));
}

const MAX_RP = 100_000_000;

/** "Rp 150.000": whole rupiah with dots between thousands. Grouped with a regex, because `Intl` writes a
 * non-breaking space after the symbol and a message shared to WhatsApp should carry a normal one. */
export function formatRp(amount: number): string {
  const n = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return `Rp ${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

/** What someone typed as an amount ("150.000", "Rp150,000", "150 000") as whole rupiah: the digits only, 0 for
 * nothing, and never more than Rp 100.000.000. */
export function parseRp(text: string): number {
  const digits = text.replace(/\D/g, "");
  if (!digits) return 0;
  return Math.min(Number(digits), MAX_RP);
}

/** Waits and match times people can read at a glance: "45 min", "1h 20m". A
 * wait past three hours isn't a wait any more (the player left, or it's a
 * leftover from another day), so it has no figure at all: null. */
export function formatDuration(minutes: number | null): string | null {
  if (minutes === null || !Number.isFinite(minutes) || minutes > 180) return null;
  const m = Math.max(0, Math.floor(minutes));
  if (m < 1) return "<1 min";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest === 0 ? `${h}h` : `${h}h ${rest}m`;
}

/** "just now", "20 min ago", "1h 20m ago"; the clock time once it's more
 * than three hours back or `useClock` is set (a session that has ended). */
export function formatAgo(ms: number, now: number, useClock = false): string {
  if (useClock) return formatClock(ms);
  const minutes = Math.floor((now - ms) / 60000);
  if (minutes < 1) return "just now";
  const d = formatDuration(minutes);
  return d === null ? formatClock(ms) : `${d} ago`;
}

const WEEKDAYS: Record<string, number> = {
  // Sunday = 0. Indonesian, then English (full and short).
  minggu: 0, senin: 1, selasa: 2, rabu: 3, kamis: 4, "jum'at": 5, jumat: 5, sabtu: 6,
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6,
};
const WEEKDAY_RE = new RegExp(`\\b(${Object.keys(WEEKDAYS).sort((a, b) => b.length - a.length).join("|").replace("'", "'?")})\\b[.,]?`, "gi");

/** A schedule the organizer typed ("Rabu, 19:00-22:00") the way the app writes
 * it everywhere: the weekday in the app's language and short ("Wed"), and a
 * dash between times ("19:00–22:00", "7pm–10pm"). Display only: what was typed
 * stays as it was, and the end time is still read from the original. */
export function formatSchedule(schedule: string): string {
  return schedule
    .replace(WEEKDAY_RE, (word) => {
      const day = WEEKDAYS[word.toLowerCase().replace(/[.,]$/, "").replace("'", "")] ?? WEEKDAYS[word.toLowerCase().replace(/[.,]$/, "")];
      // 2024-01-07 was a Sunday, so day N is the 7th + N.
      return new Intl.DateTimeFormat(APP_LOCALE, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 7 + day)));
    })
    .replace(/(\d{1,2}:\d{2}(?:\s?[ap]m)?|\d{1,2}\s?[ap]m)\s*[-–—]\s*(?=\d)/gi, "$1–")
    .replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s*[,·]\s*/g, "$1 ")
    .trim();
}
