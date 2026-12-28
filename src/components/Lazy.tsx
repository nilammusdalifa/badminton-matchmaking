import { Component, Suspense, type ReactNode } from "react";
import { copy } from "../lib/copy";
import styles from "./Lazy.module.css";

interface BoundaryProps {
  children: ReactNode;
  onReload: () => void;
}

/** Catches a part of the app that could not be fetched, so a weak connection shows a message instead of a blank page. */
class LoadFailure extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className={styles.failed} role="alert">
        <span>{copy.lazy.failed}</span>
        <button type="button" className="sm-btn sm-btn-primary sm-btn-small" onClick={this.props.onReload}>
          {copy.lazy.reload}
        </button>
      </div>
    );
  }
}

/** Wraps a part of the app that is fetched only when it is first needed (`lazy(() => import(...))`). */
export function Lazy({ children, fallback = null, onReload = () => window.location.reload() }: { children: ReactNode; fallback?: ReactNode; onReload?: () => void }) {
  return (
    <LoadFailure onReload={onReload}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </LoadFailure>
  );
}
