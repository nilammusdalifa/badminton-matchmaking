// What a cohost's phone remembers: which group it holds the cohost seat of. Saved apart from everything else, only the group
// id and the anonymous user the seat belongs to, so later nights open without the PIN. The database rules decide whether
// the seat is really theirs; this only lets the phone start without asking again. Reads never throw.
const KEY = "smashmatch.cohost.v1";

export interface CohostMeta {
  groupId: string;
  /** The anonymous Firebase user holding the seat. A phone signed in as someone else ignores this. */
  uid: string;
}

export function loadCohostMeta(): CohostMeta | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!parsed || typeof parsed.groupId !== "string" || typeof parsed.uid !== "string") return null;
    return { groupId: parsed.groupId, uid: parsed.uid };
  } catch {
    return null;
  }
}

export function saveCohostMeta(meta: CohostMeta): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(meta));
  } catch {
    // storage full: the next night asks for the PIN again
  }
}

export function clearCohostMeta(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing remembered to forget
  }
}
