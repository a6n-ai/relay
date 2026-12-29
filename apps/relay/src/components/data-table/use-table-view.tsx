import { pixel, type TableColumn, type TablePlugin, useTableGroupedRows, useTableSelection, useTableSelectionState, useTableSortable, useTableStickyColumns } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { type ReactNode, useState } from "react";
import { styles } from "./styles";
import type { DataColumn, Row, StickyEdge, ViewState } from "./types";

// Row keys the grouping plugin gives its section headings.
const GROUP_ROW_KEY_PREFIX = "__group_";
const NO_ROWS: Data[] = [];
// Clicks on these are theirs; anywhere else on a row opens its details.
const OWN_CLICK = "input,button,a,select,textarea,label,[role=switch],[role=checkbox],[role=combobox],[role=menuitem]";

export type Data = Record<string, unknown> & { id: string };

type Options<T extends Row> = {
  /** Already filtered; sorting and grouping happen here, on the rows loaded. */
  rows: T[];
  columns: DataColumn<T>[];
  view: ViewState;
  rowLabel: (row: T) => string;
  /** The last cell of a row: its menu. */
  actions?: (row: T) => ReactNode;
  actionsWidth?: number;
  /** A click on a row opens its details. */
  openable?: boolean;
  selectable?: boolean;
  isCompact: boolean;
  phone: boolean;
};

// The table both list screens share: row numbers, sorting, ticking, grouping, frozen columns and the open row.
export function useTableView<T extends Row>({ rows, columns, view, rowLabel, actions, actionsWidth = 64, openable = true, selectable = true, isCompact, phone }: Options<T>) {
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<{ sortKey: string; direction: "ascending" | "descending" }[]>([]);

  // Columns in the reader's order. A saved view may name a column this screen no longer shows.
  const shown = (phone ? columns.filter((c) => c.phone).map((c) => c.key) : view.columnKeys).map((key) => columns.find((c) => c.key === key)).filter((c): c is DataColumn<T> => Boolean(c));
  const groupColumn = columns.find((c) => c.key === view.grouping && c.group);
  const groupOf = (row: T) => groupColumn?.group?.(row) ?? "";

  const sorted = [...rows].sort((a, b) => {
    const byGroup = groupOf(a).localeCompare(groupOf(b));
    if (byGroup) return byGroup;
    for (const { sortKey, direction } of sort) {
      const value = columns.find((c) => c.key === sortKey)?.sortValue;
      if (!value) continue;
      const [x, y] = [value(a), value(b)];
      const by = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
      if (by) return direction === "ascending" ? by : -by;
    }
    return 0;
  });
  // The plugins read `id` and hand the item back; the row itself rides along untouched.
  const data: Data[] = sorted.map((source) => ({ id: source.id, source }));
  const sourceOf = (item: Data) => item.source as T;
  // A row that filtering or a reload removed is no longer selected or open.
  const selected = sorted.filter((r) => selectedKeys.has(r.id));
  const active = sorted.find((r) => r.id === activeId) ?? null;

  const { selectionConfig } = useTableSelectionState({ data, idKey: "id", selectedKeys, setSelectedKeys });
  // Row background already means "open in the panel", so a ticked box must not claim it too.
  const selection = useTableSelection<Data>({ ...selectionConfig, getRowLabel: (item: Data) => rowLabel(sourceOf(item)), hasRowHighlight: false });
  const sortable = useTableSortable<Data>({ sort, onSortChange: setSort, allowUnsortedState: true, isMultiSortEnabled: true });
  const edge = (value: StickyEdge, fromEnd: boolean) => {
    const count = isCompact || value === "none" ? 0 : value === "one" ? 1 : 2;
    const keys = shown.map((c) => c.key);
    return count ? (fromEnd ? keys.slice(-count) : keys.slice(0, count)) : [];
  };
  const sticky = useTableStickyColumns<Data>({ startKeys: edge(view.stickyStart, false), endKeys: edge(view.stickyEnd, true) });
  const { plugin: groupPlugin, data: groupedRows, idKey: groupRowKey } = useTableGroupedRows<Data>({
    data: groupColumn ? data : NO_ROWS,
    groupBy: (item: Data) => groupOf(sourceOf(item)),
    collapsedGroups: collapsed,
    onToggleGroup: (key: string) =>
      setCollapsed((current) => {
        const next = new Set(current);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    getRowKey: (item: Data) => item.id,
    groupOrder: [...new Set(sorted.map(groupOf))],
  });
  const isHeading = (item: Data) => Boolean(groupColumn) && groupRowKey(item).startsWith(GROUP_ROW_KEY_PREFIX);
  // A section heading is a synthetic row: its cells are thrown away, and must not read fields it does not have.
  const grouped: TablePlugin<Data> = {
    ...groupPlugin,
    transformColumns: (cols) => cols.map((col) => (col.renderCell ? { ...col, renderCell: (item: Data) => (isHeading(item) ? null : col.renderCell!(item)) } : col)),
  };
  // A click on the row, not on a control in it, opens the details.
  const activation: TablePlugin<Data> = {
    transformBodyRow: (rowProps, item) => {
      if (isHeading(item)) return rowProps;
      const isActive = item.id === activeId;
      return {
        ...rowProps,
        htmlProps: {
          ...rowProps.htmlProps,
          tabIndex: 0,
          "aria-current": isActive ? true : undefined,
          onClick: (event) => {
            if (!(event.target as HTMLElement).closest(OWN_CLICK)) setActiveId(item.id);
          },
          onKeyDown: (event) => {
            if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
            event.preventDefault();
            setActiveId(item.id);
          },
        },
        xstyle: isActive ? [...rowProps.xstyle, styles.clickableRow, styles.activeRow] : [...rowProps.xstyle, styles.clickableRow],
      };
    },
  };

  const numbers = new Map(sorted.map((r, i) => [r.id, i + 1]));
  const tableColumns: TableColumn<Data>[] = [
    { key: "__index", header: "#", width: pixel(48), renderCell: (item) => <Text type="supporting" color="secondary" hasTabularNumbers>{numbers.get(item.id)}</Text> },
    ...shown.map((c): TableColumn<Data> => ({ key: c.key, header: c.header, width: c.width, align: c.align, sortable: Boolean(c.sortValue), renderCell: (item) => c.cell(sourceOf(item)) })),
    ...(actions ? [{ key: "__actions", header: "", width: pixel(actionsWidth), align: "end" as const, renderCell: (item: Data) => actions(sourceOf(item)) }] : []),
  ];

  return {
    sorted,
    selected,
    active,
    open: setActiveId,
    close: () => setActiveId(null),
    clearSelection: () => setSelectedKeys(new Set()),
    resetGroups: () => setCollapsed(new Set()),
    tableProps: {
      data: groupColumn ? groupedRows : data,
      columns: tableColumns,
      idKey: groupColumn ? groupRowKey : ("id" as const),
      density: view.density,
      dividers: "rows" as const,
      hasHover: true,
      // One line per cell, so every row is the same height.
      textOverflow: "truncate" as const,
      // A phone keeps its width for the name and status, so no tick boxes there.
      plugins: {
        ...(selectable && !phone ? { selection } : null),
        sortable,
        sticky,
        ...(openable ? { activation } : null),
        ...(groupColumn ? { grouped } : null),
      },
      rowCount: sorted.length,
    },
  };
}
