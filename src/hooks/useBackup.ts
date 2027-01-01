// "Save a backup" and "Restore from backup" for the phone's library: one JSON file, through the phone's share
// sheet where it can, otherwise as a download. A restore is checked and shown first, and only merged after a yes.
import { useCallback, useState } from "react";
import { copy } from "../lib/copy";
import { type CostBook, mergeCostBooks, sameCostBook } from "../lib/costs";
import type { Library } from "../lib/library";
import { alignCosts, applyRestore, backupFileName, buildBackup, parseBackup, planRestore, sameNameSwap, type RestorePlan } from "../lib/libraryImport";

export interface PendingRestore {
  fileName: string;
  plan: RestorePlan;
  /** Items in the file that couldn't be read and are left out. */
  skipped: number;
  /** True when restoring changes nothing. */
  nothing: boolean;
}

function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

function download(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const isNothing = (plan: RestorePlan) => Object.values(plan.regulars).every((n) => n === 0) && Object.values(plan.sessions).every((n) => n === 0);

/** The phone's costs, when it has any to keep: they go in the backup, and a restore joins the file's costs in. */
export interface BackupCosts {
  book: CostBook;
  update: (change: (book: CostBook) => CostBook) => void;
}

export function useBackup(library: Library, update: (change: (lib: Library) => Library) => void, showToast: (msg: string) => void, costs?: BackupCosts | null) {
  const [pending, setPending] = useState<{ view: PendingRestore; incoming: Library; costs: CostBook } | null>(null);

  const save = useCallback(async () => {
    const now = Date.now();
    const file = new File([buildBackup(library, now, costs?.book)], backupFileName(now), { type: "application/json" });
    try {
      if (typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: file.name });
      } else {
        download(file);
      }
      showToast(copy.library.backupSaved);
    } catch (err) {
      // closing the share sheet is not a failure
      if (err && typeof err === "object" && (err as { name?: string }).name === "AbortError") return;
      showToast(copy.library.backupFailed);
    }
  }, [library, costs?.book, showToast]);

  const chooseFile = useCallback(
    async (file: File) => {
      let text: string;
      try {
        text = await readFileText(file);
      } catch {
        showToast(copy.library.restoreUnreadable);
        return;
      }
      const parsed = parseBackup(text);
      if (!parsed.ok) {
        showToast(parsed.reason === "newer" ? copy.library.restoreNewer : copy.library.restoreNotBackup);
        return;
      }
      const plan = planRestore(library, parsed.library);
      // the file's people are the ones here when they share a name, so who paid goes with the right person
      const incomingCosts = alignCosts(parsed.costs, sameNameSwap(library, parsed.library));
      const newCosts = !!costs && !sameCostBook(mergeCostBooks(costs.book, incomingCosts), costs.book);
      setPending({ view: { fileName: file.name, plan, skipped: parsed.skipped, nothing: isNothing(plan) && !newCosts }, incoming: parsed.library, costs: incomingCosts });
    },
    [library, costs, showToast],
  );

  const confirm = useCallback(() => {
    if (!pending) return;
    update((lib) => applyRestore(lib, pending.incoming));
    costs?.update((book) => mergeCostBooks(book, pending.costs));
    setPending(null);
    showToast(copy.library.restoreDone);
  }, [pending, update, costs, showToast]);

  const cancel = useCallback(() => setPending(null), []);

  return { save, chooseFile, pending: pending?.view ?? null, confirm, cancel };
}
