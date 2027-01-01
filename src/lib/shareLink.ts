/** What happened when a link was shared: "shared" and "cancelled" need no message; "copied" and "failed" do. */
export type ShareResult = "shared" | "cancelled" | "copied" | "failed";

/** Opens the phone's share menu with the link. Where there is none (a computer, an older phone), or it can't take the
 * link, copies it instead. Closing the share menu is the person's choice, not an error. (QA TC-72) */
export async function shareOrCopy(url: string, extra: { title?: string; text?: string } = {}): Promise<ShareResult> {
  const data = { ...extra, url };
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  if (nav && typeof nav.share === "function" && (typeof nav.canShare !== "function" || nav.canShare(data))) {
    try {
      await nav.share(data);
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
      // any other trouble with the share menu: fall through to copying
    }
  }
  try {
    await nav!.clipboard.writeText(url);
    return "copied";
  } catch {
    return "failed";
  }
}

/** The same, for a piece of text (no link): the share menu gets the text alone, and where there is none it is copied. */
export async function shareOrCopyText(text: string): Promise<ShareResult> {
  const data = { text };
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  if (nav && typeof nav.share === "function" && (typeof nav.canShare !== "function" || nav.canShare(data))) {
    try {
      await nav.share(data);
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
    }
  }
  try {
    await nav!.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}
