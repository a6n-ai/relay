import { ConfirmDialog as KitConfirmDialog } from "@foundry/ui/admin/confirm-dialog";
import type { ComponentProps } from "react";
import { errorText } from "../lib/error-text";

export { confirmReady, typedHint, typedMatches } from "@foundry/ui/admin/confirm-dialog";

// The kit shows a failure's own message; this keeps raw server text off the screen.
export function ConfirmDialog({ onConfirm, ...props }: ComponentProps<typeof KitConfirmDialog>) {
  return (
    <KitConfirmDialog
      {...props}
      onConfirm={() =>
        onConfirm().catch((err: unknown) => {
          throw new Error(errorText(err), { cause: err });
        })
      }
    />
  );
}
