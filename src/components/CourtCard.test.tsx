import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CourtViewModel } from "../types.viewmodel";
import { renderText } from "../test/renderText";
import { CourtCard } from "./CourtCard";

function court(overrides: { locked?: boolean } = {}): CourtViewModel {
  return {
    id: "1",
    name: "Court 1",
    state: "available",
    suggestion: {
      team1Label: "Ana & Budi",
      team2Label: "Citra & Dewi",
      reason: "Teams balanced by tier (A+C vs B+B)",
      locked: overrides.locked ?? true,
      onStart() {},
      onRegenerate() {},
    },
    onTogglePause() {},
    onEdit() {},
  } as CourtViewModel;
}

describe("CourtCard on an open court", () => {
  it("watcher sees who plays next on an open court, without buttons or tiers", () => {
    const text = renderText(<CourtCard court={court()} readOnly />);
    expect(text).toContain("Up next");
    expect(text).toContain("Ana & Budi vs Citra & Dewi");
    expect(text).not.toContain("Start match");
    expect(text).not.toContain("Tier");
    expect(text).not.toContain("may change");
  });
  it("an unlocked plan says it may change", () => {
    expect(renderText(<CourtCard court={court({ locked: false })} readOnly />)).toContain("Up next · may change");
  });
  it("the umpire's card is unchanged", () => {
    expect(renderText(<CourtCard court={court()} />)).toContain("Start match");
  });
});

function running(state: "playing" | "scoreNeeded", over: Partial<CourtViewModel> = {}): CourtViewModel {
  return {
    id: "1",
    name: "Court 1",
    state,
    match: {
      matchNumber: 3,
      elapsed: "08:10",
      t1p1: "Ana",
      t1p2: "Budi",
      t2p1: "Citra",
      t2p2: "Dewi",
      s1: 12,
      s2: 9,
      resultMode: "score",
      onEnterScore() {},
      onWinT1() {},
      onWinT2() {},
      onQuickFinish() {},
    },
    suggestion: null,
    onTogglePause() {},
    onEdit() {},
    onNextMatch() {},
    ...over,
  } as CourtViewModel;
}

describe("CourtCard on a running court", () => {
  it("shows Next match to the organizer, never to a watcher", () => {
    expect(renderText(<CourtCard court={running("playing")} />)).toContain("Next match");
    expect(renderText(<CourtCard court={running("playing")} readOnly />)).not.toContain("Next match");
  });

  it("shows no Next match without the action, and shows it once the points have reached the target", () => {
    expect(renderText(<CourtCard court={running("playing", { onNextMatch: undefined })} />)).not.toContain("Next match");
    expect(renderText(<CourtCard court={running("scoreNeeded")} />)).toContain("Next match");
  });
});

// F17: a long name gets two lines before it is cut, so "Alexandria Montgomery-Smith" is not "Alexandria Montgo…".
describe("CourtCard: long player names (F17)", () => {
  const css = readFileSync(join(__dirname, "CourtCard.module.css"), "utf8");
  const rule = (name: string) => css.match(new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

  it("lets a name use two lines, then cuts it", () => {
    const body = rule("teamP1");
    expect(body).toMatch(/-webkit-line-clamp:\s*2/);
    expect(body).toMatch(/overflow:\s*hidden/);
    expect(body).not.toMatch(/white-space:\s*nowrap/);
    expect(body).toMatch(/overflow-wrap:\s*anywhere/);
  });
});

describe("CourtCard 'Assign players manually' (TC-71)", () => {
  const empty = (over: Partial<CourtViewModel> = {}) => ({ id: "1", name: "Court 1", state: "available", insufficientPlayers: { eligibleCount: 0, missing: 4 }, onTogglePause() {}, onEdit() {}, ...over }) as CourtViewModel;
  it("is hidden until there are at least 4 players to put on court", () => {
    expect(renderText(<CourtCard court={empty({ canAssign: false })} />)).not.toContain("Assign players manually");
  });
  it("is there once there are 4 players, checked in or not", () => {
    expect(renderText(<CourtCard court={empty({ canAssign: true })} />)).toContain("Assign players manually");
  });
});

describe("CourtCard scoring button (TC-77)", () => {
  const at = (s1: number, s2: number) => running("playing", { match: { ...running("playing").match!, s1, s2 } });
  it("says 'Enter score' before a point is added", () => {
    expect(renderText(<CourtCard court={at(0, 0)} />)).toContain("Enter score");
  });
  it("says 'Continue scoring' once a point has been added", () => {
    const text = renderText(<CourtCard court={at(5, 3)} />);
    expect(text).toContain("Continue scoring");
    expect(text).not.toContain("Enter score");
  });
  it("says 'Save result' when the score is there", () => {
    expect(renderText(<CourtCard court={running("scoreNeeded")} />)).toContain("Save result");
  });
  it("doesn't claim anything about a score this phone doesn't know yet", () => {
    expect(renderText(<CourtCard court={running("playing", { match: { ...running("playing").match!, s1: 4, s2: 2, pointsKnown: false } })} />)).toContain("Enter score");
  });
});
