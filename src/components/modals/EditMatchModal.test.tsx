// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SessionStore } from "../../hooks/useSessionStore";
import { copy } from "../../lib/copy";
import { renderText } from "../../test/renderText";
import { EditMatchModal } from "./EditMatchModal";

const tiers: Record<string, string> = { ana: "A", bayu: "B", citra: "C", dewi: "B", eko: "A?" };
const people = ["ana", "bayu", "citra", "dewi", "eko"].map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1), tier: tiers[id] }));

function props(warnings: string[] = [], over: Partial<SessionStore["editMatch"]> = {}): SessionStore["editMatch"] {
  const noop = () => {};
  return {
    open: true,
    title: "Edit match – Court 1",
    confirmLabel: "Start this match",
    courtLabel: "1",
    editablePlayers: people,
    t1A: "",
    t1B: "",
    t2A: "",
    t2B: "",
    onPickPlayer: noop,
    onClearSlot: noop,
    onStart: noop,
    onAutoFill: noop,
    close: noop,
    warnings,
    teamNote: null,
    endsRunningNote: null,
    finishingLabel: null,
    showAutoFill: true,
    plannedChoices: [],
    ...over,
  };
}

afterEach(cleanup);

describe("EditMatchModal warnings", () => {
  it("shows each warning under the title", () => {
    const el = <EditMatchModal {...props(["Rifaldi would play 3 in a row", "Teams 5 v 3 on tiers (even split: 4 v 4)"])} />;
    const text = renderText(el);
    expect(text).toContain(copy.editMatch.warnTitle);
    expect(text).toContain("Rifaldi would play 3 in a row");
    expect(text).toContain("Teams 5 v 3 on tiers (even split: 4 v 4)");
    render(el);
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("shows nothing when there are no warnings", () => {
    const el = <EditMatchModal {...props([])} />;
    expect(renderText(el)).not.toContain(copy.editMatch.warnTitle);
    render(el);
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("EditMatchModal tap picker", () => {
  const slotName = (team: "Team A" | "Team B", n: 1 | 2) => `${team}, player ${n}`;

  it("shows four labelled slots and the names to tap", () => {
    render(<EditMatchModal {...props()} />);
    for (const [team, n] of [["Team A", 1], ["Team A", 2], ["Team B", 1], ["Team B", 2]] as const) {
      expect(screen.getByRole("button", { name: slotName(team, n) })).toBeTruthy();
    }
    for (const p of people) expect(screen.getByRole("button", { name: new RegExp("^" + p.name + "\\b") })).toBeTruthy();
  });

  it("a placed name shows as selected and fills its slot", () => {
    render(<EditMatchModal {...props([], { t1A: "ana" })} />);
    expect(screen.getByRole("button", { name: /^Ana\b/, pressed: true })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Bayu\b/, pressed: false })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Team A, player 1: Ana, tier A, tap to clear" }).textContent).toBe("Ana A");
  });

  it("an empty slot invites a pick", () => {
    render(<EditMatchModal {...props()} />);
    expect(screen.getByRole("button", { name: slotName("Team B", 2) }).textContent).toBe(copy.editMatch.choose);
  });

  it("tapping a name picks it; tapping a filled slot clears it", () => {
    const onPickPlayer = vi.fn();
    const onClearSlot = vi.fn();
    render(<EditMatchModal {...props([], { t1A: "ana", onPickPlayer, onClearSlot })} />);
    fireEvent.click(screen.getByRole("button", { name: /^Citra\b/ }));
    expect(onPickPlayer).toHaveBeenCalledTimes(1);
    expect(onPickPlayer).toHaveBeenCalledWith("citra");
    fireEvent.click(screen.getByRole("button", { name: "Team A, player 1: Ana, tier A, tap to clear" }));
    expect(onClearSlot).toHaveBeenCalledWith("t1A");
  });
});

describe("EditMatchModal as Next match", () => {
  it("says what starting does and groups the finishing four after the others", () => {
    const options = [...people, { id: "xena", name: "Xena", tier: "B", finishing: true }];
    const text = renderText(
      <EditMatchModal {...props([], { editablePlayers: options, endsRunningNote: "Court 1 is still playing. Starting this match ends it; add its score later.", finishingLabel: "Finishing on Court 1" })} />,
    );
    expect(text).toContain("Court 1 is still playing. Starting this match ends it; add its score later.");
    expect(text).toContain("Finishing on Court 1");
    expect(text.indexOf("Xena")).toBeGreaterThan(text.indexOf("Eko"));
    expect(text.indexOf("Xena")).toBeGreaterThan(text.indexOf("Finishing on Court 1"));
  });

  it("hides Auto-fill when asked", () => {
    expect(renderText(<EditMatchModal {...props()} />)).toContain(copy.editMatch.autoFill);
    expect(renderText(<EditMatchModal {...props([], { showAutoFill: false })} />)).not.toContain(copy.editMatch.autoFill);
  });
});

describe("EditMatchModal planned matches", () => {
  const choice = (over: Partial<SessionStore["editMatch"]["plannedChoices"][number]> = {}) => ({
    index: 0,
    kind: "hard" as const,
    names: "Ana & Bayu vs Citra & Dewi",
    team1: ["ana", "bayu"] as [string, string],
    team2: ["citra", "dewi"] as [string, string],
    disabled: false,
    onUse() {},
    ...over,
  });

  it("lists the planned matches under a title, tags them, and dims a busy one", () => {
    render(<EditMatchModal {...props([], { plannedChoices: [choice(), choice({ index: 1, kind: "lower", names: "Eko & Fani vs Gita & Hadi", disabled: true })] })} />);
    expect(screen.getByText(copy.editMatch.plannedTitle)).toBeTruthy();
    const hard = screen.getByRole("button", { name: /Ana & Bayu vs Citra & Dewi/ });
    expect(hard.textContent).toContain(copy.editMatch.plannedKind("hard"));
    expect((hard as HTMLButtonElement).disabled).toBe(false);
    const lower = screen.getByRole("button", { name: /Eko & Fani vs Gita & Hadi/ });
    expect(lower.textContent).toContain(copy.editMatch.plannedKind("lower"));
    expect((lower as HTMLButtonElement).disabled).toBe(true);
    expect(lower.textContent).toContain(copy.editMatch.plannedBusy);
  });

  it("tapping one calls its onUse", () => {
    const onUse = vi.fn();
    render(<EditMatchModal {...props([], { plannedChoices: [choice({ onUse })] })} />);
    fireEvent.click(screen.getByRole("button", { name: /Ana & Bayu vs Citra & Dewi/ }));
    expect(onUse).toHaveBeenCalledTimes(1);
  });

  it("shows no section when nothing is planned", () => {
    render(<EditMatchModal {...props()} />);
    expect(screen.queryByText(copy.editMatch.plannedTitle)).toBeNull();
  });
});

describe("EditMatchModal, players who are still playing", () => {
  const withBusy = props([], {
    editablePlayers: [...people, { id: "fajar", name: "Fajar", tier: "C", busy: "Playing on Court 2" }, { id: "gita", name: "Gita", tier: "A?", busy: "In the match before" }],
  });

  it("lists them under 'Still playing', each disabled with its reason, apart from the players who can be picked", () => {
    render(<EditMatchModal {...withBusy} />);
    expect(screen.getByText(copy.editMatch.stillPlaying)).toBeTruthy();
    const fajar = screen.getByRole("button", { name: /Fajar/ }) as HTMLButtonElement;
    expect(fajar.disabled).toBe(true);
    expect(fajar.textContent).toContain("Playing on Court 2");
    expect((screen.getByRole("button", { name: /Gita/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /^Ana\b/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("tapping one does nothing", () => {
    const onPickPlayer = vi.fn();
    render(<EditMatchModal {...{ ...withBusy, onPickPlayer }} />);
    fireEvent.click(screen.getByRole("button", { name: /Fajar/ }));
    expect(onPickPlayer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /^Ana\b/ }));
    expect(onPickPlayer).toHaveBeenCalledWith("ana");
  });

  it("shows no 'Still playing' heading when everyone can be picked", () => {
    expect(renderText(<EditMatchModal {...props()} />)).not.toContain(copy.editMatch.stillPlaying);
  });
});


describe("EditMatchModal shows tiers (TC-62)", () => {
  it("each name on the list has its tier next to it, 'A?' while it is a guess", () => {
    render(<EditMatchModal {...props()} />);
    expect(screen.getByRole("button", { name: "Ana A" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Eko A?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bayu B" })).toBeTruthy();
  });

  it("a filled place shows the player's tier next to the name", () => {
    render(<EditMatchModal {...props([], { t1A: "ana", t2B: "eko" })} />);
    const a = screen.getByRole("button", { name: /^Team A, player 1: Ana/ });
    expect(a.textContent).toContain("Ana");
    expect(a.textContent).toContain("A");
    expect(screen.getByRole("button", { name: /^Team B, player 2: Eko/ }).textContent).toContain("A?");
  });

  it("a player who is still playing keeps its tier too", () => {
    render(<EditMatchModal {...props([], { editablePlayers: [...people, { id: "fajar", name: "Fajar", tier: "C", busy: "Playing on Court 2" }] })} />);
    expect((screen.getByRole("button", { name: /Fajar/ }) as HTMLButtonElement).textContent).toContain("C");
  });

  it("under the teams, both sides' tiers and whether they are balanced, in the court card's words", () => {
    render(<EditMatchModal {...props([], { t1A: "ana", t1B: "citra", t2A: "bayu", t2B: "dewi", teamNote: copy.reason.balanced("", "A+C", "B+B") })} />);
    expect(screen.getByText("Teams balanced by tier (A+C vs B+B)")).toBeTruthy();
  });

  it("an uneven match says so under the teams", () => {
    render(<EditMatchModal {...props([], { teamNote: copy.reason.uneven("", "A+A", "D+C") })} />);
    expect(screen.getByText("Teams are uneven (A+A vs D+C)")).toBeTruthy();
  });

  it("shows no line until all four are chosen", () => {
    render(<EditMatchModal {...props([], { teamNote: null })} />);
    expect(screen.queryByText(/Teams (balanced|are uneven)/)).toBeNull();
  });

  it("a long name still fits: the name can wrap and the tier never shrinks or wraps", () => {
    const css = readFileSync(join(__dirname, "EditMatchModal.module.css"), "utf8");
    expect(css).toMatch(/\.tier\s*\{[^}]*flex-shrink:\s*0/);
    expect(css).toMatch(/\.slotName,\s*\.choiceName\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });
});
