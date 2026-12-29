import { Banner } from "@astryxdesign/core/Banner";
import { type ComponentProps, type ReactNode } from "react";

const STATUS = { default: "info", secondary: "info", success: "success", warning: "warning", error: "error" } as const;

export function Note({ variant = "default", action, children, className, role }: { variant?: keyof typeof STATUS; fill?: boolean; action?: ReactNode; children?: ReactNode; className?: string; role?: string }) {
  return <Banner status={STATUS[variant]} title={children} endContent={action} className={className} role={role ?? (variant === "error" ? "alert" : "note")} />;
}
export const NoteContent = (props: ComponentProps<"div">) => <div {...props} />;
export const NoteLabel = (props: ComponentProps<"strong">) => <strong {...props} className="mr-1" />;
export const NoteAction = (props: ComponentProps<"div">) => <div {...props} />;
