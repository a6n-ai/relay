import type { RowAction } from "../page/row-menu";

// Only email messages have a page to open.
export const hasMessagePage = (event: string | undefined) => !event?.startsWith("whatsapp.");

export function deliveryActions(
  row: { status: string; event?: string; messageId?: string | null },
  canWrite: boolean,
  onRetry?: () => void,
): RowAction[] {
  const actions: RowAction[] = [];
  if (row.messageId && hasMessagePage(row.event)) actions.push({ label: "Open message", to: "/messages/$messageId", params: { messageId: row.messageId } });
  actions.push({ label: "Retry", hidden: !(canWrite && row.status === "failed"), onSelect: onRetry });
  return actions;
}
