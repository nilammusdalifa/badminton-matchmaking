// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SessionStore } from "../../hooks/useSessionStore";
import { SetupWizardModal } from "./SetupWizardModal";

afterEach(cleanup);

const props = (over: Partial<SessionStore["setup"]> = {}) =>
  ({
    open: true, step: 1, stepLabel: 2, progressWidth: "50%", name: "", schedule: "", onNameChange() {}, onScheduleChange() {}, reviewName: "", reviewSchedule: "",
    reviewConsequence: "", reviewHasHistory: false, canBack: true, isLast: false, close() {}, next() {}, back() {}, finish() {}, playersCount: 0, courtsCount: 2,
    newPlayerName: "", newPlayerLevel: "B", onNewPlayerNameChange() {}, setNewPlayerLevel() {}, onAddPlayer() {}, onAddPlayers() {}, rosterPlayers: [],
    onSavePlayer: () => true, onRemovePlayer() {}, lastSessionCount: 6, onSameAsLast() {}, onAddCourt() {}, onRemoveCourt() {}, courtHours: [], onSetCourtClosesAt() {},
    resultMode: "score", onSetResultMode() {}, pointsTo: 21, onSetPointsTo() {},
    ...over,
  }) as unknown as SessionStore["setup"];

describe("New session, players step", () => {
  it("offers 'Same as last session' with the number of players, and runs it when tapped", () => {
    const onSameAsLast = vi.fn();
    render(<SetupWizardModal {...props({ onSameAsLast })} />);
    fireEvent.click(screen.getByRole("button", { name: "Same as last session (6 players)" }));
    expect(onSameAsLast).toHaveBeenCalledTimes(1);
  });

  it("is not offered when there was no last session", () => {
    render(<SetupWizardModal {...props({ lastSessionCount: 0 })} />);
    expect(screen.queryByRole("button", { name: /Same as last session/ })).toBeNull();
  });
});

describe("New session, last step (TC-69)", () => {
  it("shows the on-court warning when matches are still running", () => {
    render(<SetupWizardModal {...props({ step: 3, isLast: true, reviewInProgress: 2, reviewInProgressNote: "2 matches still on court. Starting now cancels them with no score.", reviewHasHistory: true, reviewConsequence: "Starts fresh." })} />);
    expect(screen.getByText(/2 matches still on court/)).toBeTruthy();
  });
  it("shows no warning when none are running", () => {
    render(<SetupWizardModal {...props({ step: 3, isLast: true, reviewInProgress: 0, reviewInProgressNote: "" })} />);
    expect(screen.queryByText(/still on court/)).toBeNull();
  });
});
