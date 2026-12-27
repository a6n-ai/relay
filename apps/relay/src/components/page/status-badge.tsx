import { Badge } from "@foundry/ui/admin/badge";

export const STATUS = {
  pending: { tone: "warning", label: "Pending" },
  verified: { tone: "success", label: "Verified" },
  failed: { tone: "danger", label: "Failed" },
  queued: { tone: "info", label: "Queued" },
  sent: { tone: "success", label: "Sent" },
  opened: { tone: "success", label: "Opened" },
  suppressed: { tone: "neutral", label: "Suppressed" },
  unsubscribed: { tone: "neutral", label: "Unsubscribed" },
  subscribed: { tone: "success", label: "Subscribed" },
  draft: { tone: "neutral", label: "Draft" },
  scheduled: { tone: "info", label: "Scheduled" },
  sending: { tone: "info", label: "Sending" },
  paused: { tone: "warning", label: "Paused" },
  cancelled: { tone: "neutral", label: "Cancelled" },
  accepted: { tone: "success", label: "Accepted" },
  expired: { tone: "neutral", label: "Expired" },
  invited: { tone: "info", label: "Invited" },
  active: { tone: "success", label: "Active" },
  suspended: { tone: "danger", label: "Suspended" },
  approved: { tone: "success", label: "Approved" },
  declined: { tone: "neutral", label: "Declined" },
  disabled: { tone: "neutral", label: "Off" },
  disconnected: { tone: "danger", label: "Disconnected" },
} as const;

// Inbound rows are stored as "sent"; the operator sees what happened to them, which is receipt.
export function StatusBadge({ status, direction }: { status: keyof typeof STATUS; direction?: string }) {
  if (direction === "in") return <Badge variant="success">Received</Badge>;
  return <Badge variant={STATUS[status].tone}>{STATUS[status].label}</Badge>;
}
