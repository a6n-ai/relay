import { PageLoading } from "@foundry/navigation/page-loading";
import { type Crumb, PageHeader } from "../shell/page-header";

// The shared loading state under this console's own header. A page that can draw itself without its data uses
// `loadingState` from @foundry/navigation instead.
type Props = { crumbs?: Crumb[]; description?: string };

export function ListSkeleton({ crumbs, description, columns, rows, toolbar }: Props & { columns: number; rows?: number; toolbar?: boolean }) {
  return <PageLoading header={<PageHeader crumbs={crumbs} description={description} />} layout="list" columns={columns} rows={rows} toolbar={toolbar} className="px-4 pb-4" />;
}

export function CardsSkeleton({ crumbs, tiles = 4 }: Props & { tiles?: number }) {
  return <PageLoading header={<PageHeader crumbs={crumbs} />} layout="list" stats={tiles} columns={3} rows={6} className="p-4" />;
}

export function FormSkeleton({ crumbs, description, fields }: Props & { fields?: number }) {
  return <PageLoading header={<PageHeader crumbs={crumbs} description={description} />} layout="form" rows={fields} className="px-4 pb-4" />;
}

export function DetailSkeleton({ crumbs }: Props) {
  return <PageLoading header={<PageHeader crumbs={crumbs} />} layout="detail" className="p-4" />;
}
