import { describe, expect, it } from "vitest";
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
});
