"use client";

import { useEffect, useState } from "react";

// Owner 2026-11-27: after a removal in the editor (a block, a section, a subsection, a card, a phrase, a row…) a small toast «Удалено · Вернуть» stays
// for about six seconds; «Вернуть» is the editor's own undo step (as Ctrl+Z) for that removal. One component for the whole editor: every remove button
// (LiveRemove, ConfirmRemoveButton) calls announceRemoval(), the editor mounts one RemovedToast. The toast goes as soon as the draft changes after the
// removal (another edit, an undo), so «Вернуть» never undoes something else.

export const removedToastCopy = { removed: "Удалено", undo: "Вернуть" } as const;
export const REMOVED_TOAST_MS = 6000;
const EVENT = "portia-editor-removed";

/** Called by a remove button right after its change of the draft. */
export function announceRemoval() {
  window.dispatchEvent(new Event(EVENT));
}

export function RemovedToast<T>({ draft, onUndo }: { draft: T; onUndo: () => void }) {
  // `after` is the draft the removal made (null until the next render shows it); a stamp restarts the timer for a second removal.
  const [toast, setToast] = useState<{ stamp: number; after: T | null } | null>(null);
  useEffect(() => {
    const show = () => setToast({ stamp: Date.now(), after: null });
    window.addEventListener(EVENT, show);
    return () => window.removeEventListener(EVENT, show);
  }, []);
  // Derived from the draft while rendering: the first draft after the announcement is the removal's own; any later one ends the toast.
  if (toast && toast.after === null) setToast({ ...toast, after: draft });
  else if (toast && toast.after !== null && toast.after !== draft) setToast(null);
  const stamp = toast?.stamp;
  useEffect(() => {
    if (stamp === undefined) return;
    const timer = window.setTimeout(() => setToast((current) => (current?.stamp === stamp ? null : current)), REMOVED_TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [stamp]);
  if (!toast) return null;
  return <div className="removed-toast" role="status">
    <span>{removedToastCopy.removed}</span>
    <button type="button" className="secondary-control" onClick={() => { setToast(null); onUndo(); }}>{removedToastCopy.undo}</button>
  </div>;
}
