import { useCallback, useEffect, useState } from "react";
import type { SavedView } from "./types";

// Views live in this browser only; there is no saved-view store on the server.
export function useSavedViews(storageKey: string) {
  const [views, setViews] = useState<SavedView[]>([]);
  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      setViews(Array.isArray(stored) ? (stored as SavedView[]).filter((v) => v?.id && v.view?.columnKeys && v.filters) : []);
    } catch {
      setViews([]);
    }
  }, [storageKey]);

  /** False when the browser refuses storage, so the screen can say the view will not last. */
  const save = useCallback(
    (next: SavedView[]) => {
      setViews(next);
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
        return true;
      } catch {
        return false;
      }
    },
    [storageKey],
  );
  return { views, save };
}
