// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SessionStore } from "../hooks/useSessionStore";
import { PastSessionsScreen } from "./PastSessionsScreen";

type Past = SessionStore["library"]["past"];
const detail = (over: Record<string, unknown> = {}) => ({
  id: "n1", name: "Wednesday", schedule: "", dateLabel: "Wed 23 Dec 2026", summaryOnly: false, erasedCopy: false,
  rankings: [
    { rank: 1, name: "Ana", record: "5–1", ranked: true, score: 71 },
    { rank: 2, name: "Budi", record: "3–3", ranked: true, score: 52 },
    { rank: null, name: "Citra", record: "0–1", ranked: false, score: null },
  ],
  matches: [], canCopyLink: false, linkMoved: false, canShareRankings: true, ...over,
});
const past = (d: ReturnType<typeof detail>, onShareRankings = vi.fn()): Past =>
  ({ rows: [{ id: "n1", name: "Wednesday", dateLabel: "Wed 23 Dec 2026", playersCount: 3, matchesCount: 6, winner: "Ana", summaryOnly: false }], detail: () => d, onDelete() {}, onCopyLink() {}, onShareRankings }) as unknown as Past;
const open = (p: Past) => {
  render(<PastSessionsScreen past={p} onBack={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: /Wednesday/ }));
};
afterEach(cleanup);

describe("Past session rankings (TC-74)", () => {
  it("shows the score beside wins and losses, and nothing where there is none saved", () => {
    open(past(detail()));
    const ana = screen.getByText("Ana").closest("li")!;
    expect(ana.textContent).toContain("5–1");
    expect(ana.textContent).toContain("71");
    const citra = screen.getByText("Citra").closest("li")!;
    expect(citra.textContent).toContain("0–1");
    expect(citra.textContent).not.toMatch(/\d{2}\b/);
    expect(ana.textContent).toMatch(/Score 71/);
  });

  it("an older night shows the record only", () => {
    open(past(detail({ canShareRankings: false, rankings: [{ rank: 1, name: "Ana", record: "5–1", ranked: true, score: null }] })));
    expect(screen.getByText("Ana").closest("li")!.textContent).not.toContain("Score");
    expect(screen.queryByRole("button", { name: "Share rankings" })).toBeNull();
  });

  it("'Share rankings' opens the picture for this night", () => {
    const onShareRankings = vi.fn();
    open(past(detail(), onShareRankings));
    fireEvent.click(screen.getByRole("button", { name: "Share rankings" }));
    expect(onShareRankings).toHaveBeenCalledWith("n1");
  });
});
