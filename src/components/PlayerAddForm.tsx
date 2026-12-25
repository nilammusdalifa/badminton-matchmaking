import { useRef, useState } from "react";
import type { SkillLevel } from "../types";
import { copy } from "../lib/copy";
import { LevelPicker } from "./LevelPicker";
import styles from "./PlayerAddForm.module.css";

interface PlayerAddFormProps {
  newPlayerName: string;
  newPlayerLevel: SkillLevel;
  onNewPlayerNameChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  setNewPlayerLevel: (level: SkillLevel) => void;
  onAddPlayer: () => void;
  onAddPlayers: (names: string[]) => void;
  addLabel?: string;
  /** Focus the name field when the form appears (and the paste box after "Paste a list instead"),
   * and again after each add so the next walk-in can be typed straight away. */
  autoFocus?: boolean;
}

/** One-by-one add (existing flow) plus a "paste a list" mode for onboarding
 * a whole roster at once — all pasted names land at the currently-selected
 * tier, no per-line parsing. */
export function PlayerAddForm({
  newPlayerName,
  newPlayerLevel,
  onNewPlayerNameChange,
  setNewPlayerLevel,
  onAddPlayer,
  onAddPlayers,
  addLabel = copy.manage.addPlayer,
  autoFocus = false,
}: PlayerAddFormProps) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState("");

  const submitBulk = () => {
    const names = bulkText.split("\n");
    onAddPlayers(names);
    setBulkText("");
    setBulkMode(false);
  };

  if (bulkMode) {
    return (
      <div className={styles.wrap}>
        <textarea
          className={styles.textarea}
          value={bulkText}
          onChange={(e) => setBulkText(e.target.value)}
          placeholder={copy.manage.namesPlaceholder}
          aria-label={copy.manage.playerNames}
          autoFocus={autoFocus}
        />
        <div className={styles.formRow}>
          <span className={styles.tierGroup}>
            <span className={styles.tierLabel}>{copy.manage.tier}</span>
            <LevelPicker value={newPlayerLevel} onChange={setNewPlayerLevel} />
          </span>
          <button type="button" className="sm-btn sm-btn-primary" onClick={submitBulk}>
            {copy.manage.addAll}
          </button>
        </div>
        <button type="button" className={`sm-btn sm-btn-ghost sm-btn-small ${styles.toggleBtn}`} onClick={() => setBulkMode(false)}>
          {copy.manage.addOneByOne}
        </button>
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      <form
        className={styles.wrap}
        onSubmit={(e) => {
          e.preventDefault();
          onAddPlayer();
          if (autoFocus) nameRef.current?.focus();
        }}
      >
        <input
          ref={nameRef}
          type="text"
          className={styles.nameInput}
          value={newPlayerName}
          onChange={onNewPlayerNameChange}
          placeholder={copy.manage.playerName}
          aria-label={copy.manage.playerName}
          autoFocus={autoFocus}
          autoCapitalize="words"
          autoComplete="off"
          enterKeyHint="done"
        />
        <div className={styles.formRow}>
          <span className={styles.tierGroup}>
            <span className={styles.tierLabel}>{copy.manage.tier}</span>
            <LevelPicker value={newPlayerLevel} onChange={setNewPlayerLevel} />
          </span>
          <button type="submit" className="sm-btn sm-btn-primary">
            {addLabel}
          </button>
        </div>
      </form>
      <button type="button" className={`sm-btn sm-btn-ghost sm-btn-small ${styles.toggleBtn}`} onClick={() => setBulkMode(true)}>
        {copy.manage.pasteList}
      </button>
    </div>
  );
}
