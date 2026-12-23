import { type RowAction as KitRowAction, RowMenu as KitRowMenu } from "@foundry/ui/admin/row-menu";
import type { LucideIcon } from "lucide-react";
import type { FileRouteTypes } from "../../routeTree.gen";
import { fillPath } from "../lib/path";

// An action with an icon can also sit in the row as an icon button (see ResourceTable's `quick`).
export type RowAction = Omit<KitRowAction, "to"> & { to?: FileRouteTypes["to"]; params?: Record<string, string>; icon?: LucideIcon };

export const toKitActions = (actions: RowAction[]): KitRowAction[] => actions.map(({ to, params, icon: _icon, ...action }) => ({ ...action, to: to && fillPath(to, params) }));

export function RowMenu({ actions, label }: { actions: RowAction[]; label: string }) {
  return <KitRowMenu actions={toKitActions(actions)} label={label} />;
}
