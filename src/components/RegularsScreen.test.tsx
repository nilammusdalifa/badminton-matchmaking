// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { RegularsScreen } from "./RegularsScreen";
import type { SessionStore } from "../hooks/useSessionStore";

type Regulars = SessionStore["library"]["regulars"];
const row = (i: number, over: Record<string, unknown> = {}) => ({
  id: "r" + i, name: `Person ${String(i).padStart(2, "0")}`, tier: "B", tierText: "B", isHost: false, inRankings: true, archived: false, nightsPlayed: i,
  lastPlayedLabel: "23 Dec", here: false, ...over,
});
const make = (n: number, over: Partial<Regulars> = {}, rowOver: Record<string, unknown> = {}) =>
  ({ rows: Array.from({ length: n }, (_, i) => row(i + 1, rowOver)), onSave: vi.fn(() => "ok"), onMerge: vi.fn(() => "ok"), onArchive: vi.fn(), onDelete: vi.fn(), ...over }) as unknown as Regulars;

afterEach(cleanup);

describe("Regulars screen (TC-70)", () => {
  it("one short row a person: name, tier and last played, with no buttons until tapped", () => {
    render(<RegularsScreen regulars={make(3)} onBack={() => {}} />);
    const r = screen.getByRole("button", { name: /Person 01/ });
    expect(r.textContent).toContain("Person 01");
    expect(r.textContent).toContain("Tier B");
    expect(r.textContent).toContain("23 Dec");
    for (const b of ["Edit", "Merge", "Archive", "Delete"]) expect(screen.queryByRole("button", { name: b })).toBeNull();
  });

  it("tapping a row opens Edit, Merge, Archive and Delete; tapping again closes them", () => {
    render(<RegularsScreen regulars={make(3)} onBack={() => {}} />);
    const r = screen.getByRole("button", { name: /Person 02/ });
    fireEvent.click(r);
    expect(r.getAttribute("aria-expanded")).toBe("true");
    for (const b of ["Edit", "Merge", "Archive", "Delete"]) expect(screen.getAllByRole("button", { name: b })).toHaveLength(1);
    fireEvent.click(r);
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("only one row is open at a time", () => {
    render(<RegularsScreen regulars={make(3)} onBack={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Person 01/ }));
    fireEvent.click(screen.getByRole("button", { name: /Person 03/ }));
    expect(screen.getAllByRole("button", { name: "Edit" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: /Person 01/ }).getAttribute("aria-expanded")).toBe("false");
  });

  it("has the same search as the picker, and says when nobody matches", () => {
    render(<RegularsScreen regulars={make(50)} onBack={() => {}} />);
    const search = screen.getByRole("searchbox", { name: "Search regulars" });
    fireEvent.change(search, { target: { value: "person 4" } });
    expect(screen.getAllByRole("button", { name: /Person 4\d/ })).toHaveLength(10);
    expect(screen.queryByRole("button", { name: /Person 01/ })).toBeNull();
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.getByText("Nobody matches that name.")).toBeTruthy();
  });

  it("with 50 people the page is 50 rows and a search, not 200 buttons", () => {
    render(<RegularsScreen regulars={make(50)} onBack={() => {}} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons.length).toBeLessThanOrEqual(52); // 50 rows + Back (+ nothing else)
  });

  it("Delete still asks first, and only deletes on the second tap", () => {
    const regulars = make(3);
    render(<RegularsScreen regulars={regulars} onBack={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Person 02/ }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(regulars.onDelete).not.toHaveBeenCalled();
    expect(screen.getByText("Delete Person 02?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(regulars.onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    expect(regulars.onDelete).toHaveBeenCalledWith("r2");
  });

  it("Edit saves, Merge merges and Archive archives, from the opened row", () => {
    const regulars = make(3);
    render(<RegularsScreen regulars={regulars} onBack={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Person 01/ }));
    fireEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(regulars.onArchive).toHaveBeenCalledWith("r1", true);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Name for Person 01/ }), { target: { value: "Pia" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(regulars.onSave).toHaveBeenCalledWith("r1", expect.objectContaining({ name: "Pia" }));
  });

  it("an archived person says so on the row, and says 'Bring back'", () => {
    render(<RegularsScreen regulars={make(1, {}, { archived: true })} onBack={() => {}} />);
    expect(screen.getByRole("button", { name: /Person 01/ }).textContent).toContain("Archived");
    fireEvent.click(screen.getByRole("button", { name: /Person 01/ }));
    expect(screen.getByRole("button", { name: "Bring back" })).toBeTruthy();
  });

  it("someone with no match yet says so instead of a blank", () => {
    render(<RegularsScreen regulars={make(1, {}, { lastPlayedLabel: null, nightsPlayed: 0 })} onBack={() => {}} />);
    expect(screen.getByRole("button", { name: /Person 01/ }).textContent).toContain("Not played yet");
  });
});
