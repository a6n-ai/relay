import { type RowAction as KitRowAction, RowMenu as KitRowMenu } from "@foundry/ui/admin/row-menu";
import type { FileRouteTypes } from "../../routeTree.gen";
import { fillPath } from "../lib/path";

export type RowAction = Omit<KitRowAction, "to"> & { to?: FileRouteTypes["to"]; params?: Record<string, string> };

export const toKitActions = (actions: RowAction[]): KitRowAction[] => actions.map(({ to, params, ...action }) => ({ ...action, to: to && fillPath(to, params) }));

export function RowMenu({ actions, label }: { actions: RowAction[]; label: string }) {
  return <KitRowMenu actions={toKitActions(actions)} label={label} />;
}
