import type { Column } from "@foundry/ui/admin/resource-table";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { Skeleton } from "@foundry/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@foundry/ui/table";
import type { ReactNode } from "react";
import type { FileRouteTypes } from "../../routeTree.gen";
import { fillPath } from "../lib/path";
import { IconAction, type QuickAction } from "./icon-action";
import { type RowAction, RowMenu } from "./row-menu";

export { CellWhen, type Column } from "@foundry/ui/admin/resource-table";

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

const KIND = { name: "font-medium", mono: "font-mono text-xs", url: "break-all font-mono text-xs", time: "text-xs tabular-nums" } as const;

// WebKit ignores `position: relative` on a table row, so one link stretched over the row would cover the whole
// table there and every click would open the last row. Each cell carries its own link instead; only the first is
// announced and takes focus.
// Only real controls sit above the links; text, names and badges fall through to them.
const ROW_LINK =
  "hover:bg-muted/50 has-[[data-row-link]:focus-visible]:bg-muted/50 [&_td:has(>[data-row-link])]:relative [&_td_:is(a,button,input,select,textarea,label,[role=switch],[role=checkbox],[role=combobox],[role=menuitem]):not([data-row-link])]:relative [&_td_:is(a,button,input,select,textarea,label,[role=switch],[role=checkbox],[role=combobox],[role=menuitem]):not([data-row-link])]:z-10";

// Secondary columns drop out under sm, so a phone never cuts a cell mid-word.
const cellClass = (c: { numeric?: boolean; secondary?: boolean }) =>
  [c.numeric && "text-right tabular-nums", c.secondary && "hidden sm:table-cell"].filter(Boolean).join(" ") || undefined;

// Plain text is cut short so one long address or subject cannot push the row off a phone.
const TRUNCATE = "block max-w-32 truncate sm:max-w-64 xl:max-w-80";

function cellContent<T>(column: Column<T>, row: T) {
  const content = column.cell(row);
  const kind = column.kind ? KIND[column.kind] : undefined;
  if (typeof content === "string" && !column.numeric && column.kind !== "time")
    return (
      <span className={kind ? `${TRUNCATE} ${kind}` : TRUNCATE} title={content}>
        {content}
      </span>
    );
  return kind ? <span className={kind}>{content}</span> : content;
}

const WAITING_WIDTHS = ["w-2/3", "w-1/2", "w-3/4"];

function WaitingRows<T>({ columns, trailing }: { columns: Column<T>[]; trailing: boolean }) {
  return Array.from({ length: 5 }, (_, r) => (
    <TableRow key={r}>
      <TableCell className="w-10 text-muted-foreground tabular-nums">{r + 1}</TableCell>
      {columns.map((c, i) => (
        <TableCell key={c.header} className={cellClass(c)}>
          <Skeleton className={`h-4 ${c.numeric ? "ml-auto w-8" : WAITING_WIDTHS[(r + i) % WAITING_WIDTHS.length]}`} />
        </TableCell>
      ))}
      {trailing ? <TableCell className="w-px" /> : null}
    </TableRow>
  ));
}

// Every table opens with a row number; the trailing cell holds the row's icon action and its menu.
export function ResourceTable<T>({ columns, rows, rowKey, empty, rowHref, rowLabel, menu, quick }: Props<T>) {
  const trailing = Boolean(menu || quick);
  return (
    <div className="px-4 pb-4 in-data-[slot=card-content]:p-0">
      <Table aria-busy={!rows || undefined}>
        {rows?.length === 0 ? (
          <TableBody>
            <TableRow data-table-empty>
              {/* Cells are nowrap; the empty message must wrap on a phone. */}
              <TableCell colSpan={columns.length + 1 + (trailing ? 1 : 0)} className="whitespace-normal">
                {typeof empty === "string" ? <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p> : empty}
              </TableCell>
            </TableRow>
          </TableBody>
        ) : (
          <>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 text-muted-foreground">#</TableHead>
                {columns.map((c) => (
                  <TableHead key={c.header} className={cellClass(c)}>
                    {c.header}
                  </TableHead>
                ))}
                {trailing ? (
                  <TableHead className="w-px">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows ? null : <WaitingRows columns={columns} trailing={trailing} />}
              {rows?.map((row, index) => {
                const href = rowHref?.(row);
                const action = quick?.(row);
                const link = href ? { to: fillPath(href.to, href.params), search: href.search as Record<string, unknown> | undefined } : null;
                const spare = link ? <ConsoleLink {...link} data-row-link aria-hidden tabIndex={-1} className="absolute inset-0 outline-none" /> : null;
                return (
                  <TableRow key={rowKey(row)} className={href ? ROW_LINK : undefined}>
                    <TableCell className="w-10 text-muted-foreground tabular-nums">
                      {index + 1}
                      {spare}
                    </TableCell>
                    {columns.map((c, i) => (
                      <TableCell key={c.header} className={cellClass(c)}>
                        {cellContent(c, row)}
                        {link && i === 0 ? (
                          <ConsoleLink
                            {...link}
                            data-row-link
                            aria-label={`Open ${rowLabel?.(row)}`}
                            className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
                          />
                        ) : (
                          spare
                        )}
                      </TableCell>
                    ))}
                    {trailing ? (
                      <TableCell className="w-px py-0">
                        <div className="flex items-center justify-end gap-1">
                          {action ? <IconAction {...action} /> : null}
                          {menu ? <RowMenu actions={menu(row)} label={`${rowLabel?.(row)} actions`} /> : null}
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </>
        )}
      </Table>
    </div>
  );
}
