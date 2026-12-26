import { ValidationError } from "@foundry/commons/errors";
import { ConfirmDialog as KitConfirmDialog } from "@foundry/ui/admin/confirm-dialog";
import type { ComponentProps } from "react";
import { errorText } from "../lib/error-text";

export { confirmReady, typedHint, typedMatches } from "@foundry/ui/admin/confirm-dialog";

// The kit shows only a ValidationError's message, so the mapped copy is thrown as one.
export function ConfirmDialog({ onConfirm, ...props }: ComponentProps<typeof KitConfirmDialog>) {
  return (
    <KitConfirmDialog
      {...props}
      onConfirm={() =>
        onConfirm().catch((err: unknown) => {
          throw Object.assign(new ValidationError(errorText(err)), { cause: err });
        })
      }
    />
  );
}
