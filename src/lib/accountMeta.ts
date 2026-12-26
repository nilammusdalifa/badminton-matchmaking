// What this phone remembers about the owner's account: which group it is saved to, and whether it was cut off. Only the
// group id and a flag, saved apart from everything else; never sent anywhere. Reads never throw.
const KEY = "smashmatch.account.v1";

export interface AccountMeta {
  /** The Firebase user this belongs to; ignored when the phone is signed in as someone else. */
  uid: string;
  groupId: string | null;
  /** The account's data was deleted from another phone: this phone keeps its own copy and doesn't save to the account until asked. */
  detached: boolean;
}

export function loadAccountMeta(): AccountMeta | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!parsed || typeof parsed.uid !== "string") return null;
    return { uid: parsed.uid, groupId: typeof parsed.groupId === "string" ? parsed.groupId : null, detached: parsed.detached === true };
  } catch {
    return null;
  }
}

export function saveAccountMeta(meta: AccountMeta): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(meta));
  } catch {
    // storage full: the group is found again from the account on the next start
  }
}

export function clearAccountMeta(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing remembered to forget
  }
}
