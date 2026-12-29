import { Component, Suspense, type ReactNode, useEffect, useState } from "react";
import { copy } from "../lib/copy";
import styles from "./Lazy.module.css";

interface BoundaryProps {
  children: ReactNode;
  onRetry?: () => void;
  onReload: () => void;
}

/** Whether the phone says it has a connection, kept up to date while the message is on screen. */
function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

function Failed({ onTryAgain, onReload }: { onTryAgain: () => void; onReload: () => void }) {
  const online = useOnline();
  return (
    <div className={styles.failed} role="alert">
      <span className={styles.message}>{copy.lazy.failed}</span>
      <span className={styles.buttons}>
        <button type="button" className={`sm-btn sm-btn-primary sm-btn-small ${styles.button}`} onClick={onTryAgain}>
          {copy.lazy.tryAgain}
        </button>
        {/* A full reload is for when there is a connection and the part is still missing (a new version was published). */}
        {online && (
          <button type="button" className={`sm-btn sm-btn-small ${styles.button}`} onClick={onReload}>
            {copy.lazy.reload}
          </button>
        )}
      </span>
    </div>
  );
}

/** Catches a part of the app that could not be fetched, so a weak connection shows a message instead of a blank page. */
class LoadFailure extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  private tryAgain = () => {
    this.props.onRetry?.();
    this.setState({ failed: false });
  };
  render() {
    if (!this.state.failed) return this.props.children;
    return <Failed onTryAgain={this.tryAgain} onReload={this.props.onReload} />;
  }
}

/** Wraps a part of the app that is fetched only when it is first needed (a `lazyPart`). `onRetry` is that part's `retry`:
 * Try again fetches only that part again, without reloading the app. */
export function Lazy({ children, fallback = null, onRetry, onReload = () => window.location.reload() }: { children: ReactNode; fallback?: ReactNode; onRetry?: () => void; onReload?: () => void }) {
  return (
    <LoadFailure onRetry={onRetry} onReload={onReload}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </LoadFailure>
  );
}
