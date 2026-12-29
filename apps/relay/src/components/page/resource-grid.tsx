import { TableBox } from "../data-table/table-box";
import { Card } from "../kit/card";
import { Skeleton } from "../kit/skeleton";
import { Link, type LinkProps } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { type RowAction, RowMenu } from "./row-menu";
import { Hint } from "../form/text";
import { focusRingSoft } from "../lib/focus";
import { cn } from "@foundry/ui/cn";

// Same rule as ResourceTable rows: only real controls sit above the overlay link.
const CARD_LINK =
  "relative hover:bg-muted/50 [&_:is(a,button,input,select,textarea,label,[role=switch],[role=checkbox],[role=combobox],[role=menuitem]):not([data-row-link])]:relative [&_:is(a,button,input,select,textarea,label,[role=switch],[role=checkbox],[role=combobox],[role=menuitem]):not([data-row-link])]:z-10";

function GridCards({ count }: { count: number }) {
  return (
    <div role="status" aria-label="Loading" className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: count }, (_, i) => (
        <Card key={i}>
          <div className="grid gap-2 px-4">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-3 w-24" />
          </div>
        </Card>
      ))}
    </div>
  );
}

export function ResourceGrid<T>({
  items,
  rowKey,
  card,
  href,
  rowLabel,
  menu,
  empty,
}: {
  /** Undefined while the page loads. */
  items: T[] | undefined;
  rowKey: (row: T) => string;
  card: (row: T) => ReactNode;
  href?: (row: T) => LinkProps;
  rowLabel?: (row: T) => string;
  menu?: (row: T) => RowAction[];
  empty: ReactNode;
}) {
  if (!items) return <GridCards count={6} />;
  if (items.length === 0)
    return (
      <div className="p-4">
        <TableBox>
          <div className="p-6">{typeof empty === "string" ? <Hint>{empty}</Hint> : empty}</div>
        </TableBox>
      </div>
    );
  return (
    <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((row) => {
        const to = href?.(row);
        return (
          <Card key={rowKey(row)} className={to ? CARD_LINK : "relative"}>
            <div className="px-4">{card(row)}</div>
            {to ? (
              <Link
                {...to}
                data-row-link
                aria-label={rowLabel?.(row) ?? "Open"}
                className={cn("absolute inset-0", focusRingSoft)}
              />
            ) : null}
            {menu ? (
              <div className="absolute right-2 top-2 z-10">
                <RowMenu actions={menu(row)} label="Row actions" />
              </div>
            ) : null}
          </Card>
        );
      })}
    </div>
  );
}

// The body every ResourceGrid card shares: a title, an optional badge row, hint lines, and any extra control below.
export function ResourceCard({ title, badge, hints = [], children }: { title: ReactNode; badge?: ReactNode; hints?: ReactNode[]; children?: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1.5 pr-8 wrap-anywhere">
      <span className="font-medium">{title}</span>
      {badge ? <div>{badge}</div> : null}
      {hints.map((hint, i) => (hint ? <Hint key={i} size="xs">{hint}</Hint> : null))}
      {children}
    </div>
  );
}
