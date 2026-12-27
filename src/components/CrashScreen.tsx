import { Component, type ErrorInfo, type ReactNode } from "react";
import { copy } from "../lib/copy";
import styles from "./CrashScreen.module.css";

/** Only this phone's copy of the night (and the base it was last in step with the server at). The link, the regulars,
 * the past sessions, the outbox, the account and the host seat all stay, and a live night comes back from the server. */
const NIGHT_KEYS = ["smashmatch.v1", "smashmatch.sync.v1"];

interface Props {
  children: ReactNode;
  /** Reloading the page; a parameter so a test can watch it. */
  reload?: () => void;
}
interface State {
  error: unknown;
  armed: boolean;
}

/** The words to show for whatever was thrown: an Error's message, or the value as text. */
const describe = (e: unknown): string => (e instanceof Error ? (e.message || e.name) : String(e));

/**
 * Around the whole app. If anything throws while the app opens or draws, the person sees what went wrong and two ways
 * out, instead of a blank page. Nothing is cleared without a second tap.
 */
export class CrashBoundary extends Component<Props, State> {
  state: State = { error: null, armed: false };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error ?? new Error("Unknown error") };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("SmashMatch crashed", error, info.componentStack);
  }

  private reload = () => (this.props.reload ?? (() => window.location.reload()))();

  private clear = () => {
    if (!this.state.armed) {
      this.setState({ armed: true });
      return;
    }
    for (const key of NIGHT_KEYS) {
      try {
        localStorage.removeItem(key);
      } catch {
        // Storage unavailable: there is nothing here to clear.
      }
    }
    this.reload();
  };

  render() {
    if (this.state.error === null) return this.props.children;
    return (
      <div className={styles.wrap} role="alert">
        <div className={styles.card}>
          <h1 className={styles.title}>{copy.crash.title}</h1>
          <p className={styles.lead}>{copy.crash.lead}</p>
          <div className={styles.detailLabel}>{copy.crash.detail}</div>
          <pre className={styles.detail}>{describe(this.state.error)}</pre>
          <button type="button" className={styles.primary} onClick={this.reload}>
            {copy.crash.reload}
          </button>
          <button type="button" className={styles.secondary} onClick={this.clear}>
            {this.state.armed ? copy.crash.clearSure : copy.crash.clear}
          </button>
          <p className={styles.hint}>{copy.crash.clearHint}</p>
        </div>
      </div>
    );
  }
}
