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
});
