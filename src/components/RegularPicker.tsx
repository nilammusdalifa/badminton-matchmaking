import { useState } from "react";
import { copy } from "../lib/copy";
import { normalizeName } from "../lib/library";
import styles from "./RegularPicker.module.css";

export interface RegularChip {
  id: string;
  name: string;
  tierText: string;
  here: boolean;
}

interface RegularPickerProps {
  chips: RegularChip[];
  /** "setup": tap to say who is coming, tap again to take them off. "manage": tap to check a late arrival in. */
  mode: "setup" | "manage";
  onPick: (id: string) => void;
}

/** The people who come every week, as big tappable chips, most recent first, with a search and a count. */
export function RegularPicker({ chips, mode, onPick }: RegularPickerProps) {
  const [query, setQuery] = useState("");
  if (chips.length === 0) return <div className={styles.empty}>{copy.regulars.none}</div>;
  const key = normalizeName(query);
  const shown = key ? chips.filter((c) => normalizeName(c.name).includes(key)) : chips;
  const here = chips.filter((c) => c.here).length;
  return (
    <div className={styles.wrap}>
      <div className={styles.head}>
        <input
          className={styles.search}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={copy.regulars.search}
          aria-label={copy.regulars.search}
          autoComplete="off"
        />
        <span className={styles.count} aria-live="polite">
          {mode === "setup" ? copy.regulars.coming(here, chips.length) : copy.regulars.total(chips.length)}
        </span>
      </div>
      {shown.length === 0 ? (
        <div className={styles.empty}>{copy.regulars.noMatch}</div>
      ) : (
        <div className={styles.chips} role="group" aria-label={copy.regulars.title}>
          {shown.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`sm-choice ${styles.chip}`}
              aria-pressed={mode === "setup" ? c.here : undefined}
              disabled={mode === "manage" && c.here}
              onClick={() => onPick(c.id)}
            >
              {mode === "setup" && c.here && (
                <span className={styles.check} aria-hidden="true">
                  ✓
                </span>
              )}
              <span className={styles.chipName}>{c.name}</span>{" "}
              <span className={styles.chipTier}>{mode === "manage" && c.here ? copy.regulars.here : c.tierText}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
