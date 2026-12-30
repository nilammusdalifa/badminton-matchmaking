// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SessionStore } from "../../hooks/useSessionStore";
import { copy } from "../../lib/copy";
import { ManageTab } from "./ManageTab";

// The account panel has its own tests; here only where the host panel sits matters.
vi.mock("../AccountPanel", () => ({ AccountPanel: () => null }));

/** Manage is a short menu: render it, open one row, and give back the text of that screen. */
function openRow(row: string, el: ReactElement): string {
  render(el);
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${row}`) }));
  return document.body.textContent ?? "";
}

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
    courtHours: [],
    onSetCourtClosesAt() {},
    onOpenSetup() {},
    onEndSession() {},
    onResetSession() {},
    resultMode: "none",
    canSetup: true,
    shareEnabled: true,
    shareUrl: "https://example.test/s/1",
    sessionPin: "1234",
    onCopyShareLink() {},
    ...overrides,
  } as unknown as SessionStore["manage"];
}

describe("ManageTab", () => {
  it("has a single add-player form, the one under the roster's + Add player", () => {
    const text = openRow("Players", <ManageTab {...props()} />);
    expect(text).not.toContain("Add a walk-in player");
    cleanup();
  });
});

afterEach(cleanup);

describe("ManageTab: how often level rounds happen", () => {
  it("shows the three choices only while Hard matches is on", () => {
    const on = openRow("Courts and rules", <ManageTab {...props({ hardGames: true })} />);
    for (const n of [1, 2, 3] as const) expect(on).toContain(copy.manage.hardEvery(n));
    cleanup();
    const off = openRow("Courts and rules", <ManageTab {...props({ hardGames: false })} />);
    for (const n of [1, 2, 3] as const) expect(off).not.toContain(copy.manage.hardEvery(n));
  });

  it("tapping a choice calls onSetHardEvery with its number, and the chosen one is pressed", () => {
    const onSetHardEvery = vi.fn();
    openRow("Courts and rules", <ManageTab {...props({ hardGames: true, hardEvery: 2, onSetHardEvery })} />);
    expect(screen.getByRole("button", { name: copy.manage.hardEvery(2), pressed: true })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: copy.manage.hardEvery(3) }));
    expect(onSetHardEvery).toHaveBeenCalledTimes(1);
    expect(onSetHardEvery).toHaveBeenCalledWith(3);
  });
});

describe("ManageTab: pair by form", () => {
  afterEach(cleanup);

  it("has no switch for it any more: pairing by form is always on", () => {
    render(<ManageTab {...props()} />);
    expect(screen.queryByRole("checkbox", { name: /pair by form/i })).toBeNull();
    expect(screen.queryByText(/pair by form/i)).toBeNull();
  });
});

describe("ManageTab: Share and host screen", () => {
  afterEach(cleanup);
  describe("Share and host", () => {
    const signedOut = { role: null, canManage: true, signedIn: false, cohostJoined: null, pin: null, waitingForSession: false, onRemoveCohost() {}, onChangePin() {} };
    const owner = { ...signedOut, role: "owner", signedIn: true, cohostJoined: false, pin: "654321" };
    const library = (access: object) =>
      ({
        access,
        picker: { total: 0, chips: [] },
        regulars: { rows: [] },
        past: { rows: [] },
        deleted: { count: 0 },
        account: {},
        backup: { pending: null, save() {}, chooseFile() {} },
      }) as never;
    const withAccess = (access: object, over: Partial<SessionStore["manage"]> = {}) =>
      openRow("Share and host", <ManageTab {...props({ canManageAccess: true, ...over })} library={library(access)} />);

    it("is one panel: the link, tonight's PIN and the permanent host, with no 'add a host' line that contradicts the PIN", () => {
      const text = withAccess(signedOut);
      expect(text.match(/Share and host/g)).toHaveLength(1);
      expect(text).toContain("Host for tonight");
      expect(text).toContain("PIN: 1234");
      expect(text).toContain("Sign in to add a permanent host");
      expect(text).not.toContain("Sign in to add a host");
      expect(text).not.toContain("Live sharing");
      const at = (x: string) => text.indexOf(x);
      expect(at("Share live link")).toBeLessThan(at("Host for tonight"));
      expect(at("Host for tonight")).toBeLessThan(at("Sign in to add a permanent host"));
    });

    it("a signed-in owner sees the permanent host's PIN in the same panel, and no tonight's PIN (the group's PIN is the one)", () => {
      const text = withAccess(owner, { sessionPin: "" });
      expect(text).toContain("Permanent host");
      expect(text).toContain("654321");
      expect(text).not.toContain("Host for tonight");
      expect(text.indexOf("Share and host")).toBeLessThan(text.indexOf("Permanent host"));
    });

    it("a host who joined sees that they are the host, in the same panel", () => {
      const text = withAccess({ ...signedOut, role: "cohost", canManage: false }, { canManageAccess: false, sessionPin: "" });
      expect(text).toContain("You're the host");
      expect(text.match(/Share and host/g)).toHaveLength(1);
    });
  });
});
