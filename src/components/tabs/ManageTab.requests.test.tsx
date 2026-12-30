// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SessionStore } from "../../hooks/useSessionStore";
import { ManageTab } from "./ManageTab";

// QA TC-75: the partner request pickers say "First player" and "Second player".
const props = {
  playersCount: 4, courtsCount: 1, newPlayerName: "", newPlayerLevel: "B", onNewPlayerNameChange() {}, setNewPlayerLevel() {}, onAddPlayer() {}, onAddPlayers() {},
  managePlayersVM: [], players: [{ id: "a", name: "Ana", status: "ready" }, { id: "b", name: "Budi", status: "ready" }], requestA: "", requestB: "", onRequestAChange() {}, onRequestBChange() {},
  onAddPartnerRequest() {}, hasRequestedPairs: false, requestedPairsVM: [], onAddCourt() {}, onRemoveCourt() {}, planAhead: false, onTogglePlanAhead() {}, hardGames: false,
  onToggleHardGames() {}, hardEvery: 2, onSetHardEvery() {}, courtHours: [], onSetCourtClosesAt() {}, onOpenSetup() {}, onEndSession() {}, onResetSession() {}, resultMode: "none",
  canSetup: true, shareEnabled: false, shareUrl: "", sessionPin: "123456", onCopyShareLink() {}, intent: null, onIntentHandled() {},
} as unknown as SessionStore["manage"];
afterEach(cleanup);

describe("Partner requests (TC-75)", () => {
  it("the two pickers are 'First player' and 'Second player'", () => {
    render(<ManageTab {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /Partner requests/ }));
    expect(screen.getByRole("combobox", { name: "First player" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Second player" })).toBeTruthy();
    expect(screen.queryByText("Player A")).toBeNull();
    expect(screen.queryByText("Player B")).toBeNull();
  });
});
