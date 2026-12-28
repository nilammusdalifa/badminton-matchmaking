// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { SessionStore } from "../../hooks/useSessionStore";
import { copy } from "../../lib/copy";
import { ManageTab } from "./ManageTab";

vi.mock("../AccountPanel", () => ({ AccountPanel: () => <div>account panel</div> }));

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

function props(overrides: Partial<SessionStore["manage"]> = {}): SessionStore["manage"] {
  return {
    playersCount: 3,
    courtsCount: 2,
    rulesText: "21 points, win by 2, cap 30",
    newPlayerName: "",
    newPlayerLevel: "B",
    onNewPlayerNameChange() {},
    setNewPlayerLevel() {},
    onAddPlayer() {},
    onAddPlayers() {},
    managePlayersVM: [player("1", "Ana"), player("2", "Budi"), player("3", "Citra")],
    players: [
      { id: "1", name: "Ana", status: "ready" },
      { id: "2", name: "Budi", status: "ready" },
      { id: "3", name: "Citra", status: "expected" },
    ],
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
    courtHours: [],
    onSetCourtClosesAt() {},
    onOpenSetup: vi.fn(),
    onEndSession: vi.fn(),
    onResetSession: vi.fn(),
    resultMode: "none",
    canSetup: true,
    canManageAccess: true,
    shareEnabled: true,
    shareUrl: "https://example.test/s/1",
    sessionPin: "1234",
    onCopyShareLink() {},
    ...overrides,
  } as unknown as SessionStore["manage"];
}

const library = {
  access: { role: null, canManage: true, signedIn: false, cohostJoined: null, pin: null, waitingForSession: false, onRemoveCohost() {}, onChangePin() {} },
  picker: { total: 0, chips: [] },
  regulars: { rows: [{}, {}] },
  past: { rows: [{}, {}, {}] },
  deleted: { count: 4, regulars: [], sessions: [] },
  account: {},
  backup: { pending: null, save() {}, chooseFile() {} },
} as never;

const renderManage = (over: Partial<SessionStore["manage"]> = {}, withLibrary = true) =>
  render(<ManageTab {...props(over)} library={withLibrary ? library : undefined} />);

const menuRow = (name: RegExp | string) => screen.getByRole("button", { name: typeof name === "string" ? new RegExp(`^${name}`) : name });

afterEach(cleanup);

describe("Manage as a short menu (F9)", () => {
  it("lists Tonight, then Your group, then the end-of-night buttons, and nothing else", () => {
    renderManage();
    const text = document.body.textContent ?? "";
    const order = ["Tonight", "Players", "Partner requests", "Courts and rules", "Share and host", "Your group", "Regulars", "Past sessions", "Account and backup", "End & see results"];
    let last = -1;
    for (const label of order) {
      const at = text.indexOf(label, last + 1);
      expect(at, label).toBeGreaterThan(last);
      last = at;
    }
  });

  it("no longer shows the roster, the add form or the two shortcut buttons on the menu itself", () => {
    renderManage();
    expect(screen.queryByText(copy.manage.roster(3))).toBeNull();
    expect(screen.queryByRole("button", { name: copy.manage.addPlayerOpen })).toBeNull();
    expect(screen.queryByRole("button", { name: "Pair two players" })).toBeNull();
    expect(screen.queryByRole("button", { name: copy.manage.copyLink })).toBeNull();
    expect(screen.queryByText("Ana")).toBeNull();
  });

  it("each row has one line saying what is inside", () => {
    renderManage({ requestedPairsVM: [{ label: "A + B", status: "x", waiting: false, onRemove() {} }], hasRequestedPairs: true } as never);
    expect(menuRow("Players").textContent).toContain("3 players");
    expect(menuRow("Players").textContent).toContain("1 not here yet");
    expect(menuRow("Partner requests").textContent).toContain("1 pair");
    expect(menuRow("Courts and rules").textContent).toContain("2 courts");
    expect(menuRow("Regulars").textContent).toContain("2 people");
    expect(menuRow("Past sessions").textContent).toContain("3 saved");
  });

  it("opens a row on its own screen with a Back button that returns to the menu", () => {
    renderManage();
    fireEvent.click(menuRow("Partner requests"));
    expect(screen.getByRole("heading", { level: 1, name: "Partner requests" })).toBeTruthy();
    expect(screen.queryByText("Courts and rules")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Back to Manage/ }));
    expect(menuRow("Courts and rules")).toBeTruthy();
  });

  it("keeps adding a walk-in to three taps: Manage tab, Players, + Add player", () => {
    // The Manage tab itself is tap 1. Here: tap 2 opens Players, tap 3 opens the add form.
    renderManage();
    fireEvent.click(menuRow("Players"));
    fireEvent.click(screen.getByRole("button", { name: copy.manage.addPlayerOpen }));
    const form = document.getElementById("roster-add") as HTMLElement;
    expect(within(form).getByRole("textbox", { name: copy.manage.playerName })).toBeTruthy();
  });

  it("Courts and rules, Share and host and Account and backup each open their own screen", () => {
    renderManage();
    fireEvent.click(menuRow("Courts and rules"));
    expect(screen.getByRole("button", { name: copy.manage.addCourtButton })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Back to Manage/ }));
    fireEvent.click(menuRow("Share and host"));
    expect(screen.getByRole("button", { name: copy.manage.copyLink })).toBeTruthy();
    expect(screen.getByText("PIN: 1234")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Back to Manage/ }));
    fireEvent.click(menuRow("Account and backup"));
    expect(screen.getByText("account panel")).toBeTruthy();
    expect(screen.getByRole("button", { name: copy.library.saveBackup })).toBeTruthy();
  });

  it("Recently deleted is reached from Past sessions, and Back goes one step at a time", () => {
    renderManage();
    expect(screen.queryByRole("button", { name: /Recently deleted/ })).toBeNull();
    fireEvent.click(menuRow("Past sessions"));
    fireEvent.click(screen.getByRole("button", { name: copy.deleted.openCount(4) }));
    expect(screen.getByRole("heading", { level: 1, name: copy.deleted.title })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(copy.deleted.back) }));
    expect(screen.getByRole("heading", { level: 1, name: copy.past.open })).toBeTruthy();
  });

  it("the end-of-night buttons stay on the menu and call the same actions", () => {
    const onEndSession = vi.fn();
    const onOpenSetup = vi.fn();
    const onResetSession = vi.fn();
    renderManage({ onEndSession, onOpenSetup, onResetSession });
    fireEvent.click(screen.getByRole("button", { name: copy.manage.endAndSee }));
    fireEvent.click(screen.getByRole("button", { name: copy.manage.newSession }));
    fireEvent.click(screen.getByRole("button", { name: copy.manage.eraseAndRestart }));
    expect(onEndSession).toHaveBeenCalledOnce();
    expect(onOpenSetup).toHaveBeenCalledOnce();
    expect(onResetSession).toHaveBeenCalledOnce();
  });

  it("a helper who cannot set up sees only Players, Partner requests and what they may use", () => {
    renderManage({ canSetup: false, canManageAccess: false, shareEnabled: false }, false);
    expect(menuRow("Players")).toBeTruthy();
    expect(menuRow("Partner requests")).toBeTruthy();
    for (const hidden of ["Courts and rules", "Share and host", "Regulars", "Past sessions", "Account and backup", "End & see results"]) {
      expect(screen.queryByRole("button", { name: new RegExp(hidden) }), hidden).toBeNull();
    }
  });

  it("shows the waiting pairs as a count badge on Partner requests", () => {
    renderManage({
      hasRequestedPairs: true,
      requestedPairsVM: [
        { label: "A + B", status: "waits", waiting: true, onRemove() {} },
        { label: "C + D", status: "waits", waiting: true, onRemove() {} },
      ],
    } as never);
    expect(menuRow("Partner requests").textContent).toContain("2");
  });

  it("every menu row has an icon, drawn for decoration only so a screen reader still reads just the words", () => {
    renderManage();
    for (const row of ["Players", "Partner requests", "Courts and rules", "Regulars", "Past sessions", "Account and backup"]) {
      const icon = menuRow(row).querySelector("svg");
      expect(icon, row).not.toBeNull();
      expect(icon?.closest('[aria-hidden="true"]'), row).not.toBeNull();
    }
  });

  it("the Share and host row has its icon too, when sharing is on", () => {
    renderManage({ shareEnabled: true });
    expect(menuRow("Share and host").querySelector("svg")).not.toBeNull();
  });
});
