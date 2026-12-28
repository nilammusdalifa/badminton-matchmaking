// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SessionStore } from "../hooks/useSessionStore";
import { ReviewScreen } from "./ReviewScreen";

afterEach(cleanup);

const props = (over: Partial<SessionStore["review"]> = {}) =>
  ({ sessionName: "Night", sessionSchedule: "", matchesCompleted: 3, playersCount: 6, courtsCount: 1, resultMode: "score", rankingsVM: [], onShareRankings() {}, onStartNew() {}, ...over }) as unknown as SessionStore["review"];

describe("results screen", () => {
  it("offers Reopen session, and says what is not brought back", () => {
    const onReopen = vi.fn();
    render(<ReviewScreen {...props({ onReopen })} />);
    fireEvent.click(screen.getByRole("button", { name: "Reopen session" }));
    expect(onReopen).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/still on court is not brought back/)).toBeTruthy();
  });

  it("offers nothing to reopen to someone who only watches, or when the phone can't", () => {
    render(<ReviewScreen {...props({ onReopen: () => {} })} readOnly />);
    expect(screen.queryByRole("button", { name: "Reopen session" })).toBeNull();
    cleanup();
    render(<ReviewScreen {...props()} />);
    expect(screen.queryByRole("button", { name: "Reopen session" })).toBeNull();
  });
});
