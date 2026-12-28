// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { SessionStore } from "../../hooks/useSessionStore";
import { copy } from "../../lib/copy";
import { RankingsTab } from "./RankingsTab";

type Row = SessionStore["rankings"]["rankingsVM"][number];

const row = (id: string, name: string, over: Partial<Row> = {}): Row =>
  ({
    id,
    rank: 1,
    medal: null,
    section: "ranked",
    note: null,
    tieNote: null,
    minMatches: 3,
    matchesPlayed: 4,
    behind: false,
    inRankings: true,
    onToggleCounted: null,
    name,
    level: "B",
    tierText: "B",
    initials: name.slice(0, 2).toUpperCase(),
    played: 4,
    mostGames: 4,
    wins: 3,
    losses: 1,
    score: 62,
    winPct: 75,
    oppEdge: 0,
    pointsPct: null,
    pointsFor: 0,
    pointsAgainst: 0,
    partnersCount: 2,
    diffLabel: "",
    positiveDiff: true,
    trendLabel: "",
    trend: 0,
    recentForm: [1, 1, -1, 1],
    favPartner: "—",
    favPartnerWin: 0,
    favPartnerGames: 0,
    toughOpp: "—",
    toughOppLoss: 0,
    toughOppGames: 0,
    onSetLevel() {},
    ...over,
  }) as Row;

const tab = (rows: Row[], resultMode: "score" | "winner" | "none" = "score") =>
  render(<RankingsTab rankingsVM={rows} resultMode={resultMode} early={false} canEdit={false} onShareRankings={() => {}} />);

afterEach(cleanup);

describe("F15: why two players on the same score are in this order", () => {
  const reasons = ["exact score", "win rate", "matches played", "name"] as const;

  it("is said in plain words, never as 'ahead on exact score'", () => {
    for (const reason of reasons) {
      for (const text of [copy.rankings.tie.above("Ana", reason), copy.rankings.tie.below("Ana", reason)]) {
        expect(text).toContain("Ana");
        expect(text).not.toMatch(/ahead on/i);
        expect(text).not.toMatch(/exact score/i);
      }
    }
  });

  it("is not repeated under the name on the row, only inside the opened row", () => {
    const note = copy.rankings.tie.below("Ana", "exact score");
    tab([row("1", "Budi", { tieNote: note })]);
    const details = document.querySelector("details") as HTMLDetailsElement;
    const summary = details.querySelector("summary") as HTMLElement;
    const detail = summary.nextElementSibling as HTMLElement;
    expect(summary.textContent).not.toContain(note);
    expect(detail.textContent).toContain(note);
  });

  it("keeps the short notes (needs matches, guest) under the name", () => {
    tab([row("1", "Budi", { rank: null, section: "tooFew", note: "Needs 2 more matches to rank" })]);
    const summary = document.querySelector("summary") as HTMLElement;
    expect(summary.textContent).toContain("Needs 2 more matches to rank");
  });
});

describe("F16: No score mode shows matches played only", () => {
  it("has no result circles and no Rank sort, and the list is matches played", () => {
    tab([row("1", "Ana", { rank: null, section: "tooFew" }), row("2", "Budi", { rank: null, section: "tooFew", recentForm: [] })], "none");
    expect(screen.queryByRole("img", { name: /Last \d+:|No results yet/ })).toBeNull();
    expect(screen.queryByRole("button", { name: copy.rankings.sortRank })).toBeNull();
    expect(screen.queryByRole("group", { name: copy.rankings.sortLabel })).toBeNull();
    expect(document.body.textContent).toContain(copy.rankings.played(4));
  });

  it("still shows results and the Rank sort in the modes that record results", () => {
    tab([row("1", "Ana"), row("2", "Budi", { rank: 2 })], "winner");
    expect(screen.getAllByRole("img", { name: /Last \d+:/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: new RegExp(copy.rankings.sortRank) })).toBeTruthy();
  });
});
