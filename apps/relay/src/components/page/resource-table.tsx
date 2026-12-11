import { type Column, ResourceTable as KitResourceTable } from "@foundry/ui/admin/resource-table";
import type { ReactNode } from "react";
import type { FileRouteTypes } from "../../routeTree.gen";
import { fillPath } from "../lib/path";
import { type RowAction, toKitActions } from "./row-menu";

export { CellWhen, type Column } from "@foundry/ui/admin/resource-table";

type RowHref = {
  to: FileRouteTypes["to"];
  params?: Record<string, string>;
  search?: Record<string, unknown> | ((prev: Record<string, unknown>) => Record<string, unknown>);
};

type Props<T> = {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  empty: ReactNode;
  offset?: number;
} & (
  | { rowHref?: undefined; menu?: undefined; rowLabel?: (row: T) => string }
  // rowLabel is the record's name: the kit reads it out as "Open <name>" and "<name> actions".
  | { rowHref?: (row: T) => RowHref; menu?: (row: T) => RowAction[]; rowLabel: (row: T) => string }
);

export function ResourceTable<T>({ rowHref, menu, rowLabel, ...props }: Props<T>) {
  const links = {
    rowLabel,
    rowHref:
      rowHref &&
      ((row: T) => {
        const { to, params, search } = rowHref(row);
        return { to: fillPath(to, params), search: search as Record<string, unknown> | undefined };
      }),
    menu: menu && ((row: T) => toKitActions(menu(row))),
  };
  return <KitResourceTable {...props} {...(links as { rowLabel: (row: T) => string })} />;
}
