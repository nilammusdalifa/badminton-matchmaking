// A phone's costs, saved in its own localStorage keys: never in `smashmatch.v1` (the night), never in the library.
//
// Reads never throw and never write: a save that can't be read, or that a newer version of the app wrote, is left exactly as
// it is, and nothing is saved over it. Saving joins what is on disk with what is in memory first, so a tick made in another
// tab of this phone isn't lost.
import { type CostBook, type CostDetails, type CostPerson, mergeCostBooks } from "./costs";
import type { StorageLike } from "./library";

/** The owner's costs, or a phone's with no account. */
export const OWN_COSTS_KEY = "smashmatch.costs.v1";
/** The group's costs on a permanent host's phone. Removed when they stop being the host. */
export const HOST_COSTS_KEY = "smashmatch.costs.host.v1";
const VERSION = 1;

const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const amount = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0);
const amountOrNull = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null);

function parseDetails(raw: unknown, fallbackId: string): CostDetails | null {
  if (!isObject(raw) || typeof raw.updatedAt !== "number" || !Number.isFinite(raw.updatedAt)) return null;
  return {
    nightId: typeof raw.nightId === "string" ? raw.nightId : fallbackId,
    mode: raw.mode === "fixed" ? "fixed" : "split",
    court: amount(raw.court),
    shuttle: amount(raw.shuttle),
    other: amount(raw.other),
    price: amount(raw.price),
    paymentNote: typeof raw.paymentNote === "string" ? raw.paymentNote : "",
    clearedAt: amount(raw.clearedAt),
    updatedAt: raw.updatedAt,
  };
}

function parsePerson(raw: unknown): CostPerson | null {
  if (!isObject(raw)) return null;
  if (typeof raw.id !== "string" || typeof raw.name !== "string" || typeof raw.included !== "boolean") return null;
  if (typeof raw.updatedAt !== "number" || !Number.isFinite(raw.updatedAt)) return null;
  const person: CostPerson = { id: raw.id, name: raw.name, included: raw.included, custom: amountOrNull(raw.custom), paid: amountOrNull(raw.paid), updatedAt: raw.updatedAt };
  if (raw.moved === true) person.moved = true;
  return person;
}

/** Costs as saved on the phone or read from the account. Leaves out what doesn't look right (a missing own amount or
 * paid is null). A night whose details are missing gets blank ones that lose to any real copy. */
export function parseCostBook(value: unknown): CostBook {
  const book: CostBook = {};
  if (!isObject(value)) return book;
  for (const [key, rawNight] of Object.entries(value)) {
    if (!isObject(rawNight)) continue;
    const people: Record<string, CostPerson> = {};
    if (isObject(rawNight.people)) {
      for (const rawPerson of Object.values(rawNight.people)) {
        const p = parsePerson(rawPerson);
        if (p) people[p.id] = p;
      }
    }
    const details = parseDetails(rawNight.details, key);
    if (!details && Object.keys(people).length === 0) continue;
    const real = details ?? { nightId: key, mode: "split" as const, court: 0, shuttle: 0, other: 0, price: 0, paymentNote: "", clearedAt: 0, updatedAt: 0 };
    book[real.nightId] = { details: real, people };
  }
  return book;
}

/** What is saved under `key`. `writable` is false when it can't be read or is from a newer version: then it is left alone. */
export function readCosts(key: string, storage?: StorageLike): { book: CostBook; writable: boolean } {
  try {
    const text = (storage ?? localStorage).getItem(key);
    if (text === null) return { book: {}, writable: true };
    const parsed: unknown = JSON.parse(text);
    if (!isObject(parsed) || parsed.version !== VERSION) return { book: {}, writable: false };
    return { book: parseCostBook(parsed.nights), writable: true };
  } catch {
    return { book: {}, writable: false };
  }
}

/** Saves `book` under `key`, joined with what is on disk and without the nights in `drop`. False when it could not be
 * saved (the save on disk is unreadable or newer, or the phone is full); the text on disk is then unchanged. */
export function writeCosts(key: string, book: CostBook, drop: string[] = [], storage?: StorageLike): boolean {
  try {
    const store = storage ?? localStorage;
    const disk = readCosts(key, store);
    if (!disk.writable) return false;
    const merged = mergeCostBooks(disk.book, book);
    for (const id of drop) delete merged[id];
    store.setItem(key, JSON.stringify({ version: VERSION, nights: merged }));
    return true;
  } catch {
    return false;
  }
}

export function clearCosts(key: string, storage?: StorageLike): void {
  try {
    (storage ?? localStorage).removeItem(key);
  } catch {
    // nothing saved to forget
  }
}
