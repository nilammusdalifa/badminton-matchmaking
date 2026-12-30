// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { SessionStore } from "../../hooks/useSessionStore";
import { ManageTab } from "./ManageTab";

// QA TC-71: "Add players" on the Session tab lands in Manage > Players with the add form open.
const base = {
  playersCount: 0, courtsCount: 2, newPlayerName: "", newPlayerLevel: "B", onNewPlayerNameChange() {}, setNewPlayerLevel() {}, onAddPlayer() {}, onAddPlayers() {},
  managePlayersVM: [], players: [], requestA: "", requestB: "", onRequestAChange() {}, onRequestBChange() {}, onAddPartnerRequest() {}, hasRequestedPairs: false,
  requestedPairsVM: [], onAddCourt() {}, onRemoveCourt() {}, planAhead: false, onTogglePlanAhead() {}, hardGames: false, onToggleHardGames() {}, hardEvery: 2,
  onSetHardEvery() {}, courtHours: [], onSetCourtClosesAt() {}, onOpenSetup() {}, onEndSession() {}, onResetSession() {}, resultMode: "none", canSetup: true,
  shareEnabled: false, shareUrl: "", sessionPin: "123456", onCopyShareLink() {},
};
const props = (over: Record<string, unknown> = {}) => ({ ...base, ...over }) as unknown as SessionStore["manage"];
afterEach(cleanup);

describe("Manage opened from 'Add players' (TC-71)", () => {
  it("opens the Players screen with the add form open, and says the request is handled", () => {
    const onIntentHandled = vi.fn();
    render(<ManageTab {...props({ intent: "addPlayers", onIntentHandled })} />);
    expect(screen.getByRole("heading", { name: /Roster/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Done" }).getAttribute("aria-expanded")).toBe("true");
    expect(onIntentHandled).toHaveBeenCalled();
  });

  it("with no request it opens on the menu as before", () => {
    render(<ManageTab {...props({ intent: null, onIntentHandled() {} })} />);
    expect(screen.queryByRole("heading", { name: /Roster/ })).toBeNull();
    expect(screen.getByRole("heading", { name: "Manage" })).toBeTruthy();
  });
});
