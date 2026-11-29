import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SessionStore } from "../../hooks/useSessionStore";
import { copy } from "../../lib/copy";
import { renderText } from "../../test/renderText";
import { EditMatchModal } from "./EditMatchModal";

function props(warnings: string[]): SessionStore["editMatch"] {
  const noop = () => {};
  return {
    open: true,
    title: "Edit match – Court 1",
    confirmLabel: "Start this match",
    courtLabel: "1",
    editablePlayers: [],
    t1A: "",
    t1B: "",
    t2A: "",
    t2B: "",
    onT1AChange: noop,
    onT1BChange: noop,
    onT2AChange: noop,
    onT2BChange: noop,
    onStart: noop,
    onAutoFill: noop,
    close: noop,
    warnings,
  };
}

describe("EditMatchModal warnings", () => {
  it("shows each warning under the title", () => {
    const el = <EditMatchModal {...props(["Rifaldi would play 3 in a row", "Teams 5 v 3 on tiers (even split: 4 v 4)"])} />;
    const text = renderText(el);
    expect(text).toContain(copy.editMatch.warnTitle);
    expect(text).toContain("Rifaldi would play 3 in a row");
    expect(text).toContain("Teams 5 v 3 on tiers (even split: 4 v 4)");
    expect(renderToStaticMarkup(el)).toContain('role="status"');
  });

  it("shows nothing when there are no warnings", () => {
    const el = <EditMatchModal {...props([])} />;
    expect(renderText(el)).not.toContain(copy.editMatch.warnTitle);
    expect(renderToStaticMarkup(el)).not.toContain('role="status"');
  });
});
