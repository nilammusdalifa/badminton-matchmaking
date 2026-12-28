// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { MatchLogEntry } from "../../types.viewmodel";
import { renderText } from "../../test/renderText";
import { MatchesTab } from "./MatchesTab";

const entry = (over: Partial<MatchLogEntry> = {}): MatchLogEntry => ({
  id: "m1",
  courtName: "Court 1",
  matchNumber: 1,
  status: "completed",
  t1Names: "Ana & Budi",
  t2Names: "Citra & Dewi",
  score: "21–15",
  winner: "t1",
  isTie: false,
  resultMode: "score",
  notCounted: false,
  scorePending: false,
  startedLabel: null,
  onEditScore() {},
  onDelete() {},
  ...over,
});

describe("MatchesTab: a saved winner-only result", () => {
  afterEach(cleanup);

  it("offers Change winner next to Delete, so a wrong tap doesn't cost the match", () => {
    const onChangeWinner = vi.fn();
    render(<MatchesTab courtsCount={1} matchLogVM={[entry({ resultMode: "winner", score: "", onChangeWinner })]} />);
    fireEvent.click(screen.getByRole("button", { name: "Change winner" }));
    expect(onChangeWinner).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Delete match" })).toBeTruthy();
  });

  it("has no Change winner without it, and none for someone only watching", () => {
    const { unmount } = render(<MatchesTab courtsCount={1} matchLogVM={[entry({ resultMode: "winner", score: "" })]} />);
    expect(screen.queryByRole("button", { name: "Change winner" })).toBeNull();
    unmount();
    render(<MatchesTab readOnly courtsCount={1} matchLogVM={[entry({ resultMode: "winner", score: "", onChangeWinner: () => {} })]} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("MatchesTab", () => {
  it("shows a score-later match as Score needed, not as ended early", () => {
    const text = renderText(<MatchesTab courtsCount={1} matchLogVM={[entry({ score: "0–0", winner: null, notCounted: true, scorePending: true })]} />);
    expect(text).toContain("Score needed");
    expect(text).not.toContain("Ended early");
    expect(text).not.toContain("0–0");
  });

  it("still shows a match ended early as such", () => {
    const text = renderText(<MatchesTab courtsCount={1} matchLogVM={[entry({ winner: null, notCounted: true })]} />);
    expect(text).toContain("Ended early");
    expect(text).not.toContain("Score needed");
  });

  describe("row actions", () => {
    afterEach(cleanup);

    it("a scored match offers Edit score only; deleting it happens in the score sheet", () => {
      const onEditScore = vi.fn();
      render(<MatchesTab courtsCount={1} matchLogVM={[entry({ onEditScore })]} />);
      expect(screen.queryByRole("button", { name: "Delete match" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Edit score" }));
      expect(onEditScore).toHaveBeenCalled();
    });

    it("a winner-only match, which has no score sheet, can still be deleted", () => {
      const onDelete = vi.fn();
      render(<MatchesTab courtsCount={1} matchLogVM={[entry({ resultMode: "winner", onDelete })]} />);
      fireEvent.click(screen.getByRole("button", { name: "Delete match" }));
      expect(onDelete).toHaveBeenCalled();
    });

    it("a live match can be cancelled, and a viewer sees no buttons", () => {
      render(<MatchesTab courtsCount={1} matchLogVM={[entry({ status: "in_progress" })]} />);
      expect(screen.getByRole("button", { name: "Cancel match" })).toBeTruthy();
      cleanup();
      render(<MatchesTab courtsCount={1} readOnly matchLogVM={[entry({ status: "in_progress" })]} />);
      expect(screen.queryAllByRole("button")).toHaveLength(0);
    });
  });
});
