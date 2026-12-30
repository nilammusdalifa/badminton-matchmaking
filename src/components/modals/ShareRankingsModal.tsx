import { useEffect, useRef, useState } from "react";
import { useDialog } from "../../hooks/useDialog";
import { copy } from "../../lib/copy";
import { shortName } from "../../lib/session";
import { CROWN_IMAGE } from "../../lib/crownImage";
import { SHARE_CARD_W, shareCardLayout } from "../../lib/shareCard";
import type { SessionStore } from "../../hooks/useSessionStore";
import styles from "./ShareRankingsModal.module.css";

type ShareRankingsProps = SessionStore["shareRankings"];

/** The widest the preview gets on screen; the picture itself is always SHARE_CARD_W wide. */
const PREVIEW_MAX_W = 360;
/** The sheet's side padding, both sides, plus a little air. */
const PREVIEW_GUTTER = 40;

/** The card carries the group's name, not the app's: a session called
 * "SmashMatch GoBadmin" shows as "GoBadmin". */
function cardTitle(sessionName: string): string {
  return sessionName.replace(/^\s*smash\s*match\b[\s·\-–—:|]*/i, "").trim() || sessionName;
}

/** Fits the full-size card into the phone's width. */
function usePreviewScale(): number {
  const [width, setWidth] = useState(() => Math.min(PREVIEW_MAX_W, window.innerWidth - PREVIEW_GUTTER));
  useEffect(() => {
    const onResize = () => setWidth(Math.min(PREVIEW_MAX_W, window.innerWidth - PREVIEW_GUTTER));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width / SHARE_CARD_W;
}

/** An angled panel. The design's slanted edges are drawn as SVG polygons because
 * html2canvas can't draw CSS clip-path; `points` are in percent of the box. */
function Shape({ points, fill, opacity = 1 }: { points: string; fill: string; opacity?: number }) {
  return (
    <svg className={styles.shape} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <polygon points={points} fill={fill} fillOpacity={opacity} />
    </svg>
  );
}

export function ShareRankingsModal({ open, top, early, sessionName, dateMs, playersCount, matchesCompleted, close, download, cardRef, fallbackImageUrl, onOpenImage, onCloseImage, photo, onPickPhoto, onClearPhoto }: ShareRankingsProps) {
  const scale = usePreviewScale();
  const fileInput = useRef<HTMLInputElement>(null);
  // Escape steps back the way the visible button does: from the picture to the card, then closed.
  const { ref } = useDialog(open, fallbackImageUrl ? onCloseImage : close);
  if (!open) return null;

  const title = cardTitle(sessionName);
  const date = new Date(dateMs ?? Date.now()).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const leader = top[0];
  // fewer players than the design's eight: spread the rows out a little
  // Everyone is on the card, one list; it grows taller (and the rows tighten) to fit them.
  const { height, rowGap, compact } = shareCardLayout(top.length);

  // Where a phone can't save from the page (some browsers, home-screen apps),
  // the picture itself is shown: press and hold it to save.
  if (fallbackImageUrl) {
    return (
      <div className={`sm-backdrop ${styles.backdrop}`}>
        <div className={`sm-sheet ${styles.sheet}`} ref={ref} role="dialog" aria-modal="true" aria-label={copy.rankings.share} tabIndex={-1}>
          <div className={`sm-sheet-body ${styles.body}`}>
            <img className={styles.fallbackImg} src={fallbackImageUrl} alt={copy.share.topAlt(top.length)} />
            <div className={styles.fallbackHint}>{copy.share.saveHint}</div>
          </div>
          <div className="sm-sheet-foot">
            <button className="sm-btn sm-btn-secondary sm-btn-block" onClick={onCloseImage}>
              {copy.share.back}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`sm-backdrop ${styles.backdrop}`}>
      <div className={`sm-sheet ${styles.sheet}`} ref={ref} role="dialog" aria-modal="true" aria-label={copy.rankings.share} tabIndex={-1}>
        <div className={`sm-sheet-body ${styles.body}`}>
        {/* The card is laid out at its real 1179 x 1440 and scaled down by a
           transform just for this preview. renderRankingsImage undoes the
           transform on the copy it draws from (data-share-frame/-card), so the
           exported picture is full size whatever the phone. */}
        <div className={styles.frame} data-share-frame style={{ width: SHARE_CARD_W * scale, height: height * scale }}>
          <div className={styles.card} ref={cardRef} data-share-card style={{ height, transform: `scale(${scale})` }}>
            <div className={styles.glow} />
            {photo ? (
              <div className={styles.photo}>
                <img className={styles.photoImg} src={photo} alt="" />
                <div className={styles.photoFadeSide} />
                <div className={styles.photoFadeBottom} />
              </div>
            ) : (
              // no photo picked: the leader's initials, huge and faint, in its place
              leader && (
                <div className={styles.ghost}>
                  <span data-xfix>{leader.initials}</span>
                </div>
              )
            )}

            <div className={styles.header}>
              <div className={styles.logo}>
                <img className={styles.logoImg} src={`${import.meta.env.BASE_URL}gobadmin-logo.png`} alt="GoBadmin" />
              </div>
              <div className={styles.title}>
                <span className={styles.titleLine} data-xfix>
                  {early ? "EARLY" : `TOP ${top.length}`}
                </span>
                <span className={`${styles.titleLine} ${styles.titleAccent}`} data-xfix>
                  {early ? "STANDINGS" : "RANKINGS"}
                </span>
              </div>
              <div className={styles.pill}>
                <span className={styles.pillText} data-xfix>
                  Mabar · {date} · {title}
                </span>
              </div>
            </div>

            <div className={styles.panel}>
              <Shape points="0,0 100,0 91,100 0,100" fill="#101E2F" />
            </div>

            <div className={styles.columns}>
              <div className={styles.rankCol} />
              <div className={styles.colPlayer} data-xfix>
                Player
              </div>
              <div className={styles.colRate}>
                <span className={styles.colRateText} data-xfix>
                  Score
                </span>
              </div>
            </div>

            <div className={`${styles.list} ${compact ? styles.compact : ""}`} style={{ gap: rowGap }}>
              {top.map((r) => {
                const first = r.rank === 1;
                // the filled part of the score cell can't start left of its slanted edge
                const fillTo = Math.max(7, Math.min(100, r.score));
                return (
                  <div className={styles.row} key={r.rank}>
                    <div className={styles.rankCol}>
                      {first && <img className={styles.crown} src={CROWN_IMAGE} alt="" />}
                      <div className={`${styles.rank} ${first ? styles.rankFirst : ""}`} data-xfix>
                        {r.rank}
                      </div>
                    </div>
                    <div className={styles.rowMain}>
                      <div className={styles.nameBar}>
                        <Shape points="0,0 100,0 98.5,100 0,100" fill="#FFFFFF" opacity={first ? 1 : 0.06} />
                        <span className={styles.avatar}>
                          <span className={styles.avatarText} data-xfix>
                            {r.initials}
                          </span>
                        </span>
                        <span className={`${styles.name} ${first ? styles.nameFirst : ""}`} data-xfix>
                          {shortName(r.name, 18)}
                        </span>
                        {first && (
                          // the pill is a plain box and only the text inside is lifted:
                          // lifting the box itself clipped its bottom in the export
                          <span className={styles.mvp}>
                            <span className={styles.mvpText} data-xfix>
                              MVP
                            </span>
                          </span>
                        )}
                      </div>
                      <div className={styles.winCell}>
                        <Shape points="7,0 100,0 100,100 0,100" fill="#FFFFFF" opacity={0.12} />
                        {r.score > 0 && <Shape points={`7,0 ${fillTo},0 ${fillTo},100 0,100`} fill="#FF4A1A" />}
                        <div className={styles.pct} data-xfix>
                          {r.score}
                        </div>
                        <div className={styles.record} data-xfix>
                          {r.wins}W–{r.losses}L
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className={styles.chip}>
              <span data-xfix>
                {title} · {playersCount} players · {matchesCompleted} matches
              </span>
            </div>
            <div className={styles.cta}>
              <span data-xfix>Follow @gobadmin for the next Mabar →</span>
            </div>
            <div className={styles.bar} />
          </div>
        </div>

        <div className={styles.photoRow}>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            aria-label={copy.share.addPhoto}
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onPickPhoto(file);
              e.target.value = ""; // picking the same photo again should still fire
            }}
          />
          <button className={`sm-btn sm-btn-secondary ${styles.photoBtn}`} onClick={() => fileInput.current?.click()}>
            {photo ? copy.share.changePhoto : copy.share.addPhoto}
          </button>
          {photo && (
            <button className={`sm-btn sm-btn-secondary ${styles.photoBtn}`} onClick={onClearPhoto}>
              {copy.share.removePhoto}
            </button>
          )}
        </div>
        <button className="sm-link" onClick={onOpenImage}>
          {copy.share.notSaving}
        </button>
        </div>
        <div className="sm-sheet-foot">
          <button className="sm-btn sm-btn-secondary sm-btn-grow" onClick={close}>
            {copy.share.close}
          </button>
          <button className={`sm-btn sm-btn-primary ${styles.downloadBtn}`} onClick={download}>
            {copy.share.saveImage}
          </button>
        </div>
      </div>
    </div>
  );
}
