import { canReadApps } from "../../components/lib/scoped-load";
import { Button } from "@foundry/ui/admin/button";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ListIcon } from "lucide-react";
import { CONSENT_SHORT } from "../../components/lists/consent-labels";
import { ResourceTable } from "../../components/page/resource-table";
import { Hint } from "../../components/form/text";
import { FilterMenu } from "../../components/page/filter-menu";
import { useCan } from "../../components/lib/use-can";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { SearchInput } from "@foundry/ui/admin/toolbar";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { PageHeader } from "../../components/shell/page-header";
import { fetchLists } from "../../console/lists.fns";
import { str } from "../../components/lib/route-search";
import { appName, liveApps } from "../../shared/scope";
import { loaded, ScopedDenied } from "../../components/page/scoped-page";

type ListsSearch = { appId?: string; q?: string; consent?: string };

export const Route = createFileRoute("/_app/lists")({
  staticData: { title: "Lists", copy: "People you send campaigns to.", scoped: "all" },
  validateSearch: (search: Record<string, unknown>): ListsSearch => ({
    appId: str(search.appId),
    q: str(search.q),
    consent: str(search.consent),
  }),
  loaderDeps: ({ search }) => ({ appId: search.appId }),
  loader: async ({ deps, context }) => {
    if (!canReadApps(context.shell)) return null;
    const apps = context.shell.apps;
    const scoped = deps.appId ? apps.filter((a) => a.id === deps.appId) : liveApps(apps);
    if (deps.appId && scoped.length === 0) return { missing: true as const };
    const settled = await Promise.allSettled(scoped.map((a) => fetchLists({ data: { appId: a.id } })));
    const rejected = settled.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    if (settled.length > 0 && rejected.length === settled.length) throw rejected[0].reason;
    const results = settled.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    if (results.some((r) => !r)) return null;
    const lists = results.flatMap((r) => (r && !("missing" in r) ? r : []));
    return { apps, appId: deps.appId, lists, failed: rejected.length };
  },
  pendingComponent: () => <ListSkeleton columns={4} search filter action />,
  component: ListsPage,
});

function ListsPage() {
  const page = Route.useLoaderData();
  const canWrite = useCan({ list: ["write"] });
  const [query, setQuery] = useUrlFilter("q");
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/lists" });
  if (!loaded(page)) return <ScopedDenied page={page} />;
  const { apps, appId, lists, failed } = page;
  const canCreate = canWrite && liveApps(apps).length > 0;
  const q = query.trim().toLowerCase();
  const shown = lists.filter((l) => (!q || l.name.toLowerCase().includes(q)) && (!search.consent || l.consentSource === search.consent));
  const facets = [
    {
      key: "consent",
      label: "Consent",
      options: (Object.keys(CONSENT_SHORT) as (keyof typeof CONSENT_SHORT)[]).map((value) => ({ value, label: CONSENT_SHORT[value] })),
    },
  ];
  const empty = (
    <EmptyState
      icon={ListIcon}
      title={q ? "No lists match" : "No lists yet"}
      description={q ? undefined : "Lists hold the people a campaign sends to."}
      action={
        !q && canCreate ? (
          <Button variant="outline" render={<Link to="/lists/new" search={{ appId }} />}>
            New list
          </Button>
        ) : undefined
      }
    />
  );
  const href = (l: (typeof lists)[number]) => ({ to: "/lists/$listId" as const, params: { listId: l.id }, search: { appId: l.appId } });
  return (
    <>
      <PageHeader />
      <Toolbar
        search={<SearchInput value={query} onChange={setQuery} placeholder="Search lists" />}
        filters={<FilterMenu facets={facets} value={search} onChange={(next) => navigate({ search: (prev) => ({ ...prev, consent: str(next.consent) }), replace: true })} />}
      >
        {canCreate ? <Button render={<Link to="/lists/new" search={{ appId }} />}>New list</Button> : null}
      </Toolbar>
      {failed ? <Hint>Lists from some apps could not be loaded. Refresh to try again.</Hint> : null}
      <ResourceTable
        columns={[
          { header: "Name", kind: "name", cell: (l) => l.name },
          { header: "App", secondary: true, cell: (l) => appName(apps, l.appId, "—") },
          { header: "Contacts", cell: (l) => l.members, numeric: true },
          { header: "Consent", secondary: true, cell: (l) => CONSENT_SHORT[l.consentSource] },
        ]}
        rows={shown}
        rowKey={(l) => l.id}
        rowHref={href}
        rowLabel={(l) => l.name}
        empty={empty}
      />
    </>
  );
}
