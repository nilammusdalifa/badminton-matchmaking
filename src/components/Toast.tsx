import styles from "./Toast.module.css";

/** `aboveSheet`: a sheet is open, so the message moves to the top of the screen instead of covering the sheet's text and buttons. */
export function Toast({ message, aboveSheet = false }: { message: string | null; aboveSheet?: boolean }) {
  if (!message) return null;
  return (
    <div className={`${styles.toast} ${aboveSheet ? styles.top : ""}`} data-placement={aboveSheet ? "top" : "bottom"}>
      {message}
    </div>
  );
}
