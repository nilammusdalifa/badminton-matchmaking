// "Save a backup" and "Restore from backup" for the phone's library: one JSON file, through the phone's share
// sheet where it can, otherwise as a download. A restore is checked and shown first, and only merged after a yes.
import { useCallback, useState } from "react";
import { copy } from "../lib/copy";
import type { Library } from "../lib/library";
import { applyRestore, backupFileName, buildBackup, parseBackup, planRestore, type RestorePlan } from "../lib/libraryImport";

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

export function useBackup(library: Library, update: (change: (lib: Library) => Library) => void, showToast: (msg: string) => void) {
  const [pending, setPending] = useState<{ view: PendingRestore; incoming: Library } | null>(null);

  const save = useCallback(async () => {
    const now = Date.now();
    const file = new File([buildBackup(library, now)], backupFileName(now), { type: "application/json" });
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
  }, [library, showToast]);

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
      setPending({ view: { fileName: file.name, plan, skipped: parsed.skipped, nothing: isNothing(plan) }, incoming: parsed.library });
    },
    [library, showToast],
  );

  const confirm = useCallback(() => {
    if (!pending) return;
    update((lib) => applyRestore(lib, pending.incoming));
    setPending(null);
    showToast(copy.library.restoreDone);
  }, [pending, update, showToast]);

  const cancel = useCallback(() => setPending(null), []);

  return { save, chooseFile, pending: pending?.view ?? null, confirm, cancel };
}
