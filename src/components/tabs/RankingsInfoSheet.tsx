import { useEffect, useId, useRef, useState } from "react";
import { useDialog } from "../../hooks/useDialog";
import { copy } from "../../lib/copy";
import { RANK_MIN_GAMES } from "../../lib/session";
import type { ResultMode } from "../../types";
import styles from "./RankingsTab.module.css";

interface RankingsInfoSheetProps {
  resultMode: ResultMode;
  /** Viewers don't see tiers, so the explanation leaves them out. */
  hideTier?: boolean;
  onClose: () => void;
}

/** "How rankings work": one sentence first, the maths behind More. Render it in a portal; it is a real dialog. */
export function RankingsInfoSheet({ resultMode, hideTier, onClose }: RankingsInfoSheetProps) {
  const [more, setMore] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const detailsId = useId();

  // Escape closes it (only it, when another pop-up is under it); focus starts on Close.
  const { ref } = useDialog(true, onClose);
  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  return (
    <div className={`sm-backdrop ${styles.sheetBackdrop}`} onClick={onClose}>
      <div className="sm-sheet" ref={ref} role="dialog" aria-modal="true" aria-label={copy.rankings.howItWorks} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="sm-sheet-head">
          <div className="sm-sheet-title">{copy.rankings.howItWorks}</div>
        </div>
        <div className="sm-sheet-body">
        <p className={styles.sheetSummary}>{copy.rankings.sheet.summary}</p>
        <button type="button" className={`sm-link ${styles.sheetMore}`} aria-expanded={more} aria-controls={detailsId} onClick={() => setMore((m) => !m)}>
          {more ? copy.rankings.sheet.less : copy.rankings.sheet.more}
        </button>
        {more && (
          <div id={detailsId} className={styles.sheetDetails}>
            <ol className={styles.sheetList}>
              {resultMode === "score" ? (
                <li>
                  <strong>{copy.rankings.sheet.scoreMatch}</strong> {copy.rankings.sheet.scoreMatchBody}
                </li>
              ) : (
                <li>
                  <strong>{copy.rankings.sheet.winnerMatch}</strong>
                </li>
              )}
              <li>
                <strong>{copy.rankings.sheet.expected}</strong> {hideTier ? copy.rankings.sheet.expectedViewer : copy.rankings.sheet.expectedUmpire}
              </li>
              <li>
                <strong>{copy.rankings.sheet.fifty}</strong> {copy.rankings.sheet.fiftyBody}
              </li>
              <li>
                <strong>{copy.rankings.sheet.need(RANK_MIN_GAMES)}</strong>
                {copy.rankings.sheet.needBody}
              </li>
            </ol>
            <div className={styles.sheetNote}>{copy.rankings.sheet.note}</div>
          </div>
        )}
        </div>
        <div className="sm-sheet-foot">
          <button className="sm-btn sm-btn-primary sm-btn-block" ref={closeRef} onClick={onClose}>
            {copy.rankings.sheet.gotIt}
          </button>
        </div>
      </div>
    </div>
  );
}
