// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SessionTab } from "./SessionTab";

// QA TC-71: a Session tab with nobody added shows one main button, "Add players".
function props(overrides: Record<string, unknown> = {}) {
  return {
    playersCount: 0, courtsCount: 2, playingCount: 0, readyWaitingCount: 0, pausedCount: 0, expectedCount: 0, hasExpected: false, onCheckInAll() {},
    courtsVM: [], queueVM: [], plannedIds: [], waitingVM: [], waitingCount: 0, hasNotInRotation: false, notInRotationVM: [], recentResultsVM: [],
    sessionHealth: { hasWarning: false }, gamesPlayedVM: { average: 0, behind: 0, rows: [] }, fewPlayersHint: null, scheduleOver: false, scheduleEndLabel: "",
    playerOptions: [], tierChecks: [], scoresToAdd: [], rankings: [], onAddPlayers() {}, ...overrides,
  } as unknown as React.ComponentProps<typeof SessionTab>;
}
afterEach(cleanup);

describe("Session tab with no players (TC-71)", () => {
  it("shows one main 'Add players' button that asks to open Manage > Players with the form open", () => {
    const onAddPlayers = vi.fn();
    render(<SessionTab {...props({ onAddPlayers })} />);
    const btns = screen.getAllByRole("button", { name: "Add players" });
    expect(btns).toHaveLength(1);
    expect(btns[0].className).toContain("sm-btn-primary");
    fireEvent.click(btns[0]);
    expect(onAddPlayers).toHaveBeenCalledTimes(1);
  });

  it("people watching never see it", () => {
    render(<SessionTab {...props()} readOnly />);
    expect(screen.queryByRole("button", { name: "Add players" })).toBeNull();
  });

  it("once someone is added the button goes away", () => {
    render(<SessionTab {...props({ playersCount: 3, expectedCount: 3, hasExpected: true })} />);
    expect(screen.queryByRole("button", { name: "Add players" })).toBeNull();
  });
});
