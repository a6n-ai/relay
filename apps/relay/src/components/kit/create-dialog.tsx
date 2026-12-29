import { type ReactNode, useState } from "react";
import { Button } from "./button";
import { Dialog, DialogContent, DialogTitle } from "./dialog";

// lock(true) while a one-time secret is showing: only Done closes it.
export function CreateDialog({ trigger, title, open: controlled, onOpenChange, children }: { trigger?: string; title: string; open?: boolean; onOpenChange?: (open: boolean) => void; children: (done: () => void, lock: (locked: boolean) => void) => ReactNode }) {
  const [inner, setInner] = useState(false);
  const [locked, setLocked] = useState(false);
  const open = controlled ?? inner;
  const setOpen = (next: boolean) => {
    setInner(next);
    onOpenChange?.(next);
  };
  const done = () => {
    setLocked(false);
    setOpen(false);
  };
  return (
    <Dialog open={open} onOpenChange={setOpen} locked={locked}>
      {trigger ? <Button onClick={() => setOpen(true)}>{trigger}</Button> : null}
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        {children(done, setLocked)}
      </DialogContent>
    </Dialog>
  );
}
