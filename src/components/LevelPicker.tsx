import { copy } from "../lib/copy";
import type { SkillLevel } from "../types";
import styles from "./LevelPicker.module.css";

const LEVELS: SkillLevel[] = ["A", "B", "C", "D"];

interface LevelPickerProps {
  value: SkillLevel;
  onChange: (level: SkillLevel) => void;
  /** Kept for callers; both sizes are 44px, the minimum for a thumb. */
  size?: "sm" | "md";
  /** What a screen reader calls the group; "Tier (A strongest, D newest)" when not given. */
  label?: string;
}

export function LevelPicker({ value, onChange, size = "md", label }: LevelPickerProps) {
  return (
    <div className={styles.group} role="group" aria-label={label ?? copy.manage.tierGroup}>
      {LEVELS.map((level) => (
        <button
          key={level}
          type="button"
          onClick={() => onChange(level)}
          className="sm-choice sm-choice-round"
          data-size={size}
          aria-pressed={value === level}
        >
          {level}
        </button>
      ))}
    </div>
  );
}
