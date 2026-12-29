import { Dialog as AstryxDialog, DialogHeader as AstryxDialogHeader } from "@astryxdesign/core/Dialog";
import { cloneElement, createContext, type ReactElement, type ReactNode, useContext } from "react";

// The Astryx dialog behind the parts the pages already compose.
type State = { open: boolean; setOpen: (open: boolean) => void; locked: boolean };
const Context = createContext<State>({ open: false, setOpen: () => {}, locked: false });

// `locked` holds a one-time secret or a running action: Esc, outside click and the close button do nothing.
export function Dialog({ open, onOpenChange, locked = false, children }: { open: boolean; onOpenChange: (open: boolean) => void; locked?: boolean; children: ReactNode }) {
  return <Context.Provider value={{ open, setOpen: onOpenChange, locked }}>{children}</Context.Provider>;
}

export function DialogContent({ className, children, width, purpose }: { className?: string; children: ReactNode; width?: number; purpose?: "form" | "info" }) {
  const { open, setOpen, locked } = useContext(Context);
  return (
    <AstryxDialog
      isOpen={open}
      onOpenChange={(next: boolean) => !locked && setOpen(next)}
      purpose={locked ? "required" : (purpose ?? "info")}
      width={width ?? (className?.includes("max-w-2xl") ? 672 : 416)}
      maxHeight="85dvh"
    >
      {open ? <div className="grid gap-4">{children}</div> : null}
    </AstryxDialog>
  );
}

export function DialogHeader({ children }: { children: ReactNode }) {
  return <div className="grid gap-1">{children}</div>;
}

export function DialogTitle({ children }: { children: ReactNode }) {
  const { setOpen, locked } = useContext(Context);
  return <AstryxDialogHeader title={children} onOpenChange={locked ? undefined : setOpen} />;
}

export function DialogDescription({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

export function DialogFooter({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap justify-end gap-2">{children}</div>;
}

export function DialogClose({ render, children }: { render: ReactElement<{ onClick?: () => void; children?: ReactNode }>; children?: ReactNode }) {
  const { setOpen } = useContext(Context);
  return cloneElement(render, { onClick: () => setOpen(false) }, children ?? render.props.children);
}
