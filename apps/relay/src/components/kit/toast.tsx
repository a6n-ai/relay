import { useToast } from "@astryxdesign/core/Toast";
import { showError as sonnerError, toast as sonner } from "@foundry/ui/toast";
import { type ReactNode, useEffect } from "react";

// Console messages go to Astryx toasts, which sit above its dialogs. Screens outside the console keep the old toaster.
type Show = ReturnType<typeof useToast>;
type Options = { description?: ReactNode; id?: string | number };
let show: Show | null = null;

export function ToastBridge() {
  const toastFn = useToast();
  useEffect(() => {
    show = toastFn;
    return () => void (show = null);
  }, [toastFn]);
  return null;
}

// An error has to be read, not just noticed, and failing the same way twice refreshes one toast.
const ERROR_MS = 10_000;

function send(kind: "info" | "error" | "success", message: ReactNode, options: Options = {}) {
  if (!show) {
    const fallback = options as Parameters<typeof sonner>[1];
    return void (kind === "info" ? sonner(message as string, fallback) : sonner[kind](message as string, fallback));
  }
  const body = options.description ? (
    <span className="grid">
      <span>{message}</span>
      <span className="opacity-80">{options.description}</span>
    </span>
  ) : (
    message
  );
  const id = options.id ?? (kind === "error" && typeof message === "string" ? `error:${message}` : undefined);
  show({ body, type: kind === "error" ? "error" : "info", autoHideDuration: kind === "error" ? ERROR_MS : undefined, uniqueID: id === undefined ? undefined : String(id) });
}

export const toast = Object.assign((message: ReactNode, options?: Options) => send("info", message, options), {
  success: (message: ReactNode, options?: Options) => send("success", message, options),
  error: (message: ReactNode, options?: Options) => send("error", message, options),
});

/** Shows a failure as an error toast. Empty messages show nothing, so a result's `error` can be passed as is. */
export function showError(message: ReactNode) {
  if (!message) return;
  if (show) send("error", message);
  else sonnerError(message);
}
