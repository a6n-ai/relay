import { Button } from "../kit/button";
import { Pagination } from "@astryxdesign/core/Pagination";
import { useNavigate, useRouterState, useSearch } from "@tanstack/react-router";
import { Loader2Icon } from "lucide-react";
import type { FileRouteTypes } from "../../routeTree.gen";

export function LoadMore({
  hasMore,
  loading = false,
  onMore,
  to,
  params,
  search,
  resetTo,
  resetSearch,
  empty,
}: {
  hasMore: boolean;
  loading?: boolean;
  onMore?: () => void;
  to?: FileRouteTypes["to"];
  params?: Record<string, string>;
  search?: Record<string, unknown>;
  resetTo?: FileRouteTypes["to"];
  resetSearch?: Record<string, unknown>;
  /** Nothing listed: the first page then needs no arrows. */
  empty?: boolean;
}) {
  if (to) return empty && !hasMore && !resetTo ? null : <Pages to={to} params={params} hasMore={hasMore} search={search} resetSearch={resetSearch} />;
  if (!hasMore) return null;
  return (
    <div className="flex justify-center p-4">
      <Button variant="outline" disabled={loading} onClick={onMore}>
        {loading ? <Loader2Icon className="animate-spin" /> : null}Show older
      </Button>
    </div>
  );
}

// The server pages by cursor, so the cursors passed are kept with the history entry: Back, Forward and a reload keep the page.
function Pages({ to, params, hasMore, search, resetSearch }: { to: FileRouteTypes["to"]; params?: Record<string, string>; hasMore: boolean; search?: Record<string, unknown>; resetSearch?: Record<string, unknown> }) {
  const navigate = useNavigate();
  const cursor = useSearch({ strict: false, select: (s) => (s as { cursor?: string }).cursor });
  const trail = useRouterState({ select: (s) => (s.location.state as { cursors?: string[] }).cursors }) ?? [];
  // A shared link to a later page has no trail: it reads as page 2 and Previous goes to the first.
  const page = !cursor ? 1 : trail.length ? trail.length + 1 : 2;
  const go = (next: number) => {
    const forward = next > page;
    const cursors = forward ? [...trail, cursor ?? ""] : trail.slice(0, -1);
    const target = forward ? search : { ...resetSearch, cursor: trail.at(-1) || undefined };
    void navigate({ to, params, search: target, state: (prev: object) => ({ ...prev, cursors }) } as never);
  };
  return (
    <div className="flex justify-end p-4">
      <Pagination variant="none" size="sm" page={page} hasMore={hasMore} onChange={go} />
    </div>
  );
}
