// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { shareOrCopy, shareOrCopyText } from "./shareLink";

// QA TC-72: Share opens the phone's share menu; where it can't, the link is copied.
const URL_ = "https://gobadmin.netlify.app/?view=abc";
function stub(nav: Record<string, unknown>) {
  vi.stubGlobal("navigator", { ...nav });
}
afterEach(() => vi.unstubAllGlobals());

describe("shareOrCopy", () => {
  it("opens the phone's share menu with the link, and copies nothing", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn();
    stub({ share, clipboard: { writeText } });
    expect(await shareOrCopy(URL_, { title: "T", text: "X" })).toBe("shared");
    expect(share).toHaveBeenCalledWith({ title: "T", text: "X", url: URL_ });
    expect(writeText).not.toHaveBeenCalled();
  });

  it("closing the share menu is not an error: nothing is copied and nothing is said", async () => {
    const share = vi.fn().mockRejectedValue(new DOMException("closed", "AbortError"));
    const writeText = vi.fn();
    stub({ share, clipboard: { writeText } });
    expect(await shareOrCopy(URL_)).toBe("cancelled");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("copies the link when the phone has no share menu", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stub({ clipboard: { writeText } });
    expect(await shareOrCopy(URL_)).toBe("copied");
    expect(writeText).toHaveBeenCalledWith(URL_);
  });

  it("copies the link when the share menu fails for another reason", async () => {
    const share = vi.fn().mockRejectedValue(new DOMException("nope", "NotAllowedError"));
    const writeText = vi.fn().mockResolvedValue(undefined);
    stub({ share, clipboard: { writeText } });
    expect(await shareOrCopy(URL_)).toBe("copied");
  });

  it("copies when canShare says the link can't be shared", async () => {
    const share = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    stub({ share, canShare: () => false, clipboard: { writeText } });
    expect(await shareOrCopy(URL_)).toBe("copied");
    expect(share).not.toHaveBeenCalled();
  });

  it("says 'failed' when there is no way to copy either", async () => {
    stub({ clipboard: { writeText: vi.fn().mockRejectedValue(new Error("no")) } });
    expect(await shareOrCopy(URL_)).toBe("failed");
    stub({});
    expect(await shareOrCopy(URL_)).toBe("failed");
  });
});

describe("shareOrCopyText", () => {
  const TEXT = "*Night* · Wed\nTotal: Rp 385.000";
  it("opens the share menu with the text alone, and copies nothing", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn();
    stub({ share, clipboard: { writeText } });
    expect(await shareOrCopyText(TEXT)).toBe("shared");
    expect(share).toHaveBeenCalledWith({ text: TEXT });
    expect(writeText).not.toHaveBeenCalled();
  });

  it("closing the share menu gives 'cancelled' and no error", async () => {
    const share = vi.fn().mockRejectedValue(new DOMException("closed", "AbortError"));
    const writeText = vi.fn();
    stub({ share, clipboard: { writeText } });
    expect(await shareOrCopyText(TEXT)).toBe("cancelled");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("copies the text where there is no share menu", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stub({ clipboard: { writeText } });
    expect(await shareOrCopyText(TEXT)).toBe("copied");
    expect(writeText).toHaveBeenCalledWith(TEXT);
  });

  it("copies when the share menu fails for another reason, and says 'failed' when copying fails too", async () => {
    const share = vi.fn().mockRejectedValue(new DOMException("nope", "NotAllowedError"));
    stub({ share, clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    expect(await shareOrCopyText(TEXT)).toBe("copied");
    stub({ share, clipboard: { writeText: vi.fn().mockRejectedValue(new Error("no")) } });
    expect(await shareOrCopyText(TEXT)).toBe("failed");
  });
});
