import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { SearchInput } from "../../components/kit/toolbar";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { BounceStats, BouncesTable } from "../../components/domains/bounces";
import { str, trimmed } from "../../components/lib/route-search";
import { FilterMenu } from "../../components/page/filter-menu";
import { LoadMore } from "../../components/page/load-more";
import { PageDenied } from "../../components/page/page-denied";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { PageHeader } from "../../components/shell/page-header";
import { fetchBounces } from "../../console/messages.fns";

export const Route = createFileRoute("/_app/messages_/bounces")({
  staticData: { title: "Bounces", copy: "Emails that could not be delivered, and why." },
  validateSearch: (search: Record<string, unknown>): { domain?: string; q?: string; cursor?: string } => ({
    domain: trimmed(search.domain),
    q: trimmed(search.q),
    cursor: str(search.cursor),
  }),
  loaderDeps: ({ search }) => ({ domain: search.domain, q: search.q, cursor: search.cursor }),
  loader: ({ deps }) => fetchBounces({ data: deps }),
  pendingComponent: loadingState(BouncesPage),
  component: BouncesPage,
});

function BouncesPage(): ReactNode {
  const page = whileLoading(Route.useLoaderData());
  const { domain, q, cursor } = Route.useSearch();
  const navigate = useNavigate();
  const [query, setQuery] = useUrlFilter("q", { resetCursor: true });
  if (page === null) return <PageDenied />;
  // A domain that sent nothing lately can still be the one in the URL.
  const domains = [...new Set([...(domain ? [domain] : []), ...(page?.domains.map((d) => d.domain) ?? [])])].sort();
  return (
    <>
      <PageHeader />
      <div className="px-4 pb-4">
        <BounceStats domains={page?.domains} domain={domain} />
      </div>
      <Toolbar
        search={<SearchInput value={query} onChange={setQuery} placeholder="From or to address" />}
        filters={
          <FilterMenu
            facets={[{ key: "domain", label: "Domain", options: domains.map((d) => ({ value: d, label: d })) }]}
            value={{ domain }}
            onChange={(next) => void navigate({ to: "/messages/bounces", search: { domain: trimmed(next.domain), q } })}
          />
        }
      />
      <BouncesTable rows={page?.rows} domain={domain} searched={Boolean(q)} />
      <LoadMore
        empty={!page?.rows?.length}
        hasMore={Boolean(page?.nextCursor)}
        to="/messages/bounces"
        search={{ domain, q, cursor: page?.nextCursor }}
        resetTo={cursor ? "/messages/bounces" : undefined}
        resetSearch={{ domain, q }}
      />
    </>
  );
}
