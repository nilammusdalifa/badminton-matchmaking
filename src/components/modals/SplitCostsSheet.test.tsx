// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { SessionStore } from "../../hooks/useSessionStore";
import { buildCostMessage } from "../../lib/costMessage";
import { blankDetails, calculateCosts, type CostDetails, type CostPerson } from "../../lib/costs";
import { parseRp } from "../../lib/locale";
import { PastSessionsScreen } from "../PastSessionsScreen";
import { ReviewScreen } from "../ReviewScreen";
import { SplitCostsSheet } from "./SplitCostsSheet";

afterEach(cleanup);

type Sheet = NonNullable<NonNullable<SessionStore["costs"]>["sheet"]>;

const NAMES = ["Ari", "Ayu", "Budi", "Citra", "Dewi", "Eko", "Fajar", "Gita", "Hadi", "Indra", "Joko", "Kirana"];
const person = (id: string, name: string, over: Partial<CostPerson> = {}): CostPerson => ({ id, name, included: true, custom: null, paid: null, updatedAt: 0, ...over });
const everyone = (n = 12, names = NAMES): CostPerson[] => names.slice(0, n).map((name, i) => person(`p${i}`, name));

/** The sheet with real sums and a tiny stand-in for the store: it keeps what was typed and works out the result. */
function Harness({ people: first = everyone(), status = "saved", start = {}, spies = {} }: { people?: CostPerson[]; status?: Sheet["status"]; start?: Partial<CostDetails>; spies?: Partial<Sheet> }) {
  const [details, setDetails] = useState<CostDetails>({ ...blankDetails("n1", {}), ...start });
  const [people, setPeople] = useState(first);
  const change = (id: string, patch: Partial<CostPerson>) => setPeople((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const result = calculateCosts(details, people);
  const sheet: Sheet = {
    title: "Friday Mabar",
    dateLabel: "Fri 1 Jan 2027",
    status,
    details,
    result,
    canAdd: [],
    setMode: (mode) => setDetails((d) => ({ ...d, mode })),
    setAmount: (field, text) => setDetails((d) => ({ ...d, [field]: parseRp(text) })),
    setPaymentNote: (paymentNote) => setDetails((d) => ({ ...d, paymentNote })),
    setCustom: (id, custom) => change(id, { custom }),
    setPaid: (id, paid) => change(id, { paid: paid ? (result.rows.find((r) => r.id === id)?.owes ?? 0) : null }),
    setIncluded: (id, included) => change(id, { included }),
    message: buildCostMessage({ name: "Friday Mabar", dateLabel: "Fri 1 Jan 2027", result, paymentNote: details.paymentNote }),
    onShare: async () => "shared",
    onClose: () => {},
    ...spies,
  };
  return <SplitCostsSheet {...sheet} />;
}

const type = (label: string | RegExp, text: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
const share = () => screen.getByRole("button", { name: "Share" }) as HTMLButtonElement;

describe("the amounts", () => {
  it("typing 300000 in Court shows Rp 300.000, and each row shows its amount", () => {
    render(<Harness />);
    type("Court", "300000");
    expect((screen.getByLabelText("Court") as HTMLInputElement).value).toBe("300.000");
    expect(screen.getByText(/Total Rp 300\.000/)).toBeTruthy();
    expect(screen.getByText("Each pays Rp 25.000")).toBeTruthy();
    const row = screen.getByRole("button", { name: /^Ari/ });
    expect(row.textContent).toContain("Rp 25.000");
  });

  it("says what rounding adds on top", () => {
    render(<Harness />);
    type("Court", "300000");
    type("Shuttles", "85000");
    expect(screen.getByText("Each pays Rp 33.000")).toBeTruthy();
    expect(screen.getByText(/Rp 11\.000 extra/)).toBeTruthy();
  });

  it("'Same price each' asks for one price", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Same price each" }));
    expect(screen.queryByLabelText("Court")).toBeNull();
    type("Price each", "20000");
    expect(screen.getByText("Each pays Rp 20.000")).toBeTruthy();
    expect(screen.getByText(/Total Rp 240\.000/)).toBeTruthy();
  });

  it("an amount field takes the numbers as the phone's number keyboard", () => {
    render(<Harness />);
    expect(screen.getByLabelText("Court").getAttribute("inputmode")).toBe("numeric");
  });
});

describe("who has paid", () => {
  it("ticking a person shows '1 of 12 paid', and the tick says it is on", () => {
    render(<Harness start={{ court: 300000, shuttle: 85000 }} />);
    expect(screen.getByText("0 of 12 paid")).toBeTruthy();
    const tick = screen.getByRole("button", { name: "Paid: Ari" });
    expect(tick.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(tick);
    expect(screen.getByText("1 of 12 paid")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Paid: Ari" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Rp 363.000 left")).toBeTruthy();
  });

  it("someone who paid less than they owe shows what is left", () => {
    render(<Harness start={{ court: 396000 }} people={everyone().map((p, i) => (i === 0 ? { ...p, paid: 29000 } : p))} />);
    // 396.000 / 12 = Rp 33.000 each; Ari paid Rp 29.000
    expect(screen.getByRole("button", { name: /^Ari/ }).textContent).toContain("Paid Rp 29.000, Rp 4.000 left");
  });

  it("someone who paid in full says Paid", () => {
    render(<Harness start={{ court: 396000 }} people={everyone().map((p, i) => (i === 0 ? { ...p, paid: 33000 } : p))} />);
    expect(within(screen.getByRole("button", { name: /^Ari/ })).getByText("Paid")).toBeTruthy();
  });

  it("someone who paid more than they now owe shows how much too much", () => {
    render(<Harness start={{ court: 408000 }} people={everyone().map((p, i) => (i === 0 ? { ...p, paid: 50000 } : p))} />);
    expect(screen.getByRole("button", { name: /^Ari/ }).textContent).toContain("Paid Rp 50.000, Rp 16.000 too much");
  });

  it("someone who paid and was then set to Free shows what they paid as too much", () => {
    render(<Harness start={{ court: 330000 }} people={everyone().map((p, i) => (i === 0 ? { ...p, paid: 30000, custom: 0 } : p))} />);
    const row = screen.getByRole("button", { name: /^Ari/ });
    expect(row.textContent).toContain("Free");
    expect(row.textContent).toContain("Paid Rp 30.000, Rp 30.000 too much");
  });

  it("everyone paid says so", () => {
    render(<Harness start={{ court: 24000 }} people={everyone(2).map((p) => ({ ...p, paid: 12000 }))} />);
    expect(screen.getByText("Everyone has paid")).toBeTruthy();
  });
});

describe("one person's line", () => {
  const open = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));

  it("opens Shared amount, Own amount, Free and Remove", () => {
    render(<Harness start={{ court: 396000 }} />);
    open(/^Ari/);
    const dialog = screen.getByRole("dialog", { name: /^Ari/ });
    for (const name of ["Shared amount", "Own amount", "Free"]) expect(within(dialog).getByRole("radio", { name: new RegExp(`^${name}`) })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Remove from costs" })).toBeTruthy();
    expect(within(dialog).getByRole("radio", { name: /^Shared amount/ }).getAttribute("aria-checked")).toBe("true");
  });

  it("Free takes them out of the split, and their row says Free", () => {
    render(<Harness start={{ court: 330000 }} />);
    open(/^Ari/);
    fireEvent.click(screen.getByRole("radio", { name: "Free" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("button", { name: /^Ari/ }).textContent).toContain("Free");
    expect(screen.getByText("Each pays Rp 30.000")).toBeTruthy();
    expect(screen.getByText("0 of 11 paid")).toBeTruthy();
  });

  it("an own amount is typed in its own field", () => {
    render(<Harness start={{ court: 330000 }} />);
    open(/^Ari/);
    fireEvent.click(screen.getByRole("radio", { name: "Own amount" }));
    type("Own amount in rupiah", "10000");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    const row = screen.getByRole("button", { name: /^Ari/ });
    expect(row.textContent).toContain("Rp 10.000");
    expect(row.textContent).toContain("Own amount");
  });

  it("clearing the own amount to type another keeps the field (it is not Free until they choose Free)", () => {
    render(<Harness start={{ court: 330000 }} />);
    open(/^Ari/);
    fireEvent.click(screen.getByRole("radio", { name: "Own amount" }));
    type("Own amount in rupiah", "");
    expect(screen.getByLabelText("Own amount in rupiah")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Own amount" }).getAttribute("aria-checked")).toBe("true");
    type("Own amount in rupiah", "20000");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("button", { name: /^Ari/ }).textContent).toContain("Rp 20.000");
  });

  describe("Paid the rest", () => {
    const partPaid = (paid: number) => everyone().map((p, i) => (i === 0 ? { ...p, paid } : p));

    it("is in the menu of someone who ticked but still owes, and records everything they owe now", () => {
      render(<Harness start={{ court: 408000 }} people={partPaid(30000)} />); // each owes 34.000
      expect(screen.getByRole("button", { name: /^Ari/ }).textContent).toContain("Paid Rp 30.000, Rp 4.000 left");
      open(/^Ari/);
      fireEvent.click(within(screen.getByRole("dialog", { name: /^Ari/ })).getByRole("button", { name: "Paid the rest" }));
      expect(screen.queryByRole("dialog", { name: /^Ari/ })).toBeNull(); // closed, and the row shows it
      const row = screen.getByRole("button", { name: /^Ari/ });
      expect(row.textContent).toContain("Paid");
      expect(row.textContent).not.toContain("left");
      expect(screen.getByRole("button", { name: "Paid: Ari" }).getAttribute("aria-pressed")).toBe("true");
      expect(screen.getByText("1 of 12 paid")).toBeTruthy();
      expect(screen.getByText("Rp 374.000 left")).toBeTruthy(); // 408.000 - 34.000
    });

    it("is not there for someone who hasn't ticked, someone who paid it all, or someone who paid too much", () => {
      render(<Harness start={{ court: 408000 }} people={everyone().map((p, i) => (i === 1 ? { ...p, paid: 34000 } : i === 2 ? { ...p, paid: 50000 } : p))} />);
      for (const name of [/^Ari/, /^Ayu/, /^Budi/]) {
        open(name);
        expect(within(screen.getAllByRole("dialog").slice(-1)[0]).queryByRole("button", { name: "Paid the rest" })).toBeNull();
        expect(screen.getByRole("radio", { name: /^Shared amount/ })).toBeTruthy(); // the menu did open
        fireEvent.click(screen.getByRole("button", { name: "Done" }));
      }
    });

    it("the tick and untick still work as before", () => {
      render(<Harness start={{ court: 408000 }} people={partPaid(30000)} />);
      fireEvent.click(screen.getByRole("button", { name: "Paid: Ari" })); // untick
      expect(screen.getByRole("button", { name: "Paid: Ari" }).getAttribute("aria-pressed")).toBe("false");
      expect(screen.getByRole("button", { name: /^Ari/ }).textContent).not.toContain("Paid");
      fireEvent.click(screen.getByRole("button", { name: "Paid: Ari" })); // tick: what they owe
      expect(screen.getByRole("button", { name: /^Ari/ }).textContent).toContain("Paid");
      expect(screen.getByText("1 of 12 paid")).toBeTruthy();
    });
  });

  it("Remove takes them off the list", () => {
    render(<Harness start={{ court: 330000 }} />);
    open(/^Ari/);
    fireEvent.click(screen.getByRole("button", { name: "Remove from costs" }));
    expect(screen.queryByRole("button", { name: /^Ari/ })).toBeNull();
    expect(screen.getByText("0 of 11 paid")).toBeTruthy();
  });

  it("Remove isn't offered for someone who paid: the sheet says to untick them first", () => {
    render(<Harness start={{ court: 330000 }} people={everyone().map((p, i) => (i === 0 ? { ...p, paid: 27500 } : p))} />);
    open(/^Ari/);
    expect(screen.queryByRole("button", { name: "Remove from costs" })).toBeNull();
    expect(screen.getByText(/Untick them first/)).toBeTruthy();
  });

  it("Add someone lists the people who aren't on it yet", () => {
    const setIncluded = vi.fn();
    render(<Harness spies={{ canAdd: [{ id: "x", name: "Lina" }], setIncluded }} />);
    fireEvent.click(screen.getByRole("button", { name: "Add someone" }));
    fireEvent.click(screen.getByRole("button", { name: "Lina" }));
    expect(setIncluded).toHaveBeenCalledWith("x", true);
  });

  it("there is no Add someone when everyone is on it", () => {
    render(<Harness />);
    expect(screen.queryByRole("button", { name: "Add someone" })).toBeNull();
  });
});

describe("Share", () => {
  it("is off while the total is 0", () => {
    render(<Harness />);
    expect(share().disabled).toBe(true);
    expect(screen.getByText("Enter what the night cost.")).toBeTruthy();
    type("Court", "150000");
    expect(share().disabled).toBe(false);
  });

  it("is off when own amounts add up to more than the total, and says why", () => {
    render(<Harness start={{ court: 20000 }} people={everyone(3).map((p) => ({ ...p, custom: 15000 }))} />);
    expect(screen.getByText(/more than the total/)).toBeTruthy();
    expect(share().disabled).toBe(true);
  });

  it("while there is a problem, shared amounts show a dash (not Rp 0) and the progress is left out", () => {
    render(<Harness start={{ court: 20000 }} people={everyone(3).map((p, i) => ({ ...p, custom: i < 2 ? 15000 : null }))} />);
    expect(screen.getByRole("button", { name: /^Budi/ }).textContent).toContain("–");
    expect(screen.getByRole("button", { name: /^Budi/ }).textContent).not.toContain("Rp 0");
    expect(screen.getByRole("button", { name: /^Ari/ }).textContent).toContain("Rp 15.000");
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("is off when nobody is left to share the rest, and says why", () => {
    render(<Harness start={{ court: 100000 }} people={everyone(2).map((p) => ({ ...p, custom: 10000 }))} />);
    expect(screen.getByText(/Nobody is left to share/)).toBeTruthy();
    expect(share().disabled).toBe(true);
  });

  it("first shows the message, and only then sends it", () => {
    const onShare = vi.fn(async () => "shared" as const);
    render(<Harness start={{ court: 150000 }} people={everyone(2)} spies={{ onShare }} />);
    fireEvent.click(share());
    expect(onShare).not.toHaveBeenCalled();
    expect(screen.getByText(/^\*Friday Mabar\* · Fri 1 Jan 2027/)).toBeTruthy();
    expect(screen.getByText(/1\. Ari: Rp 75\.000/)).toBeTruthy();
    fireEvent.click(share());
    expect(onShare).toHaveBeenCalledTimes(1);
  });

  it("the message opens at its top, not where the list was scrolled to (it is a new scroll area)", () => {
    render(<Harness start={{ court: 150000 }} />);
    const listArea = document.querySelector(".sm-sheet-body");
    fireEvent.click(share());
    const messageArea = document.querySelector(".sm-sheet-body");
    expect(messageArea).not.toBe(listArea);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(document.querySelector(".sm-sheet-body")).not.toBe(messageArea);
  });

  it("Back goes back to the sheet without sending anything", () => {
    const onShare = vi.fn(async () => "shared" as const);
    render(<Harness start={{ court: 150000 }} spies={{ onShare }} />);
    fireEvent.click(share());
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByLabelText("Court")).toBeTruthy();
    expect(onShare).not.toHaveBeenCalled();
  });

  it("says when the message was copied, and when even copying failed", async () => {
    const { rerender } = render(<Harness start={{ court: 150000 }} spies={{ onShare: async () => "copied" }} />);
    fireEvent.click(share());
    fireEvent.click(share());
    expect(await screen.findByText("Copied. Paste it into WhatsApp.")).toBeTruthy();
    cleanup();
    render(<Harness start={{ court: 150000 }} spies={{ onShare: async () => "failed" }} />);
    fireEvent.click(share());
    fireEvent.click(share());
    expect(await screen.findByText(/Couldn't copy/)).toBeTruthy();
    void rerender;
  });

  it("closing the share menu says nothing", async () => {
    render(<Harness start={{ court: 150000 }} spies={{ onShare: async () => "cancelled" }} />);
    fireEvent.click(share());
    fireEvent.click(share());
    await Promise.resolve();
    expect(screen.queryByText(/Copied|Couldn't copy/)).toBeNull();
  });
});

describe("where it is kept", () => {
  it("with status 'phone', says it is saved on this phone only", () => {
    render(<Harness status="phone" />);
    expect(screen.getByText("Saved on this phone only.")).toBeTruthy();
  });

  it("with status 'unsaved', says plainly that it was not saved and what to do", () => {
    render(<Harness status="unsaved" />);
    expect(screen.getByText(/^Not saved\./)).toBeTruthy();
    expect(screen.queryByText("Saved on this phone only.")).toBeNull();
  });

  it("with status 'saved', says it is saved to the account", () => {
    render(<Harness status="saved" />);
    expect(screen.queryByText("Saved on this phone only.")).toBeNull();
    expect(screen.getByText("Saved to your account")).toBeTruthy();
  });

  it("keeps the payment details as typed", () => {
    render(<Harness />);
    type("Payment details", "Bank 123");
    expect((screen.getByLabelText("Payment details") as HTMLTextAreaElement).value).toBe("Bank 123");
  });
});

describe("a long name and many people", () => {
  it("a long name doesn't take the amount away", () => {
    render(<Harness start={{ court: 396000 }} people={everyone().map((p, i) => (i === 0 ? { ...p, name: "Bartholomeus Maximilianus Wijayakusuma" } : p))} />);
    const row = screen.getByRole("button", { name: /^Bartholomeus/ });
    expect(row.textContent).toContain("Rp 33.000");
  });
});

describe("the buttons that open it", () => {
  const review = (over: Partial<SessionStore["review"]> = {}) =>
    ({ sessionName: "Night", sessionSchedule: "", matchesCompleted: 3, playersCount: 6, courtsCount: 1, resultMode: "score", rankingsVM: [], onShareRankings() {}, onStartNew() {}, ...over }) as unknown as SessionStore["review"];

  it("results: Split costs is there only when the phone can split", () => {
    const onSplitCosts = vi.fn();
    render(<ReviewScreen {...review({ onSplitCosts } as never)} />);
    fireEvent.click(screen.getByRole("button", { name: "Split costs" }));
    expect(onSplitCosts).toHaveBeenCalledTimes(1);
    cleanup();
    render(<ReviewScreen {...review()} />);
    expect(screen.queryByRole("button", { name: "Split costs" })).toBeNull();
  });

  it("results: someone who only watches gets no button", () => {
    render(<ReviewScreen {...review({ onSplitCosts: () => {} } as never)} readOnly />);
    expect(screen.queryByRole("button", { name: "Split costs" })).toBeNull();
  });

  const detail = (over: Record<string, unknown> = {}) => ({
    id: "n1", name: "Wednesday", schedule: "", dateLabel: "Wed 23 Dec 2026", summaryOnly: false, erasedCopy: false, rankings: [], matches: [], canCopyLink: false, linkMoved: false, canShareRankings: false, ...over,
  });
  const openPast = (d: ReturnType<typeof detail>, onSplitCosts?: (id: string) => void) => {
    const past = { rows: [{ id: "n1", name: "Wednesday", dateLabel: "Wed 23 Dec 2026", playersCount: 3, matchesCount: 6, winner: "Ana", summaryOnly: d.summaryOnly }], detail: () => d, onDelete() {}, onCopyLink() {}, onShareRankings() {} } as unknown as SessionStore["library"]["past"];
    render(<PastSessionsScreen past={past} onBack={() => {}} onSplitCosts={onSplitCosts} />);
    fireEvent.click(screen.getByRole("button", { name: /Wednesday/ }));
  };

  it("past sessions: the button opens that night", () => {
    const onSplitCosts = vi.fn();
    openPast(detail(), onSplitCosts);
    fireEvent.click(screen.getByRole("button", { name: "Split costs" }));
    expect(onSplitCosts).toHaveBeenCalledWith("n1");
  });

  it("past sessions: no button without onSplitCosts, nor for a summary-only night", () => {
    openPast(detail());
    expect(screen.queryByRole("button", { name: "Split costs" })).toBeNull();
    cleanup();
    openPast(detail({ summaryOnly: true }), () => {});
    expect(screen.queryByRole("button", { name: "Split costs" })).toBeNull();
  });
});
