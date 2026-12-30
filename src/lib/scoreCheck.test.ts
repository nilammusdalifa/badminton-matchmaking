import { describe, expect, it } from "vitest";
import { gamePointFor, scoreCheck } from "./session";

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

// QA TC-77: which team can win with the next point.
describe("gamePointFor", () => {
  it("20-18 in a game to 21: Team A", () => expect(gamePointFor(20, 18, 21)).toEqual({ a: true, b: false }));
  it("20-20: nobody (one more point only leads)", () => expect(gamePointFor(20, 20, 21)).toEqual({ a: false, b: false }));
  it("21-20: Team A, who needs a clear two", () => expect(gamePointFor(21, 20, 21)).toEqual({ a: true, b: false }));
  it("20-21: Team B", () => expect(gamePointFor(20, 21, 21)).toEqual({ a: false, b: true }));
  it("29-29: both, the next point wins at the cap", () => expect(gamePointFor(29, 29, 21)).toEqual({ a: true, b: true }));
  it("29-10 in a game to 30: Team A; 29-29 both", () => {
    expect(gamePointFor(29, 10, 30)).toEqual({ a: true, b: false });
    expect(gamePointFor(29, 29, 30)).toEqual({ a: true, b: true });
  });
  it("early in a game, and 0-0: nobody", () => {
    expect(gamePointFor(5, 3, 21)).toEqual({ a: false, b: false });
    expect(gamePointFor(0, 0, 21)).toEqual({ a: false, b: false });
    expect(gamePointFor(28, 10, 30)).toEqual({ a: false, b: false });
  });
  it("a finished game has no game point", () => {
    expect(gamePointFor(21, 15, 21)).toEqual({ a: false, b: false });
    expect(gamePointFor(30, 29, 21)).toEqual({ a: false, b: false });
    expect(gamePointFor(30, 12, 30)).toEqual({ a: false, b: false });
  });
});
