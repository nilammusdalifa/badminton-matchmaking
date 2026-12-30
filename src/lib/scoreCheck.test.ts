import { describe, expect, it } from "vitest";
import { scoreCheck } from "./session";

// QA TC-66: which scores save at once, and which ask first (judged by the match's own points setting).
describe("scoreCheck", () => {
  it("lets real finished scores through (game to 21)", () => {
    for (const [a, b] of [[21, 19], [19, 21], [21, 0], [22, 20], [25, 23], [29, 27], [30, 28], [30, 29], [29, 30]]) {
      expect(scoreCheck(a, b, 21), `${a}-${b}`).toBe("ok");
    }
  });

  it("lets real finished scores through (game to 30)", () => {
    for (const [a, b] of [[30, 12], [12, 30], [30, 29], [30, 0]]) {
      expect(scoreCheck(a, b, 30), `${a}-${b}`).toBe("ok");
    }
  });

  it("asks when a game is not finished under its own rule", () => {
    for (const [a, b] of [[21, 20], [20, 21], [29, 28], [20, 18], [5, 3], [0, 0] as [number, number]]) {
      expect(scoreCheck(a, b, 21), `${a}-${b}`).toBe(a === b ? "tie" : "unfinished");
    }
    expect(scoreCheck(21, 15, 30)).toBe("unfinished");
    expect(scoreCheck(29, 28, 30)).toBe("unfinished");
  });

  it("asks when the score can't happen", () => {
    for (const [a, b] of [[25, 10], [10, 25], [23, 20], [30, 12], [31, 29], [40, 3]]) {
      expect(scoreCheck(a, b, 21), `${a}-${b}`).toBe("impossible");
    }
    expect(scoreCheck(31, 5, 30)).toBe("impossible");
  });

  it("keeps ties apart", () => {
    expect(scoreCheck(20, 20, 21)).toBe("tie");
    expect(scoreCheck(30, 30, 30)).toBe("tie");
  });
});
