import { Button } from "../../components/kit/button";
import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { BuildingIcon } from "lucide-react";
import type { ReactNode } from "react";
import { isNotFound } from "../../components/lib/scoped-load";
import { type Facet } from "@foundry/ui/admin/filters";
import { FilterMenu } from "../../components/page/filter-menu";
import { EmptyState } from "../../components/kit/empty-state";
import { SettingsCard } from "../../components/page/settings-card";
import { WorkspaceStatusCell } from "../../components/platform/workspace-status";
import { SearchInput } from "../../components/kit/toolbar";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { ResourceTable } from "../../components/page/resource-table";
import { PageHeader } from "../../components/shell/page-header";
import { fetchDeadLetters, fetchWorkspaces } from "../../console/admin.fns";
import { formatStorage } from "../../shared/bytes";
import { formatDate } from "../../components/lib/format-date";
import { Hint } from "../../components/form/text";
import { WORKSPACE_STATUSES, type WorkspaceStatus } from "../../shared/limits";
import { oneOf, str } from "../../components/lib/route-search";

type AdminSearch = { q?: string; status?: WorkspaceStatus };

const STATUS_FACET: Facet = {
  key: "status",
  label: "Status",
  options: WORKSPACE_STATUSES.map((value) => ({ value, label: value === "active" ? "Active" : "Suspended" })),
};

export const Route = createFileRoute("/_app/admin")({
  staticData: { title: "Admin", copy: "Every workspace on this Relay.", allowsNoWorkspace: "platform" },
  validateSearch: (search: Record<string, unknown>): AdminSearch => ({
    q: str(search.q),
    status: oneOf(WORKSPACE_STATUSES, search.status),
  }),
  loader: async () => {
    try {
      const [workspaces, deadLetters] = await Promise.all([fetchWorkspaces(), fetchDeadLetters()]);
      return { workspaces, deadLetters };
    } catch (err) {
      if (isNotFound(err)) throw notFound();
      throw err;
    }
  },
  pendingComponent: loadingState(AdminPage),
  component: AdminPage,
});

const TASK_LABELS: Record<string, string> = {
  "relay-send": "Sending an email",
  "relay-ses-events": "Delivery report",
  "relay-inbound-mail": "Incoming email",
  "relay-webhooks": "Webhook",
};

// Hidden while nothing has failed. The list holds the latest 50; the sweep deletes rows after 30 days.
function FailedTasks({ rows }: { rows: Awaited<ReturnType<typeof fetchDeadLetters>> }) {
  if (rows.length === 0) return null;
  return (
    <SettingsCard title="Failed background tasks" description="Work that Relay stopped retrying. Unsent email and webhooks are picked up again for a while; delivery reports are not, and incoming email stays in storage without showing in Mail.">
      <ResourceTable
        rows={rows}
        rowKey={(r) => r.id}
        empty={null}
        columns={[
          // Workspace sits under the task so the date fits on a phone.
          {
            header: "Task",
            cell: (r) => (
              <div>
                <div>{TASK_LABELS[r.queue] ?? r.queue}</div>
                <Hint as="div" size="xs">{r.workspace ?? "—"}</Hint>
              </div>
            ),
          },
          { header: "Reference", secondary: true, cell: (r) => r.reference ?? "—" },
          { header: "Failed on", sort: (r) => Number(new Date(r.createdAt)), cell: (r) => formatDate(r.createdAt) },
        ]}
      />
    </SettingsCard>
  );
}

function AdminPage(): ReactNode {
  const { workspaces, deadLetters = [] } = whileLoading(Route.useLoaderData()) ?? {};
  const search = Route.useSearch();
  const { status } = search;
  const navigate = useNavigate({ from: "/admin" });
  const [query, setQuery] = useUrlFilter("q");
  const q = query.trim().toLowerCase();
  const byStatus = status ? workspaces?.filter((w) => w.status === status) : workspaces;
  const rows = q ? byStatus?.filter((w) => w.name.toLowerCase().includes(q) || w.slug.toLowerCase().includes(q)) : byStatus;

  return (
    <>
      <PageHeader
        actions={
          <Button variant="outline" render={<Link to="/admin/requests" />}>
            Access requests
          </Button>
        }
      />
      {/* Same side inset as the toolbar and table below. */}
      <div className="px-4 empty:hidden">
        <FailedTasks rows={deadLetters} />
      </div>
      <Toolbar
        search={<SearchInput value={query} onChange={setQuery} placeholder="Search workspaces" />}
        filters={
          <FilterMenu
            facets={[STATUS_FACET]}
            value={search}
            onChange={(next) => void navigate({ search: next as AdminSearch })}
          />
        }
      />
      <ResourceTable
        rows={rows}
        rowKey={(w) => w.id}
        rowHref={(w) => ({ to: "/admin/$workspaceId", params: { workspaceId: w.id } })}
        rowLabel={(w) => w.name}
        empty={
          <EmptyState
            icon={BuildingIcon}
            title={workspaces?.length === 0 ? "No workspaces yet" : "No matching workspaces"}
            description={workspaces?.length === 0 ? undefined : "Try a different name or slug."}
          />
        }
        columns={[
          {
            header: "Workspace",
            cell: (w) => (
              <div>
                <div>{w.name}</div>
                <Hint as="div" size="xs">{w.slug}</Hint>
              </div>
            ),
          },
          { header: "Status", cell: (w) => <WorkspaceStatusCell w={w} /> },
          { header: "Members", numeric: true, cell: (w) => w.members },
          { header: "Sent this month", secondary: true, numeric: true, cell: (w) => w.sentThisMonth },
          { header: "Stored", secondary: true, numeric: true, cell: (w) => formatStorage(w.storedBytes) },
          { header: "Stored, last month average", secondary: true, numeric: true, cell: (w) => formatStorage(w.storedLastMonth) },
          { header: "Region", secondary: true, cell: (w) => w.sesRegion ?? "—" },
          { header: "Quota", secondary: true, numeric: true, cell: (w) => (w.quota === 0 ? "Unlimited" : w.quota) },
          { header: "Invites/day", secondary: true, numeric: true, cell: (w) => w.invitesPerDay },
        ]}
      />
    </>
  );
}
