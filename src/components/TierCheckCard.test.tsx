// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
    onMoveTo: () => {},
    onNotYet: () => {},
    onDoneWatching: () => {},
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

describe("TierCheckCard: suggestions and watched players", () => {
  afterEach(cleanup);

  it("a suggestion offers Move to the suggested tier and Not yet", () => {
    const onMoveTo = vi.fn();
    const onNotYet = vi.fn();
    render(<TierCheckCard checks={[entry({ kind: "suggest", suggested: "B", level: "C", tierText: "C", onMoveTo, onNotYet })]} />);
    expect(screen.getByText(copy.tierCheck.suggestion("Dadang", "C", "B"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: copy.tierCheck.moveTo("B") }));
    expect(onMoveTo).toHaveBeenCalledWith("B");
    fireEvent.click(screen.getByRole("button", { name: copy.tierCheck.notYet }));
    expect(onNotYet).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /^Keep / })).toBeNull();
  });

  it("a watched B can go up or down, or be left alone", () => {
    const onMoveTo = vi.fn();
    const onDoneWatching = vi.fn();
    render(<TierCheckCard checks={[entry({ kind: "watch", level: "B", tierText: "B", onMoveTo, onDoneWatching })]} />);
    fireEvent.click(screen.getByRole("button", { name: copy.tierCheck.moveTo("A") }));
    fireEvent.click(screen.getByRole("button", { name: copy.tierCheck.moveTo("C") }));
    expect(onMoveTo.mock.calls).toEqual([["A"], ["C"]]);
    fireEvent.click(screen.getByRole("button", { name: copy.tierCheck.doneWatching }));
    expect(onDoneWatching).toHaveBeenCalledTimes(1);
  });

  it("a watched A has no Move up", () => {
    render(<TierCheckCard checks={[entry({ kind: "watch", level: "A", tierText: "A" })]} />);
    expect(screen.getAllByRole("button", { name: /^Move to / })).toHaveLength(1);
    expect(screen.getByRole("button", { name: copy.tierCheck.moveTo("B") })).toBeTruthy();
  });

  it("the title stays the new-player one only when every card is a new player", () => {
    expect(renderText(<TierCheckCard checks={[entry()]} />)).toContain(copy.tierCheck.title);
    expect(renderText(<TierCheckCard checks={[entry(), entry({ id: "w", kind: "watch", level: "C", tierText: "C" })]} />)).toContain(copy.tierCheck.titleAll);
  });

  it("shows two players, then a button for the rest, so the queue stays near the top", () => {
    const three = [entry({ id: "a", name: "Ana" }), entry({ id: "b", name: "Budi" }), entry({ id: "c", name: "Citra" })];
    render(<TierCheckCard checks={three} />);
    expect(screen.queryByText(/Citra/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show 1 more player" }));
    expect(screen.getByText(/Citra/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show fewer" })).toBeTruthy();
  });

  describe("Confirm all (audit 2026-12-25, QA TC-27)", () => {
    const fine = (id: string, name: string) => entry({ id, name, matches: [{ partner: "Ulfa", opponents: ["Setyo", "Mario"], own: 21, opp: 17, resultMode: "score", scorePending: false, verdict: "about" }] });

    it("one tap keeps the listed tier of every newcomer whose results came out as expected", () => {
      const onConfirmAll = vi.fn();
      render(<TierCheckCard checks={[fine("a", "Ana"), fine("b", "Budi"), entry({ id: "c", name: "Citra" })]} onConfirmAll={onConfirmAll} />);
      fireEvent.click(screen.getByRole("button", { name: copy.tierCheck.confirmAll(2) }));
      expect(onConfirmAll).toHaveBeenCalledWith(["a", "b"]);
    });

    it("is not offered for one player, for results below or above, or for a match with no verdict", () => {
      const noVerdict = entry({ id: "n", name: "Nia", matches: [{ partner: "Ulfa", opponents: ["Setyo", "Mario"], own: 0, opp: 0, resultMode: "score", scorePending: true, verdict: null }] });
      const text = renderText(<TierCheckCard checks={[fine("a", "Ana"), entry({ id: "c", name: "Citra" }), noVerdict]} onConfirmAll={() => {}} />);
      expect(text).not.toContain(copy.tierCheck.confirmAll(1));
      expect(text).not.toContain("Confirm all");
    });

    it("leaves out watched players and suggestions", () => {
      const text = renderText(<TierCheckCard checks={[fine("a", "Ana"), fine("b", "Budi"), entry({ id: "w", name: "Wati", kind: "watch" })]} onConfirmAll={() => {}} />);
      expect(text).toContain(copy.tierCheck.confirmAll(2));
    });
  });
});
