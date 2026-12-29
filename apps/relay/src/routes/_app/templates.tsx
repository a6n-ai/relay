import { Badge } from "../../components/kit/badge";
import { Button } from "../../components/kit/button";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import FileTextIcon from "lucide-react/icons/file-text";
import { EmptyState } from "../../components/kit/empty-state";
import { PageLocalHint } from "../../components/page/page-local-hint";
import { FilterMenu } from "../../components/page/filter-menu";
import { LoadMore } from "../../components/page/load-more";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { SearchInput } from "../../components/kit/toolbar";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { ResourceTable } from "../../components/page/resource-table";
import { PageHeader } from "../../components/shell/page-header";
import { useCan } from "../../components/lib/use-can";
import { fetchTemplates } from "../../console/templates.fns";
import { formatWhen } from "../../components/lib/format-date";
import { appName } from "../../shared/scope";
import { str } from "../../components/lib/route-search";
import { denied, ScopedDenied } from "../../components/page/scoped-page";
import { scopedLoad } from "../../components/lib/scoped-load";

type TemplatesSearch = { appId?: string; cursor?: string; q?: string; event?: string; locale?: string };

export const Route = createFileRoute("/_app/templates")({
  staticData: { title: "Email templates", copy: "Reusable layouts for your campaigns and app emails.", scoped: "first" },
  validateSearch: (search: Record<string, unknown>): TemplatesSearch => ({
    appId: str(search.appId),
    cursor: str(search.cursor),
    event: str(search.event),
    locale: str(search.locale),
    q: str(search.q),
  }),
  loaderDeps: ({ search }) => ({ appId: search.appId, cursor: search.cursor }),
  pendingComponent: loadingState(TemplatesPage),
  loader: ({ deps, context }) =>
    scopedLoad(deps.appId, context.shell, async (appId) => {
      const templates = await fetchTemplates({ data: { appId, cursor: deps.cursor } });
      return templates && { templates };
    }, {
      templates: { rows: [], nextCursor: null },
    }),
  component: TemplatesPage,
});

function TemplatesPage(): ReactNode {
  const page = whileLoading(Route.useLoaderData());
  const search = Route.useSearch();
  const canWrite = useCan({ template: ["write"] });
  const [query, setQuery] = useUrlFilter("q");
  const navigate = useNavigate({ from: "/templates" });
  if (denied(page)) return <ScopedDenied page={page} />;
  const { apps = [], appId, templates } = page ?? {};
  const canCreate = canWrite && Boolean(appId);
  const newButton = canCreate ? <Button render={<Link to="/templates/new" search={{ appId: search.appId }} />}>New template</Button> : null;
  const q = query.trim().toLowerCase();
  const rows = templates?.rows.filter(
    (t) => (!q || t.name.toLowerCase().includes(q)) && (!search.event || t.event === search.event) && (!search.locale || t.locale === search.locale),
  );
  const distinct = (values: (string | null)[] = []) => [...new Set(values.filter((v): v is string => Boolean(v)))].map((v) => ({ value: v, label: v }));
  const facets = [
    { key: "event", label: "Event", options: distinct(templates?.rows.map((t) => t.event)) },
    { key: "locale", label: "Locale", options: distinct(templates?.rows.map((t) => t.locale)) },
  ];
  const showApp = !search.appId;
  const openRow = (t: NonNullable<typeof rows>[number]) => ({ to: "/templates/$templateId" as const, params: { templateId: t.id }, search: { appId: t.appId } });
  const empty =
    templates?.rows.length === 0 ? (
      <EmptyState
        icon={FileTextIcon}
        title="No templates yet"
        description="Templates are reusable email content."
        action={canCreate ? <Button variant="outline" render={<Link to="/templates/new" search={{ appId: search.appId }} />}>New template</Button> : undefined}
      />
    ) : (
      (search.event || search.locale) && templates?.nextCursor ? "None on this page" : "No templates match."
    );
  return (
    <>
      <PageHeader actions={<>
        {newButton}
      </>} />
      <Toolbar
        search={<SearchInput value={query} onChange={setQuery} placeholder="Search templates" />}
        filters={<FilterMenu facets={facets} value={search} onChange={(next) => navigate({ search: (prev) => ({ ...prev, event: str(next.event), locale: str(next.locale) }), replace: true })} />}
      />
      <PageLocalHint active={Boolean(search.event || search.locale)} hasMore={Boolean(templates?.nextCursor)} />
      <ResourceTable
          columns={[
          { header: "Name", kind: "name", cell: (t) => t.name },
          ...(showApp ? [{ header: "App", cell: (t: NonNullable<typeof rows>[number]) => appName(apps, t.appId, "—") }] : []),
          { header: "Event", secondary: true, cell: (t) => t.event ?? "—" },
          { header: "Enabled", cell: (t) => <Badge variant={t.enabled ? "secondary" : "outline"}>{t.enabled ? "On" : "Off"}</Badge> },
          { header: "Updated", sort: (t) => Number(new Date(t.updatedAt)), secondary: true, cell: (t) => <span className="tabular-nums">{formatWhen(t.updatedAt)}</span> },
        ]}
        rows={rows}
        rowKey={(t) => t.id}
        rowHref={openRow}
        rowLabel={(t) => t.name}
        menu={(t) => [{ label: "Open", ...openRow(t) }]}
        empty={empty}
      />
      <LoadMore
        empty={!rows?.length}
        hasMore={Boolean(templates?.nextCursor)}
        to="/templates"
        search={{ appId: search.appId, q: search.q, event: search.event, locale: search.locale, cursor: templates?.nextCursor }}
        resetTo={search.cursor ? "/templates" : undefined}
        resetSearch={{ appId: search.appId, q: search.q, event: search.event, locale: search.locale }}
      />
    </>
  );
}
