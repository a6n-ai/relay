import { PageLoading, type PageLoadingProps } from "@foundry/navigation/page-loading";
import { useLocation } from "@tanstack/react-router";
import { trimSlash } from "../lib/path";
import { usePageOf } from "../shell/page-data";
import { type Crumb, PageHeader } from "../shell/page-header";

// Foundry's loading shapes under this console's own header. A page that can draw itself without its data uses
// `loadingState` from @foundry/navigation instead.
type Props = { crumbs?: Crumb[]; description?: string };

function Loading({ crumbs, description, ...shape }: Props & Omit<PageLoadingProps, "header" | "className">) {
  return <PageLoading header={<PageHeader crumbs={crumbs} description={description} />} className="px-4 pb-4" {...shape} />;
}

export function ListSkeleton({ columns, rows, toolbar, ...page }: Props & { columns: number; rows?: number; toolbar?: boolean }) {
  return <Loading {...page} layout="list" columns={columns} rows={rows} toolbar={toolbar ? "divided" : false} />;
}

export function CardsSkeleton({ tiles = 4, ...page }: Props & { tiles?: number }) {
  return <Loading {...page} layout="list" stats={tiles} columns={3} rows={6} />;
}

export function FormSkeleton({ fields, ...page }: Props & { fields?: number }) {
  return <Loading {...page} layout="form" rows={fields} />;
}

export function DetailSkeleton(page: Props) {
  return <Loading {...page} layout="detail" rows={4} />;
}

// Holds the page area while the next page's code arrives. It renders above that page's route, so the heading comes from the address bar.
export function PageFallback() {
  const pathname = useLocation({ select: (l) => l.pathname });
  const page = usePageOf()(trimSlash(pathname));
  return <ListSkeleton columns={4} toolbar crumbs={[{ label: page?.title ?? "" }]} description={page?.copy ?? ""} />;
}
