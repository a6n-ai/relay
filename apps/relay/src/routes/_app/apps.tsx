import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from "@foundry/ui/dropdown-menu";
import ListFilter from "lucide-react/icons/list-filter";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { BoxesIcon } from "lucide-react";
import { useState } from "react";
import { PageDenied } from "../../components/page/page-denied";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { ResourceCard, ResourceGrid } from "../../components/page/resource-grid";
import { SearchInput } from "@foundry/ui/admin/toolbar";
import { Toolbar } from "../../components/page/toolbar";
import { ViewToggle } from "../../components/page/view-toggle";
import { type View, viewPref } from "../../components/page/view-pref";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { ResourceTable } from "../../components/page/resource-table";
import { PageHeader } from "../../components/shell/page-header";
import { useCan } from "../../components/lib/use-can";
import { fetchApps } from "../../console/apps.fns";
import { flag, str } from "../../components/lib/route-search";
import type { RowAction } from "../../components/page/row-menu";

export const Route = createFileRoute("/_app/apps")({
  staticData: { title: "Apps", copy: "The products that send mail through Relay." },
  validateSearch: (search: Record<string, unknown>): { q?: string; archived?: true } => ({
    q: str(search.q),
    archived: flag(search.archived, true, "true", 1),
  }),
  loaderDeps: ({ search }) => ({ archived: search.archived }),
  loader: ({ deps }) => fetchApps({ data: { includeArchived: !!deps.archived } }),
  pendingComponent: () => <ListSkeleton columns={3} grid={viewPref.read(Route.fullPath, "grid") === "grid"} search filter view action />,
  component: AppsPage,
});

function AppsPage() {
  const apps = Route.useLoaderData();
  const { archived } = Route.useSearch();
  const navigate = useNavigate();
  const canWrite = useCan({ tenant: ["write"] });
  const [query, setQuery] = useUrlFilter("q");
  const [view, setView] = useState<View>(() => viewPref.read(Route.fullPath, "grid"));
  if (!apps) {
    return <PageDenied />;
  }
  const q = query.trim().toLowerCase();
  const rows = q ? apps.filter((a) => a.name.toLowerCase().includes(q)) : apps;
  const create = canWrite ? <Button render={<Link to="/apps/new" />}>New app</Button> : undefined;
  const menu = (a: (typeof apps)[number]): RowAction[] => [
    { label: "Open", to: "/apps/$appId", params: { appId: a.id } },
    { label: "Webhooks", to: "/apps/$appId/webhooks", params: { appId: a.id } },
  ];
  const filter = (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" prefix={<ListFilter />} />}>
        Filter
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuCheckboxItem
          checked={!!archived}
          onCheckedChange={(on) => void navigate({ to: ".", search: (prev) => ({ ...prev, archived: on ? true : undefined }), replace: true })}
        >
          Show archived
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const archivedBadge = (a: (typeof apps)[number]) => (a.archivedAt ? <Badge variant="outline">Archived</Badge> : null);
  const empty =
    apps.length === 0 ? (
      <EmptyState
        icon={BoxesIcon}
        title="No apps yet"
        description="An app gets its own API keys and senders."
        action={canWrite ? <Button variant="outline" render={<Link to="/apps/new" />}>New app</Button> : undefined}
      />
    ) : (
      <p className="p-4 text-sm text-muted-foreground">No apps match your search.</p>
    );
  return (
    <>
      <PageHeader />
      <Toolbar
        search={apps.length > 0 ? <SearchInput value={query} onChange={setQuery} placeholder="Search apps" /> : undefined}
        filters={filter}
        view={apps.length > 0 ? <ViewToggle route={Route.fullPath} value={view} onChange={setView} /> : undefined}
      >
        {create}
      </Toolbar>
      {view === "grid" ? (
        <ResourceGrid
          items={rows}
          rowKey={(a) => a.id}
          href={(a) => ({ to: "/apps/$appId", params: { appId: a.id } })}
          rowLabel={(a) => `Open ${a.name}`}
          menu={menu}
          card={(a) => (
            <ResourceCard title={a.name} hints={[
              <span className="font-mono">{a.slug}</span>,
              a.archivedAt ? "Archived" : `${a.addressCount} ${a.addressCount === 1 ? "address" : "addresses"} · ${a.keyCount} live ${a.keyCount === 1 ? "key" : "keys"}`,
            ]}
          />
          )}
          empty={empty}
        />
      ) : (
        <ResourceTable
          columns={[
            { header: "Name", kind: "name", cell: (a) => a.name },
            { header: "Short name", secondary: true, kind: "mono", cell: (a) => a.slug },
            ...(archived ? [{ header: "Status", cell: archivedBadge }] : []),
            { header: "Addresses", secondary: true, numeric: true, cell: (a) => a.addressCount },
            { header: "Live keys", secondary: true, numeric: true, cell: (a) => a.keyCount },
          ]}
          rows={rows}
          rowKey={(a) => a.id}
          rowHref={(a) => ({ to: "/apps/$appId", params: { appId: a.id } })}
          rowLabel={(a) => a.name}
          menu={menu}
          empty={empty}
        />
      )}
    </>
  );
}
