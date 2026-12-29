import type { ReactNode } from "react";
import { canReadApps } from "../../components/lib/scoped-load";
import { Button } from "../../components/kit/button";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ListIcon } from "lucide-react";
import { CONSENT_SHORT } from "../../components/segments/consent-labels";
import { ResourceTable } from "../../components/page/resource-table";
import { Hint } from "../../components/form/text";
import { FilterMenu } from "../../components/page/filter-menu";
import { useCan } from "../../components/lib/use-can";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { EmptyState } from "../../components/kit/empty-state";
import { SearchInput } from "../../components/kit/toolbar";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { PageHeader } from "../../components/shell/page-header";
import { fetchSegments } from "../../console/segments.fns";
import { str } from "../../components/lib/route-search";
import { appName, liveApps } from "../../shared/scope";
import { denied, ScopedDenied } from "../../components/page/scoped-page";

type SegmentsSearch = { appId?: string; q?: string; consent?: string };

export const Route = createFileRoute("/_app/segments")({
  staticData: { title: "Segments", copy: "People you send campaigns to.", scoped: "all" },
  validateSearch: (search: Record<string, unknown>): SegmentsSearch => ({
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
    const settled = await Promise.allSettled(scoped.map((a) => fetchSegments({ data: { appId: a.id } })));
    const rejected = settled.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    if (settled.length > 0 && rejected.length === settled.length) throw rejected[0].reason;
    const results = settled.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    if (results.some((r) => !r)) return null;
    const segments = results.flatMap((r) => (r && !("missing" in r) ? r : []));
    return { segments, failed: rejected.length };
  },
  pendingComponent: loadingState(SegmentsPage),
  component: SegmentsPage,
});

function SegmentsPage(): ReactNode {
  const page = whileLoading(Route.useLoaderData());
  const { apps } = Route.useRouteContext().shell;
  const canWrite = useCan({ segment: ["write"] });
  const [query, setQuery] = useUrlFilter("q");
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/segments" });
  if (denied(page)) return <ScopedDenied page={page} />;
  const { appId } = search;
  const canCreate = canWrite && liveApps(apps).length > 0;
  const q = query.trim().toLowerCase();
  const shown = page?.segments.filter((l) => (!q || l.name.toLowerCase().includes(q)) && (!search.consent || l.consentSource === search.consent));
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
      title={q ? "No segments match" : "No segments yet"}
      description={q ? undefined : "Segments hold the people a campaign sends to."}
      action={
        !q && canCreate ? (
          <Button variant="outline" render={<Link to="/segments/new" search={{ appId }} />}>
            New segment
          </Button>
        ) : undefined
      }
    />
  );
  const href = (l: NonNullable<typeof shown>[number]) => ({ to: "/segments/$segmentId" as const, params: { segmentId: l.id }, search: { appId: l.appId } });
  return (
    <>
      <PageHeader actions={<>
        {canCreate ? <Button render={<Link to="/segments/new" search={{ appId }} />}>New segment</Button> : null}
      </>} />
      <Toolbar
        search={<SearchInput value={query} onChange={setQuery} placeholder="Search segments" />}
        filters={<FilterMenu facets={facets} value={search} onChange={(next) => navigate({ search: (prev) => ({ ...prev, consent: str(next.consent) }), replace: true })} />}
      />
      {page?.failed ? <Hint>Segments from some apps could not be loaded. Refresh to try again.</Hint> : null}
      <ResourceTable
        columns={[
          { header: "Name", kind: "name", cell: (l) => l.name },
          { header: "App", secondary: true, cell: (l) => appName(apps, l.appId, "—") },
          { header: "Contacts", cell: (l) => l.members, numeric: true },
          { header: "Email", secondary: true, cell: (l) => l.emailMembers, numeric: true },
          { header: "WhatsApp", secondary: true, cell: (l) => l.whatsappMembers, numeric: true },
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
