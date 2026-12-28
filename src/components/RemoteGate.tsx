import { useState } from "react";
import { AppIcon } from "./AppIcon";
import { copy } from "../lib/copy";
import { isPinLength, PIN_DIGITS } from "../lib/pin";
import type { SessionStore } from "../hooks/useSessionStore";
import styles from "./RemoteGate.module.css";

type RemoteProps = SessionStore["remote"];

/** The card every gate screen sits on, with the app's mark on top so a shared
 * link opens on something recognisable. */
function GateCard({ children }: { children: React.ReactNode }) {
  return (
    <main className={styles.wrap}>
      <div className={styles.card}>
        <div className={styles.mark}>
          <AppIcon size={30} />
        </div>
        {children}
      </div>
    </main>
  );
}

/** Everything shown before the live session itself, for someone who opened
 * a shared `?view=` link: choosing Player vs. Umpire, entering the Umpire
 * PIN, and the brief "connecting" window while the first Firebase snapshot
 * arrives. Returns null once there's nothing left to gate on. */
export function RemoteGate({ role, roleStep, pinError, checking, connected, missing, sessionLabel, chooseRole, submitPin, back, retry, firebaseConfigured }: RemoteProps) {
  const [pin, setPin] = useState("");

  if (!firebaseConfigured) {
    return (
      <GateCard>
        <div className={styles.title}>{copy.gate.notSetUpTitle}</div>
        <div className={styles.body}>{copy.gate.notSetUpBody}</div>
      </GateCard>
    );
  }

  if (!role) {
    const name = sessionLabel?.name.trim() ?? "";
    const named = name !== "" && name !== copy.defaultSessionName;
    const schedule = sessionLabel?.schedule.trim() ?? "";
    const title = named ? copy.gate.joinNamed(name) : copy.gate.joinTitle;
    if (roleStep !== "choose") {
      const canSubmit = isPinLength(pin) && !checking;
      return (
        <GateCard>
          <div className={styles.kicker}>{title}</div>
          <div className={styles.title}>{copy.gate.pinTitle}</div>
          <div className={styles.body}>{copy.gate.pinBody}</div>
          {/* A form, so the keyboard's Go / Enter key submits the PIN. */}
          <form
            className={styles.buttons}
            onSubmit={(e) => {
              e.preventDefault();
              if (canSubmit) submitPin(pin);
            }}
          >
            <input
              className={styles.pinInput}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              enterKeyHint="go"
              maxLength={PIN_DIGITS}
              placeholder={copy.gate.pinPlaceholder}
              aria-label={copy.gate.pinLabel}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            />
            {pinError && (
              <div className={styles.error} role="alert">
                {pinError}
              </div>
            )}
            <button type="submit" className="sm-btn sm-btn-primary sm-btn-block" disabled={!canSubmit}>
              {checking ? copy.gate.checking : copy.gate.continueAsUmpire}
            </button>
            <button type="button" className="sm-btn sm-btn-ghost sm-btn-block" onClick={back}>
              {copy.gate.back}
            </button>
          </form>
        </GateCard>
      );
    }
    return (
      <GateCard>
        <div className={styles.title}>{title}</div>
        {named && schedule && <div className={styles.schedule}>{schedule}</div>}
        <div className={styles.body}>{copy.gate.joinBody}</div>
        <div className={styles.buttons}>
          <button className={`sm-btn sm-btn-primary ${styles.choice}`} onClick={() => chooseRole("player")}>
            <span className={styles.btnTitle}>{copy.gate.watch}</span>
            <span className={styles.btnSub}>{copy.gate.watchSub}</span>
          </button>
          <button className={`sm-btn sm-btn-secondary ${styles.choice}`} onClick={() => chooseRole("umpire")}>
            <span className={styles.btnTitle}>{copy.gate.umpire}</span>
            <span className={styles.btnSub}>{copy.gate.umpireSub}</span>
          </button>
        </div>
      </GateCard>
    );
  }

  if (!connected) {
    return (
      <GateCard>
        <div className={styles.body} role="status">
          {copy.gate.connecting}
        </div>
      </GateCard>
    );
  }

  if (missing) {
    return (
      <GateCard>
        <div className={styles.title}>{copy.gate.notFoundTitle}</div>
        <div className={styles.body}>{copy.gate.notFoundBody}</div>
        <div className={styles.buttons}>
          <button type="button" className="sm-btn sm-btn-primary sm-btn-block" onClick={retry}>
            {copy.gate.tryAgain}
          </button>
        </div>
      </GateCard>
    );
  }

  return null;
}
