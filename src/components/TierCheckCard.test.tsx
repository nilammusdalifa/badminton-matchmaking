import { describe, expect, it } from "vitest";
import type { TierCheckEntry } from "../types.viewmodel";
import { copy } from "../lib/copy";
import { renderText } from "../test/renderText";
import { TierCheckCard } from "./TierCheckCard";

function entry(over: Partial<TierCheckEntry> = {}): TierCheckEntry {
  return {
    id: "u",
    name: "Dadang",
    level: "A",
    kind: "new",
    tierText: "A?",
    matches: [{ partner: "Ulfa", opponents: ["Setyo", "Mario"], own: 12, opp: 21, resultMode: "score", scorePending: false, verdict: "below" }],
    onKeep: () => {},
    onSetLevel: () => {},
    ...over,
  };
}

describe("TierCheckCard", () => {
  it("shows each player with their tier, match line, verdict and a Keep button", () => {
    const text = renderText(<TierCheckCard checks={[entry()]} />);
    expect(text).toContain(copy.tierCheck.title);
    expect(text).toContain("Dadang");
    expect(text).toContain("Tier A?");
    expect(text).toContain("With Ulfa vs Setyo & Mario · 12–21");
    expect(text).toContain(copy.tierCheck.verdict.below);
    expect(text).toContain("Keep A");
  });

  it("shows the result in words when there is no score, and no verdict when there is none", () => {
    const text = renderText(
      <TierCheckCard
        checks={[
          entry({ matches: [{ partner: "Ulfa", opponents: ["Setyo", "Mario"], own: 1, opp: 0, resultMode: "winner", scorePending: false, verdict: "above" }] }),
          entry({ id: "v", name: "Arria", matches: [{ partner: "Ulfa", opponents: ["Setyo", "Mario"], own: 0, opp: 0, resultMode: "none", scorePending: false, verdict: null }] }),
        ]}
      />,
    );
    expect(text).toContain("With Ulfa vs Setyo & Mario · Won");
    expect(text).toContain("With Ulfa vs Setyo & Mario · Played");
    expect(text).not.toContain("1–0");
    expect(text).not.toContain("0–0");
  });

  it("a pending match reads Score needed in place of the score", () => {
    const text = renderText(
      <TierCheckCard checks={[entry({ matches: [{ partner: "Ulfa", opponents: ["Setyo", "Mario"], own: 0, opp: 0, resultMode: "score", scorePending: true, verdict: null }] })]} />,
    );
    expect(text).toContain("With Ulfa vs Setyo & Mario · Score needed");
    expect(text).not.toContain("0–0");
  });
});
