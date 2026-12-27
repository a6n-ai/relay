import { cn } from "@foundry/ui/cn";
import type { LucideIcon } from "lucide-react";
import Check from "lucide-react/icons/check";
import CheckCheck from "lucide-react/icons/check-check";
import CircleAlert from "lucide-react/icons/circle-alert";
import CircleHelp from "lucide-react/icons/circle-help";
import Clock from "lucide-react/icons/clock";

const TICKS: Record<string, { icon: LucideIcon; label: string; className?: string }> = {
  queued: { icon: Clock, label: "Sending" },
  sent: { icon: Check, label: "Sent" },
  delivered: { icon: CheckCheck, label: "Delivered" },
  read: { icon: CheckCheck, label: "Read", className: "text-info" },
  failed: { icon: CircleAlert, label: "Not sent", className: "text-destructive" },
  unknown: { icon: CircleHelp, label: "May not have been sent" },
};

// How far a message of ours got, in WhatsApp's own marks.
export function MessageTicks({ status }: { status: string | null }) {
  const tick = status ? TICKS[status] : undefined;
  if (!tick) return null;
  const Icon = tick.icon;
  return <Icon role="img" aria-label={tick.label} className={cn("size-4 shrink-0 text-muted-foreground", tick.className)} />;
}
