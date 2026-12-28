// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { copy } from "../lib/copy";
import { formatClock } from "../lib/locale";
import { ConnectionBanner } from "./ConnectionBanner";
import { Header } from "./Header";

afterEach(cleanup);

const at = new Date(2026, 11, 28, 20, 41).getTime();

describe("ConnectionBanner", () => {
  it("shows nothing while connected", () => {
    const { container } = render(<ConnectionBanner offline={false} mode="watching" lastOnlineAt={at} />);
    expect(container.textContent).toBe("");
  });

  it("tells a watching player the data may be old, and since when", () => {
    render(<ConnectionBanner offline mode="watching" lastOnlineAt={at} />);
    expect(screen.getByRole("status").textContent).toBe(`No connection. Last updated ${formatClock(at)}.`);
  });

  it("tells a watching player without a known time just that there is no connection", () => {
    render(<ConnectionBanner offline mode="watching" lastOnlineAt={null} />);
    expect(screen.getByRole("status").textContent).toBe(copy.banner.offlineNoTime);
  });

  it("tells the owner and a host that their changes are kept and will be sent", () => {
    for (const mode of ["hostLive", "umpire"] as const) {
      const { unmount } = render(<ConnectionBanner offline mode={mode} lastOnlineAt={at} />);
      expect(screen.getByRole("status").textContent).toBe("Saved on this phone. Will send when you're back online.");
      unmount();
    }
  });

  it("has nothing to say to an owner who isn't sharing live", () => {
    const { container } = render(<ConnectionBanner offline mode="host" lastOnlineAt={at} />);
    expect(container.textContent).toBe("");
  });
});

describe("Header badge", () => {
  const header = (over: Partial<Parameters<typeof Header>[0]> = {}) => (
    <Header sessionName="Night" sessionSchedule="" matchesCompleted={0} matchesTotal={null} progressWidth="0%" needsSetup={false} onOpenSetup={() => {}} {...over} />
  );

  it("says Offline in place of Live, Host or Watching when the connection is lost", () => {
    for (const [mode, label] of [["hostLive", "Live"], ["umpire", "Host"], ["watching", "Watching"]] as const) {
      const { unmount, container } = render(header({ mode }));
      expect(container.textContent).toContain(label);
      unmount();
      const off = render(header({ mode, offline: true }));
      expect(off.container.textContent).toContain("Offline");
      expect(off.container.textContent).not.toContain(label + ".");
      off.unmount();
    }
  });

  it("shows no Live badge before a session exists: there is nothing to share yet", () => {
    for (const mode of ["hostLive", "umpire", "watching"] as const) {
      const { container, unmount } = render(header({ mode, needsSetup: true }));
      expect(container.textContent).not.toMatch(/Live|Host\.|Watching/);
      unmount();
    }
  });

  it("shows no badge for an owner who isn't sharing, online or not", () => {
    const { container } = render(header({ mode: "host", offline: true }));
    expect(container.textContent).not.toContain("Offline");
  });
});
