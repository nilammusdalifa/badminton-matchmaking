import { describe, expect, it } from "vitest";
import { copy } from "./copy";

describe("labels and the warnings behind them say the same thing", () => {
  it("the Erase results button, its question and its answer use one name", () => {
    expect(copy.manage.eraseAndRestart).toBe("Erase results");
    expect(copy.confirm.resetTitle).toBe("Erase results?");
    expect(copy.confirm.resetAction).toBe("Erase results");
  });

  it("deleting a past session says it can be brought back, because it can for 30 days", () => {
    expect(copy.past.deleteBody).toContain("30 days");
    expect(copy.past.deleteBody).not.toMatch(/can't be undone/i);
    expect(copy.deleted.openHint).toContain("30 days");
  });

  it("nothing a person reads says 'umpire': the person who runs a night is the host", () => {
    const words: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") words.push(v);
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(copy);
    // functions (wording built from data) are checked with a few plain inputs
    const calls = (v: unknown): void => {
      if (typeof v === "function") {
        try {
          const out = (v as (...a: unknown[]) => unknown)("x", "x", "x", "x", "x");
          walk(out);
        } catch {
          // needs real data; the static strings carry the house style
        }
      } else if (v && typeof v === "object") Object.values(v).forEach(calls);
    };
    calls(copy);
    expect(words.filter((w) => /umpire/i.test(w))).toEqual([]);
  });

  it("the player setting that keeps someone out of the rotation is called Standby, not Host", () => {
    expect(copy.manage.hostTitle).toBe("Standby");
    expect(copy.session.hostLater).toMatch(/^Standby/);
    expect(copy.pauseLabels.host).toBe("Standby");
    expect(copy.manage.hostHint).toContain("rotation");
  });

  it("the host's PIN, tonight's or permanent, is explained in one place under Share and host", () => {
    expect(copy.manage.shareAndHost).toBe("Share and host");
    expect(copy.manage.shareAndHostHint).toMatch(/PIN/);
    expect(copy.cohost.signInFirst).not.toBe("Sign in to add a host"); // it contradicted the PIN shown above it
    expect(copy.cohost.signInFirstHint).toMatch(/tonight/i);
  });
});
