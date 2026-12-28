// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SessionStore } from "../hooks/useSessionStore";
import { copy } from "../lib/copy";
import { RemoteGate } from "./RemoteGate";

type RemoteProps = SessionStore["remote"];

const props = (overrides: Partial<RemoteProps> = {}): RemoteProps => ({
  isRemoteMode: true,
  firebaseConfigured: true,
  authReady: true,
  role: null,
  roleStep: "pin",
  pinError: "",
  checking: false,
  connected: false,
  missing: false,
  sessionLabel: { name: "GoBadmin", schedule: "" },
  chooseRole() {},
  async submitPin() {},
  back() {},
  retry() {},
  ...overrides,
});

afterEach(cleanup);

describe("RemoteGate PIN step (interactive)", () => {
  it("says what the PIN is and where to get it, not 'How are you joining?'", () => {
    render(<RemoteGate {...props()} />);
    expect(screen.getByText(copy.gate.pinTitle)).toBeTruthy();
    expect(screen.getByText(copy.gate.pinBody)).toBeTruthy();
    expect(screen.queryByText(copy.gate.joinBody)).toBeNull();
  });

  it("submits with the keyboard's Enter once all six digits are in", () => {
    const submitPin = vi.fn(async () => {});
    render(<RemoteGate {...props({ submitPin })} />);
    const input = screen.getByRole("textbox", { name: copy.gate.pinLabel });
    fireEvent.change(input, { target: { value: "12345" } });
    fireEvent.submit(input.closest("form")!);
    expect(submitPin).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "123456" } });
    fireEvent.submit(input.closest("form")!);
    expect(submitPin).toHaveBeenCalledWith("123456");
  });

  it("Back does not submit the PIN", () => {
    const submitPin = vi.fn(async () => {});
    const back = vi.fn();
    render(<RemoteGate {...props({ submitPin, back })} />);
    fireEvent.change(screen.getByRole("textbox", { name: copy.gate.pinLabel }), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: copy.gate.back }));
    expect(back).toHaveBeenCalled();
    expect(submitPin).not.toHaveBeenCalled();
  });
});
