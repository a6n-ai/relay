import type { Column as FoundryColumn } from "@foundry/ui/admin/resource-table";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Layout, LayoutContent, LayoutPanel } from "@astryxdesign/core/Layout";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { ResizeHandle, useResizable } from "@astryxdesign/core/Resizable";
import { pixel, proportional, Table, type TableColumn } from "@astryxdesign/core/Table";
import { useLocation, useRouter } from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { FileRouteTypes } from "../../routeTree.gen";
import { downloadCsv, toCsv } from "../data-table/export-csv";
import type { DataColumn, ViewState } from "../data-table/types";
import { type Data, useTableView } from "../data-table/use-table-view";
import { TableBox } from "../data-table/table-box";
import { ViewOptions } from "../data-table/view-options";
import { Skeleton } from "../kit/skeleton";
import { fillPath } from "../lib/path";
import { usePhone } from "../lib/use-phone";
import { cellText } from "./cell-text";
import { DetailPane } from "./detail-pane";
import { IconAction, type QuickAction } from "./icon-action";
import { type RowAction, RowMenu } from "./row-menu";

export { CellWhen } from "@foundry/ui/admin/resource-table";

// `sort` and `text` are only needed where the cell does not read as its own value, such as a date.
export type Column<T> = FoundryColumn<T> & { sort?: (row: T) => string | number; text?: (row: T) => string };

type RowHref = {
  to: FileRouteTypes["to"];
  params?: Record<string, string>;
  search?: Record<string, unknown> | ((prev: Record<string, unknown>) => Record<string, unknown>);
};

type Props<T> = {
  columns: Column<T>[];
  /** Undefined while the page loads: the column names stay and only the cells wait. */
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  empty: ReactNode;
  quick?: (row: T) => QuickAction | undefined;
} & (
  | { rowHref?: undefined; menu?: undefined; rowLabel?: (row: T) => string }
  // rowLabel is the record's name: it is read out as "Open <name>" and "<name> actions".
  | { rowHref?: (row: T) => RowHref; menu?: (row: T) => RowAction[]; rowLabel: (row: T) => string }
);

const KIND = { name: "font-medium", mono: "font-mono text-xs", url: "font-mono text-xs", time: "text-xs tabular-nums" } as const;

// One height for every row: nothing wraps, so a long value is cut short instead of growing its row.
const ROWS = "[&_td]:h-12 [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap";
// A date reads as words, which sort wrongly, so these sort only where the page gives the time itself.
const DATE = /^(added|updated|asked|received|bounced|connected|when|failed on)$/i;
// Columns with few distinct values, which make sense as sections.
const GROUPS = new Set(["Status", "App", "Type", "Kind", "Reason", "Role", "Team", "Workspace", "Email status", "Applies to", "Region", "Event", "Language"]);
const COMPACT = "(max-width: 768px), (max-width: 1024px) and (pointer: coarse) and (hover: none)";
const WAITING_WIDTHS = ["w-2/3", "w-1/2", "w-3/4"];
const INSET = "px-4 pb-4 in-data-[slot=card-content]:p-0";

type Item<T> = { id: string; row: T };

const textOf = <T,>(c: Column<T>, row: T) => c.text?.(row) ?? cellText(c.cell(row));

// A value too long for its column is cut short, with the whole of it on hover.
function content<T>(column: Column<T>, row: T) {
  const value = column.cell(row);
  const kind = column.kind ? KIND[column.kind] : undefined;
  return (
    <span className={["block max-w-full truncate", kind].filter(Boolean).join(" ")} title={typeof value === "string" ? value : undefined}>
      {value}
    </span>
  );
}

const width = <T,>(c: Column<T>, i: number) => (c.numeric ? pixel(120) : proportional(i === 0 ? 2 : 1, { minWidth: i === 0 ? 160 : 110 }));

// Every table opens with a row number; the last cell holds the row's icon action and its menu.
// A table of records (it opens or has a menu) gets the list screen's features; one inside a card stays plain.
export function ResourceTable<T>({ columns, rows, rowKey, empty, rowHref, rowLabel, menu, quick }: Props<T>) {
  const router = useRouter();
  const phone = usePhone();
  const isCompact = useMediaQuery(COMPACT);
  const name = useLocation({ select: (l) => l.pathname.split("/").filter(Boolean).join("-") || "list" });
  const records = Boolean(rowHref || menu);
  const label = (row: T) => rowLabel?.(row) ?? (columns[0] ? textOf(columns[0], row) : "Row");

  const dataColumns: DataColumn<Item<T>>[] = columns.map((c, i) => {
    const readable = records && c.kind !== "time" && !DATE.test(c.header) && rows?.some((r) => textOf(c, r));
    const value = c.sort ?? (readable ? (r: T) => textOf(c, r) : undefined);
    return {
      key: c.header,
      header: c.header,
      width: width(c, i),
      align: c.numeric ? "end" : undefined,
      phone: !c.secondary,
      locked: i === 0,
      text: (item) => textOf(c, item.row),
      sortValue: value ? (item) => value(item.row) : undefined,
      group: records && GROUPS.has(c.header) ? (item) => textOf(c, item.row) || `No ${c.header.toLowerCase()}` : undefined,
      cell: (item) => {
        const href = i === 0 ? rowHref?.(item.row) : undefined;
        return href ? (
          <ConsoleLink
            to={fillPath(href.to, href.params)}
            search={href.search as Record<string, unknown> | undefined}
            data-row-link
            aria-label={`Open ${label(item.row)}`}
            className="block min-w-0 underline-offset-4 hover:underline"
          >
            {content(c, item.row)}
          </ConsoleLink>
        ) : (
          content(c, item.row)
        );
      },
    };
  });

  const defaults: ViewState = { columnKeys: dataColumns.map((c) => c.key), density: "spacious", stickyStart: "none", stickyEnd: "none", grouping: "none" };
  // Null until the reader changes something, so a column that only appears later is still shown.
  const [chosen, setChosen] = useState<ViewState | null>(null);
  const view = chosen ?? defaults;
  // With the details open, the pane carries the secondary columns.
  const [narrow, setNarrow] = useState(false);
  const kept = new Set(dataColumns.filter((c, i) => c.phone || i === 0).map((c) => c.key));

  const actions = (item: Item<T>) => {
    const action = quick?.(item.row);
    return (
      <div className="flex items-center justify-end gap-1">
        {action ? <IconAction {...action} /> : null}
        {menu ? <RowMenu actions={menu(item.row)} label={`${label(item.row)} actions`} /> : null}
      </div>
    );
  };

  const table = useTableView<Item<T>>({
    rows: (rows ?? []).map((row) => ({ id: rowKey(row), row })),
    columns: dataColumns,
    view: narrow ? { ...view, columnKeys: view.columnKeys.filter((key) => kept.has(key)) } : view,
    rowLabel: (item) => label(item.row),
    actions: menu || quick ? actions : undefined,
    actionsWidth: quick ? 100 : 64,
    openable: records,
    selectable: records,
    isCompact,
    phone,
  });
  const active = records ? (table.active?.row ?? null) : null;
  if (Boolean(active && !isCompact) !== narrow) setNarrow(Boolean(active && !isCompact));
  const detailWidth = useResizable({ defaultSize: 380, minSize: 320, maxSize: 560 });

  // The view options sit at the end of the page's filter row where there is one.
  // Undefined until the page has loaded: drawing them below first made them jump up afterwards.
  const [slot, setSlot] = useState<Element | null>();
  useEffect(() => {
    if (records) setSlot(document.querySelector('[data-slot="table-tools"]'));
  }, [records]);

  if (!rows) {
    const waiting: TableColumn<Data>[] = [
      { key: "__index", header: "#", width: pixel(48), renderCell: (item) => <span className="tabular-nums text-muted-foreground">{String(item.n)}</span> },
      ...columns.filter((c) => !phone || !c.secondary).map((c, i): TableColumn<Data> => ({
        key: c.header,
        header: c.header,
        width: width(c, i),
        renderCell: (item) => <Skeleton className={`h-4 ${c.numeric ? "ml-auto w-8" : WAITING_WIDTHS[(Number(item.n) + i) % WAITING_WIDTHS.length]}`} />,
      })),
    ];
    return (
      <div className={INSET}>
        <TableBox>
        <Table<Data> data={Array.from({ length: 5 }, (_, i) => ({ id: String(i), n: i + 1 }))} columns={waiting} idKey="id" dividers="rows" className={ROWS} aria-busy />
        </TableBox>
      </div>
    );
  }

  if (!rows.length) {
    const nothing = typeof empty === "string" ? <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p> : empty;
    return (
      <div className={INSET} data-table-empty="">
        {records && nothing ? (
          <TableBox>
            <div className="p-6">{nothing}</div>
          </TableBox>
        ) : (
          nothing
        )}
      </div>
    );
  }

  const href = active ? rowHref?.(active) : undefined;
  const pane = active ? (
    <DetailPane
      title={label(active)}
      onClose={table.close}
      body={
        <>
          <div className="flex flex-wrap gap-2">
            {href ? <Button label="Open" variant="primary" onClick={() => void router.navigate({ to: href.to, params: href.params, search: href.search } as never)} /> : null}
            {menu?.(active)
              .filter((a) => !a.hidden)
              .map((a) => (
                <Button key={a.label} label={a.label} variant={a.destructive ? "destructive" : "secondary"} onClick={() => (a.onSelect ? a.onSelect() : void router.navigate({ to: a.to, params: a.params, search: a.search } as never))} />
              ))}
          </div>
          <MetadataList columns="single" label={{ position: "start", width: 120 }}>
            {columns.map((c) => (
              <MetadataListItem key={c.header} label={c.header}>
                {c.cell(active)}
              </MetadataListItem>
            ))}
          </MetadataList>
        </>
      }
    />
  ) : null;

  const options =
    records && !phone ? (
      <ViewOptions
        view={view}
        onChange={(next) => {
          if (next.grouping !== view.grouping) table.resetGroups();
          setChosen(next);
        }}
        columns={dataColumns}
        locked={dataColumns.filter((c) => c.locked).map((c) => c.key)}
        defaults={defaults.columnKeys}
        groupable={dataColumns.filter((c) => c.group)}
        isCompact={isCompact}
      />
    ) : null;

  const list = (
    <div className={INSET}>
      {table.selected.length ? (
        <div className="flex min-h-10 flex-wrap items-center gap-3 pb-1" role="toolbar" aria-label="Selected rows">
          <span className="text-sm font-medium">{table.selected.length} selected</span>
          <Button label="Export CSV" variant="secondary" size="sm" onClick={() => downloadCsv(name, toCsv(table.selected, dataColumns))} />
          <Button label="Clear selection" variant="ghost" size="sm" onClick={table.clearSelection} />
        </div>
      ) : null}
      {options && slot !== undefined ? slot ? createPortal(options, slot) : <div className="flex justify-end pb-1">{options}</div> : null}
      {records ? (
        <TableBox>
          <Table<Data> {...table.tableProps} className={ROWS} />
        </TableBox>
      ) : (
        <Table<Data> {...table.tableProps} className={ROWS} />
      )}
    </div>
  );

  if (!records) return list;
  return (
    <>
      <Layout
        height="auto"
        padding={0}
        content={
          <LayoutContent padding={0} isScrollable={false}>
            {list}
          </LayoutContent>
        }
        end={
          active && !isCompact ? (
            <>
              <ResizeHandle resizable={detailWidth.props} isReversed isAlwaysVisible={false} label="Resize details" />
              <LayoutPanel resizable={detailWidth.props} hasDivider padding={0} label={`${label(active)} details`}>
                {pane}
              </LayoutPanel>
            </>
          ) : undefined
        }
      />
      {isCompact ? (
        <BottomSheet isOpen={Boolean(active)} onOpenChange={(open) => !open && table.close()} label={active ? label(active) : "Details"} height="tall" padding={0}>
          {pane}
        </BottomSheet>
      ) : null}
    </>
  );
}
