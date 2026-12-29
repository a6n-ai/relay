import { TextInput } from "@astryxdesign/core/TextInput";
import { typedHint, typedMatches } from "@foundry/ui/admin/confirm-dialog";
import { type ReactNode, useState } from "react";
import { errorText } from "../lib/error-text";
import { Button } from "../kit/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "../kit/dialog";
import { showError } from "../kit/toast";

export { confirmReady, typedHint, typedMatches } from "@foundry/ui/admin/confirm-dialog";

// Pass open and onOpenChange to drive it from outside (a router blocker); omit trigger then.
// The dialog stays open while onConfirm runs. Cancel takes the first focus, so Enter never confirms by accident.
// typed: the exact text to type, case-sensitive.
export function ConfirmDialog({ trigger, title, description, confirmLabel, dismissLabel = "Cancel", destructive = true, typed, onConfirm, open, onOpenChange, children, confirmDisabled = false }: {
  trigger?: string;
  title: string;
  description?: string;
  confirmLabel: string;
  dismissLabel?: string;
  destructive?: boolean;
  typed?: string;
  onConfirm: () => Promise<void>;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
  confirmDisabled?: boolean;
}) {
  const [inner, setInner] = useState(false);
  const [pending, setPending] = useState(false);
  const [text, setText] = useState("");
  const isOpen = open ?? inner;
  const ready = !confirmDisabled && typedMatches(typed, text);
  const hint = typed === undefined ? undefined : typedHint(typed, text);

  function setOpen(next: boolean) {
    if (!next) setText("");
    setInner(next);
    onOpenChange?.(next);
  }

  async function confirm() {
    if (!ready || pending) return;
    setPending(true);
    try {
      await onConfirm();
      setPending(false);
      setOpen(false);
    } catch (err) {
      setPending(false);
      showError(errorText(err));
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={setOpen} locked={pending}>
      {trigger === undefined ? null : (
        <Button variant="outline" onClick={() => setOpen(true)}>
          {trigger}
        </Button>
      )}
      <DialogContent purpose="form">
        <DialogTitle>{title}</DialogTitle>
        {description ? <DialogDescription>{description}</DialogDescription> : null}
        {children}
        {typed === undefined ? null : (
          <TextInput
            label={`Type ${typed} to confirm`}
            description={hint}
            value={text}
            onChange={(value) => setText(value)}
            onEnter={() => void confirm()}
            autoComplete="off"
            hasSpellCheck={false}
            width="100%"
          />
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={pending} data-autofocus="" onClick={() => setOpen(false)}>
            {dismissLabel}
          </Button>
          <Button variant={destructive ? "destructive" : "default"} disabled={!ready || pending} loading={pending} onClick={() => void confirm()}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
