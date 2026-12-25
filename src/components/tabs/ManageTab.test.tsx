// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SessionStore } from "../../hooks/useSessionStore";
import { copy } from "../../lib/copy";
import { renderText } from "../../test/renderText";
import { ManageTab } from "./ManageTab";

function props(overrides: Partial<SessionStore["manage"]> = {}): SessionStore["manage"] {
  const player = (id: string, name: string) => ({
    id,
    name,
    level: "B",
    tierText: "B",
    isHost: false,
    inRankings: true,
    statusTone: "ready",
    statusLabel: "Ready",
    gamesLabel: "0 games",
    actions: [],
    onSave: () => true,
  });
  return {
    playersCount: 2,
    courtsCount: 1,
    newPlayerName: "",
    newPlayerLevel: "B",
    onNewPlayerNameChange() {},
    setNewPlayerLevel() {},
    onAddPlayer() {},
    onAddPlayers() {},
    managePlayersVM: [player("1", "Ana"), player("2", "Budi")],
    players: [],
    requestA: "",
    requestB: "",
    onRequestAChange() {},
    onRequestBChange() {},
    onAddPartnerRequest() {},
    hasRequestedPairs: false,
    requestedPairsVM: [],
    onAddCourt() {},
    onRemoveCourt() {},
    planAhead: false,
    onTogglePlanAhead() {},
    hardGames: false,
    onToggleHardGames() {},
    hardEvery: 2,
    onSetHardEvery() {},
    pairByForm: true,
    onTogglePairByForm() {},
    courtHours: [],
    onSetCourtClosesAt() {},
    onOpenSetup() {},
    onEndSession() {},
    onResetSession() {},
    resultMode: "none",
    isOwner: true,
    shareEnabled: true,
    shareUrl: "https://example.test/s/1",
    sessionPin: "1234",
    onCopyShareLink() {},
    ...overrides,
  } as unknown as SessionStore["manage"];
}

describe("ManageTab", () => {
  it("puts the roster first, sharing next, the danger zone last", () => {
    const text = renderText(<ManageTab {...props()} />);
    const at = (s: string) => text.indexOf(s);
    expect(at("Roster (2)")).toBeGreaterThan(-1);
    expect(at("Roster (2)")).toBeLessThan(at("Live sharing"));
    expect(at("Live sharing")).toBeLessThan(at("Partner requests"));
    expect(at("Partner requests")).toBeLessThan(at("Courts"));
    expect(at("Courts")).toBeLessThan(at("End & see results"));
    expect(at("End & see results")).toBeLessThan(at("Erase results & restart"));
  });

  it("has a single add-player form, the one under the roster's + Add player", () => {
    const text = renderText(<ManageTab {...props()} />);
    expect(text).not.toContain("Add a walk-in player");
  });
});

afterEach(cleanup);

describe("ManageTab: how often level rounds happen", () => {
  it("shows the three choices only while Hard matches is on", () => {
    const on = renderText(<ManageTab {...props({ hardGames: true })} />);
    for (const n of [1, 2, 3] as const) expect(on).toContain(copy.manage.hardEvery(n));
    const off = renderText(<ManageTab {...props({ hardGames: false })} />);
    for (const n of [1, 2, 3] as const) expect(off).not.toContain(copy.manage.hardEvery(n));
  });

  it("tapping a choice calls onSetHardEvery with its number, and the chosen one is pressed", () => {
    const onSetHardEvery = vi.fn();
    render(<ManageTab {...props({ hardGames: true, hardEvery: 2, onSetHardEvery })} />);
    expect(screen.getByRole("button", { name: copy.manage.hardEvery(2), pressed: true })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: copy.manage.hardEvery(3) }));
    expect(onSetHardEvery).toHaveBeenCalledTimes(1);
    expect(onSetHardEvery).toHaveBeenCalledWith(3);
  });
});

describe("ManageTab: pair by form", () => {
  afterEach(cleanup);

  it("shows the switch, reflects the setting and calls the toggle", () => {
    const onTogglePairByForm = vi.fn();
    render(<ManageTab {...props({ pairByForm: true, onTogglePairByForm })} />);
    const box = screen.getByRole("checkbox", { name: new RegExp(copy.manage.pairByForm) }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    expect(onTogglePairByForm).toHaveBeenCalledTimes(1);
    cleanup();
    render(<ManageTab {...props({ pairByForm: false })} />);
    expect((screen.getByRole("checkbox", { name: new RegExp(copy.manage.pairByForm) }) as HTMLInputElement).checked).toBe(false);
  });
});

describe("ManageTab on a phone (audit 2026-12-25, QA TC-37)", () => {
  afterEach(cleanup);
  it("a button at the top takes you to Partner requests without scrolling past the roster", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(<ManageTab {...props({ isOwner: true })} />);
    // above the roster
    const text = renderText(<ManageTab {...props({ isOwner: true })} />);
    expect(text.indexOf(copy.manage.jumpToRequests)).toBeGreaterThan(-1);
    expect(text.indexOf(copy.manage.jumpToRequests)).toBeLessThan(text.indexOf(copy.manage.roster(2)));
    fireEvent.click(screen.getByRole("button", { name: copy.manage.jumpToRequests }));
    expect(scrollIntoView).toHaveBeenCalled();
    // and it goes to the panel
    expect(document.getElementById("partner-requests")?.textContent).toContain(copy.manage.partnerRequests);
  });
});
