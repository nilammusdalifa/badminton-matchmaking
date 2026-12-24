import { useEffect, useId, useRef } from "react";

/** Open dialogs, oldest first. Escape closes only the one on top (a
 * confirmation over the score sheet, say), never both at once. */
const openDialogs: object[] = [];

/** What every pop-up needs for keyboards and screen readers: Escape closes it,
 * focus moves into it when it opens and goes back where it was when it closes,
 * and an id for the title that names it (`aria-labelledby`). Spread the ref on
 * the element that carries `role="dialog"` and `tabIndex={-1}`. Call it before
 * any early `return null`, so the hook runs on every render. */
export function useDialog<T extends HTMLElement = HTMLDivElement>(open: boolean, onClose: () => void) {
  const ref = useRef<T>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const me = {};
    openDialogs.push(me);
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || openDialogs[openDialogs.length - 1] !== me) return;
      e.preventDefault();
      closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      openDialogs.splice(openDialogs.indexOf(me), 1);
      const lost = document.activeElement === document.body || document.activeElement === null || !!el?.contains(document.activeElement);
      if (lost && before && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [open]);

  return { ref, titleId };
}
