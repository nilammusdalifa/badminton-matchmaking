// A night's costs in the group's private place on Firebase: `groups/{groupId}/costs/{nightId}/details` and
// `.../people/{personId}`. Each person is its own path, so two phones ticking different people at the same moment keep both
// ticks. This is apart from the regulars and past sessions (`accountFirebase.ts`): a refused read or write here must never
// hold those back.
import { type Database, onValue, ref, update } from "firebase/database";
import { safeKey, serializeForRemote } from "./accountSync";
import type { CostBook, CostChanges } from "./costs";
import { parseCostBook } from "./costsStorage";

/** Firebase's error code as "permission-denied", "unavailable", ... */
const errorCode = (err: unknown): string => {
  const code = err && typeof err === "object" ? (err as { code?: unknown }).code : undefined;
  return typeof code === "string" ? code.toLowerCase().replace(/_/g, "-") : "unknown";
};

/** Listens to the group's costs. Returns the stop function. `onError` is told why the read was refused. */
export function subscribeCosts(db: Database, groupId: string, onData: (book: CostBook) => void, onError: (code: string) => void): () => void {
  return onValue(
    ref(db, `groups/${groupId}/costs`),
    (s) => onData(parseCostBook(s.val())),
    (err) => onError(errorCode(err)),
  );
}

/** Paths per write: a night's people travel a dozen at a time, as regulars and past sessions do. */
const WRITE_BATCH = 12;

/** Sends what the account lacks and takes out what it should no longer have. One write per batch; resolves once the server has them. */
export async function writeCostChanges(db: Database, groupId: string, changes: CostChanges): Promise<void> {
  const paths: [string, unknown][] = [];
  for (const id of changes.removeNights) paths.push([safeKey(id), null]);
  for (const r of changes.removePeople) paths.push([`${safeKey(r.nightId)}/people/${safeKey(r.id)}`, null]);
  for (const d of changes.details) paths.push([`${safeKey(d.nightId)}/details`, serializeForRemote(d)]);
  for (const p of changes.people) paths.push([`${safeKey(p.nightId)}/people/${safeKey(p.person.id)}`, serializeForRemote(p.person)]);
  for (let i = 0; i < paths.length; i += WRITE_BATCH) {
    await update(ref(db, `groups/${groupId}/costs`), Object.fromEntries(paths.slice(i, i + WRITE_BATCH)));
  }
}
