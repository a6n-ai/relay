import { showError } from "@foundry/ui/toast";
import { type DependencyList, useEffect, useState } from "react";
import { errorText } from "./error-text";

// Loads data a form or panel needs after it mounts and drops the answer when the inputs changed or the page left. `null` skips the load.
// A failure is a toast, and `failed` lets the page show `LoadFailed` where the data would be.
export function useLoad<T>(
  load: (() => Promise<T>) | null,
  deps: DependencyList,
  { onData, onError, fallback }: { onData: (data: T) => void; onError?: () => void; fallback: string },
): { failed: boolean; retry: () => void } {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setFailed(false);
    if (!load) return;
    let live = true;
    load().then(
      (data) => live && onData(data),
      (err) => {
        if (!live) return;
        setFailed(true);
        onError?.();
        showError(errorText(err, fallback));
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller lists the inputs that restart the load
  }, [...deps, attempt]);
  return { failed, retry: () => setAttempt((n) => n + 1) };
}
