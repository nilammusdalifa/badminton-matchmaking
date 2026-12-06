// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ScoreToAddEntry } from "../types.viewmodel";
import { copy } from "../lib/copy";
import { renderText } from "../test/renderText";
import { ScoresToAddCard } from "./ScoresToAddCard";

const row = (over: Partial<ScoreToAddEntry> = {}): ScoreToAddEntry => ({
  id: "m1",
  courtName: "Court 1",
  t1Names: "Fikri & Monyta",
  t2Names: "Anrisal & Rifaldi",
  resultMode: "score",
  onAddScore: () => {},
  onWinT1: () => {},
  onWinT2: () => {},
  ...over,
});

afterEach(cleanup);

describe("ScoresToAddCard", () => {
  it("a score-mode row offers Add score", () => {
    const text = renderText(<ScoresToAddCard rows={[row()]} />);
    expect(text).toContain(copy.scoresToAdd.title);
    expect(text).toContain("Court 1 · Fikri & Monyta vs Anrisal & Rifaldi");
    expect(text).toContain(copy.scoresToAdd.addScore);
  });

  it("a winner-mode row offers each team's names as the buttons", () => {
    const text = renderText(<ScoresToAddCard rows={[row({ resultMode: "winner" })]} />);
    expect(text).toContain("Fikri & Monyta won");
    expect(text).toContain("Anrisal & Rifaldi won");
    expect(text).not.toContain(copy.scoresToAdd.addScore);
  });

  it("draws nothing when there is nothing to add", () => {
    expect(renderText(<ScoresToAddCard rows={[]} />)).toBe("");
  });

  it("each button does its own thing", () => {
    const onAddScore = vi.fn();
    const onWinT2 = vi.fn();
    render(<ScoresToAddCard rows={[row({ onAddScore }), row({ id: "m2", resultMode: "winner", onWinT2 })]} />);
    fireEvent.click(screen.getByRole("button", { name: copy.scoresToAdd.addScore }));
    expect(onAddScore).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Anrisal & Rifaldi won" }));
    expect(onWinT2).toHaveBeenCalledTimes(1);
  });
});
