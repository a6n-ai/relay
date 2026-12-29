import { createFileRoute, notFound, useNavigate, useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { CheckIcon, InboxIcon, XIcon } from "lucide-react";
import { EmptyState } from "../../components/kit/empty-state";
import { type Facet } from "@foundry/ui/admin/filters";
import { SearchInput } from "../../components/kit/toolbar";
import { FilterMenu } from "../../components/page/filter-menu";
import { Hint } from "../../components/form/text";
import { formatDate } from "../../components/lib/format-date";
import { isNotFound } from "../../components/lib/scoped-load";
import { oneOf, str } from "../../components/lib/route-search";
import { runAction } from "../../components/lib/run-action";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { ResourceTable } from "../../components/page/resource-table";
import { type RowAction } from "../../components/page/row-menu";
import { StatusBadge } from "../../components/page/status-badge";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { PageHeader } from "../../components/shell/page-header";
import { decideAccessRequestFn, fetchAccessRequests } from "../../console/admin.fns";
import { countryOptions } from "../../shared/countries";

const STATUSES = ["pending", "approved", "declined"] as const;
type RequestSearch = { q?: string; status?: (typeof STATUSES)[number] };

const STATUS_FACET: Facet = {
  key: "status",
  label: "Status",
  options: STATUSES.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })),
};

export const Route = createFileRoute("/_app/admin_/requests")({
  staticData: { title: "Access requests", copy: "People who asked for Relay on the public site.", allowsNoWorkspace: "platform" },
  validateSearch: (search: Record<string, unknown>): RequestSearch => ({ q: str(search.q), status: oneOf(STATUSES, search.status) }),
  loader: async () => {
    try {
      return await fetchAccessRequests();
    } catch (err) {
      if (isNotFound(err)) throw notFound();
      throw err;
    }
  },
  pendingComponent: loadingState(RequestsPage),
  component: RequestsPage,
});

type Request = Awaited<ReturnType<typeof fetchAccessRequests>>[number];

const COUNTRY = new Map<string, string>(countryOptions.map((c) => [c.value, c.label]));

function RequestsPage(): ReactNode {
  const requests = whileLoading(Route.useLoaderData());
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/admin/requests" });
  const router = useRouter();
  const [query, setQuery] = useUrlFilter("q");
  const needle = query.trim().toLowerCase();
  const rows = requests?.filter(
    (r) =>
      (!search.status || r.status === search.status) &&
      (!needle || `${r.name} ${r.email} ${r.company}`.toLowerCase().includes(needle)),
  );

  const decide = (r: Request, decision: "approved" | "declined", done: string) =>
    runAction(() => decideAccessRequestFn({ data: { id: r.id, decision } }), done, () => router.invalidate());

  const menu = (r: Request): RowAction[] => [
    { label: "Approve", icon: CheckIcon, hidden: r.status === "approved", onSelect: () => void decide(r, "approved", "Approved. A sign-in email is on its way.") },
    { label: "Decline", icon: XIcon, hidden: r.status !== "pending", onSelect: () => void decide(r, "declined", "Declined") },
  ];

  return (
    <>
      <PageHeader crumbs={[{ label: "Admin", to: "/admin" }, { label: "Access requests" }]} />
      <Toolbar
        search={<SearchInput value={query} onChange={setQuery} placeholder="Search name, email or company" />}
        filters={<FilterMenu facets={[STATUS_FACET]} value={search} onChange={(next) => void navigate({ search: next as RequestSearch })} />}
      />
      <ResourceTable
        rows={rows}
        rowKey={(r) => r.id}
        rowLabel={(r) => r.name}
        menu={menu}
        quick={(r) => {
          const a = menu(r).find((x) => !x.hidden);
          return a?.icon && a.onSelect ? { label: a.label, icon: a.icon, onSelect: a.onSelect } : undefined;
        }}
        empty={
          <EmptyState
            icon={InboxIcon}
            title={requests?.length === 0 ? "No requests yet" : "No matching requests"}
            description={requests?.length === 0 ? "Requests from the public site appear here." : "Try a different search or clear the filter."}
          />
        }
        columns={[
          {
            header: "Person",
            cell: (r) => (
              // One cell, so a phone still shows who is asking and why before Approve. Cells are nowrap, so it sets its own wrapping.
              <div className="max-w-md whitespace-normal wrap-anywhere">
                <div>{r.name}</div>
                <Hint as="div" size="xs">{r.email}</Hint>
                <Hint as="div" size="xs">{r.company} · {COUNTRY.get(r.country) ?? r.country}</Hint>
                <details className="group mt-1 text-muted-foreground">
                  <summary className="line-clamp-2 cursor-pointer group-open:line-clamp-none">{r.useCase}</summary>
                </details>
              </div>
            ),
          },
          { header: "Asked", sort: (r) => Number(new Date(r.createdAt)), secondary: true, cell: (r) => formatDate(r.createdAt) },
          { header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
        ]}
      />
    </>
  );
}
