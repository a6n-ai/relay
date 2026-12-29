import type { Column } from "@foundry/ui/admin/resource-table";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { Skeleton } from "../kit/skeleton";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell as TableHead, TableRow } from "@astryxdesign/core/Table";
import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { usePhone } from "../lib/use-phone";
import { DetailPane } from "./detail-pane";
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

// One height for every row: nothing wraps, so a long value is cut short instead of growing its row.
const ROWS = "[&_td]:h-12 [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap";
// Clicks on these are theirs; anywhere else on a row opens its details.
const OWN_CLICK = "a,button,input,select,textarea,label,[role=switch],[role=checkbox],[role=combobox],[role=menuitem]";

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
  const router = useRouter();
  const phone = usePhone();
  const [selected, setSelected] = useState<string | null>(null);
  // Only record lists have details; a table inside a card (keys, DNS records) stays a plain table.
  const opens = Boolean(rowHref || menu);
  const picked = opens ? rows?.find((r) => rowKey(r) === selected) : undefined;
  // With the details open, the pane carries the secondary columns.
  const shown = (c: Column<T>) => (picked && c.secondary ? "hidden" : cellClass(c));
  const close = () => setSelected(null);

  const detail = picked
    ? {
        title: rowLabel?.(picked) ?? "Details",
        onClose: close,
        body: (
          <>
            <div className="flex flex-wrap gap-2">
              {rowHref ? <Button label="Open" variant="primary" onClick={() => void router.navigate({ to: rowHref(picked).to, params: rowHref(picked).params, search: rowHref(picked).search } as never)} /> : null}
              {menu?.(picked)
                .filter((a) => !a.hidden)
                .map((a) => (
                  <Button key={a.label} label={a.label} variant={a.destructive ? "destructive" : "secondary"} onClick={() => (a.onSelect ? a.onSelect() : void router.navigate({ to: a.to, params: a.params, search: a.search } as never))} />
                ))}
            </div>
            <MetadataList columns="single" label={{ position: "start", width: 120 }}>
              {columns.map((c) => (
                <MetadataListItem key={c.header} label={c.header}>
                  {c.cell(picked)}
                </MetadataListItem>
              ))}
            </MetadataList>
          </>
        ),
      }
    : null;

  return (
    <div className="flex items-start in-data-[slot=card-content]:p-0">
    <div className="min-w-0 flex-1 overflow-x-auto px-4 pb-4 in-data-[slot=card-content]:p-0">
      <Table hasHover dividers="rows" className={ROWS} aria-busy={!rows || undefined}>
        {rows?.length === 0 ? (
          <TableBody>
            <TableRow data-table-empty="">
              {/* Cells are nowrap; the empty message must wrap on a phone. */}
              <TableCell colSpan={columns.length + 1 + (trailing ? 1 : 0)} className="whitespace-normal">
                {typeof empty === "string" ? <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p> : empty}
              </TableCell>
            </TableRow>
          </TableBody>
        ) : (
          <>
            <TableHeader>
              <TableRow isHeaderRow>
                <TableHead className="w-10 text-muted-foreground">#</TableHead>
                {columns.map((c) => (
                  <TableHead key={c.header} className={shown(c)}>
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
                const key = rowKey(row);
                const pick = (target: EventTarget) => {
                  if (opens && !(target as Element).closest(OWN_CLICK)) setSelected(key);
                };
                return (
                  <TableRow
                    key={key}
                    className={opens ? `cursor-pointer ${key === selected ? "bg-muted" : ""}` : undefined}
                    tabIndex={opens ? 0 : undefined}
                    aria-selected={opens ? key === selected : undefined}
                    onClick={opens ? (e) => pick(e.target) : undefined}
                    onKeyDown={opens ? (e) => e.key === "Enter" && pick(e.target) : undefined}
                  >
                    <TableCell className="w-10 text-muted-foreground tabular-nums">{index + 1}</TableCell>
                    {columns.map((c, i) => (
                      <TableCell key={c.header} className={shown(c)}>
                        {link && i === 0 ? (
                          <ConsoleLink {...link} data-row-link aria-label={`Open ${rowLabel?.(row)}`} className="underline-offset-4 hover:underline">
                            {cellContent(c, row)}
                          </ConsoleLink>
                        ) : (
                          cellContent(c, row)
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
      {detail && !phone ? (
        <aside aria-label={`${detail.title} details`} className="sticky top-14 w-90 shrink-0 self-stretch border-l border-border">
          <DetailPane {...detail} />
        </aside>
      ) : null}
      {phone && opens ? (
        <BottomSheet isOpen={Boolean(detail)} onOpenChange={(open) => !open && close()} label={detail?.title ?? "Details"} height="tall" padding={0}>
          {detail ? <DetailPane {...detail} /> : null}
        </BottomSheet>
      ) : null}
    </div>
  );
}
