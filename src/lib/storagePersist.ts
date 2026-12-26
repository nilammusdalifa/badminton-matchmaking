/** Asks the browser to keep this site's data: iPhone Safari can clear a site's storage after about a week without a
 * visit unless the site is marked persistent. Does nothing where `navigator.storage.persist` doesn't exist, and
 * never throws. Resolves true when the data is (now) persistent. */
export async function requestPersistentStorage(nav: Pick<Navigator, "storage"> | undefined = typeof navigator === "undefined" ? undefined : navigator): Promise<boolean> {
  const storage = nav?.storage;
  if (!storage || typeof storage.persist !== "function") return false;
  try {
    if (typeof storage.persisted === "function" && (await storage.persisted())) return true;
    return await storage.persist();
  } catch {
    return false;
  }
}
