import { Badge } from "@foundry/ui/badge";

const STATUS = {
  queued: { tone: "info", label: "Queued" },
  sent: { tone: "success", label: "Sent" },
  failed: { tone: "danger", label: "Failed" },
  suppressed: { tone: "neutral", label: "Suppressed" },
  draft: { tone: "neutral", label: "Draft" },
  scheduled: { tone: "info", label: "Scheduled" },
  sending: { tone: "info", label: "Sending" },
  paused: { tone: "warning", label: "Paused" },
  cancelled: { tone: "neutral", label: "Cancelled" },
} as const;

export type Status = keyof typeof STATUS;

// Inbound rows are stored as "sent"; the operator sees what happened to them, which is receipt.
export function StatusBadge({ status, direction }: { status: Status; direction?: string }) {
  if (direction === "in") return <Badge variant="success">Received</Badge>;
  return <Badge variant={STATUS[status].tone}>{STATUS[status].label}</Badge>;
}

export const statusLabel = (status: Status): string => STATUS[status].label;
