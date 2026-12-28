// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { SessionStore } from "../../hooks/useSessionStore";
import { copy } from "../../lib/copy";
import { ManageTab } from "./ManageTab";

vi.mock("../AccountPanel", () => ({ AccountPanel: () => null }));

const courts = [
  { id: "1", name: "Court 1", closesAt: "21:00", state: "playing" },
  { id: "2", name: "Court 2", closesAt: "", state: "free" },
  { id: "3", name: "Court 3", closesAt: "", state: "paused" },
];

function props(over: Record<string, unknown> = {}): SessionStore["manage"] {
  return {
    playersCount: 0,
    courtsCount: 3,
    rulesText: "21 points, win by 2, cap 30",
    newPlayerName: "",
    newPlayerLevel: "B",
    onNewPlayerNameChange() {},
    setNewPlayerLevel() {},
    onAddPlayer() {},
    onAddPlayers() {},
    managePlayersVM: [],
    players: [],
    requestA: "",
    requestB: "",
    onRequestAChange() {},
    onRequestBChange() {},
    onAddPartnerRequest() {},
    hasRequestedPairs: false,
    requestedPairsVM: [],
    onAddCourt: vi.fn(),
    onRemoveCourt: vi.fn(),
    planAhead: false,
    onTogglePlanAhead: vi.fn(),
    hardGames: false,
    onToggleHardGames: vi.fn(),
    hardEvery: 2,
    onSetHardEvery: vi.fn(),
    hardNote: "",
    pointsTo: 21,
    onSetPointsTo: vi.fn(),
    courtHours: courts,
    onSetCourtClosesAt: vi.fn(),
    onOpenSetup() {},
    onEndSession() {},
    onResetSession() {},
    resultMode: "score",
    canSetup: true,
    canManageAccess: false,
    shareEnabled: false,
    shareUrl: "",
    sessionPin: "",
    onCopyShareLink() {},
    ...over,
  } as unknown as SessionStore["manage"];
}

function open(over: Record<string, unknown> = {}) {
  render(<ManageTab {...props(over)} />);
  fireEvent.click(screen.getByRole("button", { name: /^Courts and rules/ }));
}

afterEach(cleanup);

describe("Courts and rules: three cards, courts first", () => {
  it("is Courts, then Scoring, then Matchmaking", () => {
    open();
    const text = document.body.textContent ?? "";
    expect(text.indexOf("Courts (3)")).toBeGreaterThan(-1);
    expect(text.indexOf("Courts (3)")).toBeLessThan(text.indexOf("Scoring"));
    expect(text.indexOf("Scoring")).toBeLessThan(text.indexOf("Matchmaking"));
  });

  it("no longer opens with one line that mixes the court count and the scoring rule", () => {
    open();
    expect(document.body.textContent).not.toContain("3 courts · 21 points");
  });
});

describe("Courts card", () => {
  it("lists every court with whether it is playing, free or paused", () => {
    open();
    const card = screen.getByRole("group", { name: "Courts (3)" });
    for (const [name, state] of [["Court 1", "Playing"], ["Court 2", "Available"], ["Court 3", "Paused"]]) {
      const row = within(card).getByText(name).closest("li") as HTMLElement;
      expect(row.textContent).toContain(state);
    }
  });

  it("puts each court's closing time on its own row and saves a change for that court", () => {
    const onSetCourtClosesAt = vi.fn();
    open({ onSetCourtClosesAt });
    const input = screen.getByLabelText(copy.manage.courtCloses("Court 2")) as HTMLInputElement;
    expect((screen.getByLabelText(copy.manage.courtCloses("Court 1")) as HTMLInputElement).value).toBe("21:00");
    fireEvent.change(input, { target: { value: "22:30" } });
    expect(onSetCourtClosesAt).toHaveBeenCalledWith("2", "22:30");
  });

  it("explains closing time the way the app really behaves: nothing new starts, the court pauses", () => {
    open();
    expect(document.body.textContent).toContain("No new match starts in the last 15 minutes");
    expect(document.body.textContent).not.toMatch(/reminder/i);
  });

  it("adds a court, and removes the last one by name", () => {
    const onAddCourt = vi.fn();
    const onRemoveCourt = vi.fn();
    open({ onAddCourt, onRemoveCourt });
    fireEvent.click(screen.getByRole("button", { name: copy.manage.addCourtButton }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Court 3" }));
    expect(onAddCourt).toHaveBeenCalledOnce();
    expect(onRemoveCourt).toHaveBeenCalledOnce();
  });

  it("offers no Remove when only one court is left", () => {
    open({ courtsCount: 1, courtHours: [courts[0]] });
    expect(screen.queryByRole("button", { name: /^Remove Court/ })).toBeNull();
    expect(screen.getByRole("button", { name: copy.manage.addCourtButton })).toBeTruthy();
  });
});

describe("Scoring card", () => {
  it("says how the night is scored and lets the host pick 21 or 30 when points are counted", () => {
    const onSetPointsTo = vi.fn();
    open({ onSetPointsTo });
    expect(document.body.textContent).toContain(copy.manage.scoringMode.score);
    expect(screen.getByRole("button", { name: copy.manage.points(21), pressed: true })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: copy.manage.points(30) }));
    expect(onSetPointsTo).toHaveBeenCalledWith(30);
  });

  it("shows the mode and no points choice when results are winner only or off", () => {
    open({ resultMode: "winner" });
    expect(document.body.textContent).toContain(copy.manage.scoringMode.winner);
    expect(screen.queryByRole("button", { name: copy.manage.points(21) })).toBeNull();
    cleanup();
    open({ resultMode: "none" });
    expect(document.body.textContent).toContain(copy.manage.scoringMode.none);
  });
});

describe("Matchmaking card", () => {
  it("has two switches that call their own handlers", () => {
    const onTogglePlanAhead = vi.fn();
    const onToggleHardGames = vi.fn();
    open({ onTogglePlanAhead, onToggleHardGames, hardGames: true });
    const lock = screen.getByRole("switch", { name: new RegExp(copy.manage.lockPlanned) }) as HTMLInputElement;
    const hard = screen.getByRole("switch", { name: new RegExp(copy.manage.hardMatches) }) as HTMLInputElement;
    expect(lock.checked).toBe(false);
    expect(hard.checked).toBe(true);
    fireEvent.click(lock);
    fireEvent.click(hard);
    expect(onTogglePlanAhead).toHaveBeenCalledOnce();
    expect(onToggleHardGames).toHaveBeenCalledOnce();
  });

  it("keeps the long explanations behind 'How it works', closed until asked for", () => {
    open();
    const more = document.querySelectorAll("details");
    expect(more).toHaveLength(2);
    for (const d of more) {
      expect((d as HTMLDetailsElement).open).toBe(false);
      expect(d.querySelector("summary")?.textContent).toBe(copy.manage.howItWorks);
    }
    expect(more[0].textContent).toContain(copy.manage.lockPlannedHint);
    expect(more[1].textContent).toContain(copy.manage.hardHint);
  });

  it("the one-line summaries are short", () => {
    expect(copy.manage.lockPlannedShort.length).toBeLessThan(70);
    expect(copy.manage.hardShort.length).toBeLessThan(70);
  });

  it("shows 'How often' only while Hard matches is on, and keeps the reason it can't make one", () => {
    open({ hardGames: false });
    expect(screen.queryByRole("button", { name: copy.manage.hardEvery(1) })).toBeNull();
    cleanup();
    open({ hardGames: true, hardNote: "Needs four players." });
    expect(screen.getByRole("button", { name: copy.manage.hardEvery(1) })).toBeTruthy();
    expect(document.body.textContent).toContain("Needs four players.");
  });
});
