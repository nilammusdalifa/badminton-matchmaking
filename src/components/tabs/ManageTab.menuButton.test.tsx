// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SessionStore } from "../../hooks/useSessionStore";
import { ManageTab } from "./ManageTab";

// QA TC-73: tapping Manage at the bottom, while inside a Manage page, goes back to the Manage list.
const row = (id: string, name: string) => ({
  id, name, level: "B", tierText: "B", isHost: false, inRankings: true, statusTone: "default", statusLabel: "In queue", gamesLabel: "0 games", actions: [], onSave: () => true,
});
const base = {
  playersCount: 2, courtsCount: 2, newPlayerName: "", newPlayerLevel: "B", onNewPlayerNameChange() {}, setNewPlayerLevel() {}, onAddPlayer() {}, onAddPlayers() {},
  managePlayersVM: [row("1", "Ana"), row("2", "Budi")], players: [], requestA: "", requestB: "", onRequestAChange() {}, onRequestBChange() {}, onAddPartnerRequest() {},
  hasRequestedPairs: false, requestedPairsVM: [], onAddCourt() {}, onRemoveCourt() {}, planAhead: false, onTogglePlanAhead() {}, hardGames: false, onToggleHardGames() {},
  hardEvery: 2, onSetHardEvery() {}, courtHours: [], onSetCourtClosesAt() {}, onOpenSetup() {}, onEndSession() {}, onResetSession() {}, resultMode: "none", canSetup: true,
  shareEnabled: false, shareUrl: "", sessionPin: "123456", onCopyShareLink() {}, intent: null, onIntentHandled() {},
};
const props = (over: Record<string, unknown> = {}) => ({ ...base, ...over }) as unknown as SessionStore["manage"];
afterEach(cleanup);

const openPlayers = () => fireEvent.click(screen.getByRole("button", { name: /Players/ }));
const tapManage = (rerender: (ui: React.ReactElement) => void, onIntentHandled = vi.fn()) => rerender(<ManageTab {...props({ intent: "menu", onIntentHandled })} />);

describe("Manage button while inside a Manage page (TC-73)", () => {
  it("goes back to the Manage list", () => {
    const { rerender } = render(<ManageTab {...props()} />);
    openPlayers();
    expect(screen.getByRole("heading", { name: /Roster/ })).toBeTruthy();
    const handled = vi.fn();
    tapManage(rerender, handled);
    expect(screen.getByRole("heading", { name: "Manage" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /Roster/ })).toBeNull();
    expect(handled).toHaveBeenCalled();
  });

  it("on the list already, nothing happens and nothing is asked", () => {
    const { rerender } = render(<ManageTab {...props()} />);
    tapManage(rerender);
    expect(screen.getByRole("heading", { name: "Manage" })).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("an edit form opened but not changed is left at once", () => {
    const { rerender } = render(<ManageTab {...props()} />);
    openPlayers();
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    tapManage(rerender);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "Manage" })).toBeTruthy();
  });

  it("an edit form with unsaved changes asks first; Keep editing stays, Leave goes", () => {
    const { rerender } = render(<ManageTab {...props()} />);
    openPlayers();
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    fireEvent.change(screen.getByRole("textbox", { name: /Name for Ana/ }), { target: { value: "Anya" } });
    tapManage(rerender);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(screen.getByText("Leave without saving?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect((screen.getByRole("textbox", { name: /Name for Ana/ }) as HTMLInputElement).value).toBe("Anya");
    tapManage(rerender);
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    expect(screen.getByRole("heading", { name: "Manage" })).toBeTruthy();
  });

  it("the Back button on a page asks the same way", () => {
    render(<ManageTab {...props()} />);
    openPlayers();
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    fireEvent.change(screen.getByRole("textbox", { name: /Name for Ana/ }), { target: { value: "Anya" } });
    fireEvent.click(screen.getByRole("button", { name: /Back to Manage/ }));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });
});
