import { Card } from "@astryxdesign/core/Card";
import { type ReactNode } from "react";
import { TableBox } from "../data-table/table-box";
import { Skeleton } from "../kit/skeleton";
import { type Crumb, PageHeader } from "../shell/page-header";

// The shared loading state under this console's own header. A page that can draw itself without its data uses
// `loadingState` from @foundry/navigation instead.
type Props = { crumbs?: Crumb[]; description?: string };

const times = (n: number) => Array.from({ length: n }, (_, i) => i);
const WIDTHS = ["h-4 w-2/3", "h-4 w-1/2", "h-4 w-3/4", "h-4 w-2/5"];

function Loading({ header, children }: { header: ReactNode; children: ReactNode }) {
  return (
    <>
      {header}
      <div role="status" aria-label="Loading" className="grid gap-4 px-4 pb-4">
        {children}
      </div>
    </>
  );
}

function Table({ columns, rows }: { columns: number; rows: number }) {
  const grid = { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` };
  return (
    <div className="divide-y divide-border">
      {times(rows + 1).map((r) => (
        <div key={r} className="grid gap-4 py-3" style={grid}>
          {times(columns).map((c) => (
            <Skeleton key={c} className={r === 0 ? "h-4 w-16" : WIDTHS[(r + c) % WIDTHS.length]} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function ListSkeleton({ crumbs, description, columns, rows = 8, toolbar }: Props & { columns: number; rows?: number; toolbar?: boolean }) {
  return (
    <Loading header={<PageHeader crumbs={crumbs} description={description} />}>
      {toolbar ? (
        <div className="-mx-4 flex gap-2 border-b border-border px-4 py-3">
          <Skeleton className="h-7 w-60" />
          <Skeleton className="h-7 w-24" />
        </div>
      ) : null}
      <TableBox>
        <div className="px-4">
          <Table columns={columns} rows={rows} />
        </div>
      </TableBox>
    </Loading>
  );
}

export function CardsSkeleton({ crumbs, tiles = 4 }: Props & { tiles?: number }) {
  return (
    <Loading header={<PageHeader crumbs={crumbs} />}>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {times(tiles).map((i) => (
          <Card key={i}>
            <div className="grid gap-3">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-7 w-16" />
            </div>
          </Card>
        ))}
      </div>
      <Table columns={3} rows={6} />
    </Loading>
  );
}

export function FormSkeleton({ crumbs, description, fields = 4 }: Props & { fields?: number }) {
  return (
    <Loading header={<PageHeader crumbs={crumbs} description={description} />}>
      <div className="grid max-w-2xl gap-5">
        {times(fields).map((i) => (
          <div key={i} className="grid gap-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-8 w-full" />
          </div>
        ))}
      </div>
    </Loading>
  );
}

export function DetailSkeleton({ crumbs }: Props) {
  return (
    <Loading header={<PageHeader crumbs={crumbs} />}>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <Card>
          <div className="grid gap-4">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-40 w-full" />
          </div>
        </Card>
        <Card>
          <div className="grid gap-4">
            {times(4).map((i) => (
              <Skeleton key={i} className="h-4 w-full" />
            ))}
          </div>
        </Card>
      </div>
    </Loading>
  );
}
