import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { Users } from "lucide-react";
import { useState } from "react";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { CreateDialog } from "@foundry/ui/admin/create-dialog";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { SearchInput } from "@foundry/ui/admin/toolbar";
import { FormPanel } from "../../components/form/form-parts";
import { RenameForm } from "../../components/form/rename-form";
import { oneOf, str } from "../../components/lib/route-search";
import { runAction } from "../../components/lib/run-action";
import { useCan } from "../../components/lib/use-can";
import { DangerCard } from "../../components/page/danger-card";
import { FilterMenu } from "../../components/page/filter-menu";
import { PageDenied } from "../../components/page/page-denied";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { ResourceTable } from "../../components/page/resource-table";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { SuspendedNotice } from "../../components/settings/suspended-notice";
import { PageHeader } from "../../components/shell/page-header";
import { deleteTeamFn, fetchPeople, renameTeamFn, setTeamMemberFn } from "../../console/members.fns";
import { isSuspended } from "../../shared/limits";

const MEMBERSHIP = ["in", "out"] as const;

const FACET = {
  key: "membership",
  label: "Membership",
  options: [
    { value: "in", label: "In this team" },
    { value: "out", label: "Not in this team" },
  ],
};

export const Route = createFileRoute("/_app/settings_/teams_/$teamId")({
  staticData: { title: "Team", copy: "Who is in this team." },
  validateSearch: (search: Record<string, unknown>): { q?: string; membership?: (typeof MEMBERSHIP)[number] } => ({
    q: str(search.q),
    membership: oneOf(MEMBERSHIP, search.membership),
  }),
  loader: () => fetchPeople(),
  pendingComponent: () => <ListSkeleton columns={4} rows={4} search filter action />,
  component: TeamPage,
});

function TeamPage() {
  const people = Route.useLoaderData();
  const { teamId } = Route.useParams();
  const search = Route.useSearch();
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const navigate = useNavigate();
  const [q, setQ] = useUrlFilter("q");
  const [renaming, setRenaming] = useState(false);
  const suspended = isSuspended(shell.active?.status);
  const canEdit = useCan({ team: ["update"] });
  const canDelete = useCan({ team: ["delete"] });
  const team = people?.teams.find((t) => t.id === teamId);
  const crumbs = [{ label: "Teams", to: "/settings/teams" as const }, { label: team?.name ?? "Team" }];
  if (!people || !team) return <PageDenied crumbs={crumbs} />;

  const inTeam = new Set(team.memberIds);
  const needle = q.trim().toLowerCase();
  const rows = people.members
    .filter(
      (m) =>
        (!needle || `${m.name} ${m.email}`.toLowerCase().includes(needle)) &&
        (!search.membership || (search.membership === "in") === inTeam.has(m.id)),
    )
    .sort((a, b) => Number(inTeam.has(b.id)) - Number(inTeam.has(a.id)));
  const toggle = (memberId: string, on: boolean) =>
    runAction(() => setTeamMemberFn({ data: { teamId, memberId, on } }), on ? "Added to team" : "Removed from team", () => router.invalidate());
  const editable = canEdit && !suspended;

  return (
    <>
      <PageHeader
        crumbs={crumbs}
        description={`${team.memberIds.length} of ${people.members.length} members are in this team.`}
        actions={
          editable ? (
            <CreateDialog trigger="Rename team" title="Rename team" open={renaming} onOpenChange={setRenaming}>
              {(done) => (
                <RenameForm
                  id="rename-team"
                  noun="Team"
                  initial={team.name}
                  placeholder="Support"
                  save={async (name) => {
                    await renameTeamFn({ data: { id: team.id, name } });
                    await router.invalidate();
                  }}
                  done={done}
                />
              )}
            </CreateDialog>
          ) : undefined
        }
      />
      {suspended ? <SuspendedNotice /> : null}
      <Toolbar
        search={<SearchInput value={q} onChange={setQ} placeholder="Search members" />}
        filters={<FilterMenu facets={[FACET]} value={search} onChange={(next) => void navigate({ to: ".", search: (prev) => ({ ...prev, membership: oneOf(MEMBERSHIP, next.membership) }), replace: true })} />}
      />
      <ResourceTable
        columns={[
          { header: "Name", kind: "name", cell: (m) => m.name },
          { header: "Email", secondary: true, cell: (m) => m.email },
          { header: "Role", cell: (m) => <Badge variant="outline">{m.roleLabel}</Badge> },
          { header: "Team", cell: (m) => (inTeam.has(m.id) ? <Badge variant="success">In team</Badge> : "—") },
          ...(editable
            ? [
                {
                  header: "",
                  secondary: true,
                  cell: (m: (typeof rows)[number]) => (
                    <Button variant="outline" onClick={() => void toggle(m.id, !inTeam.has(m.id))}>
                      {inTeam.has(m.id) ? "Remove from team" : "Add to team"}
                    </Button>
                  ),
                },
              ]
            : []),
        ]}
        rows={rows}
        rowKey={(m) => m.id}
        rowLabel={(m) => m.name}
        menu={(m) => [{ label: inTeam.has(m.id) ? "Remove from team" : "Add to team", hidden: !editable, onSelect: () => void toggle(m.id, !inTeam.has(m.id)) }]}
        empty={<EmptyState icon={Users} title={needle || search.membership ? "No one matches" : "No members yet"} description={needle || search.membership ? "Try a different name or filter." : "Invite people to the workspace first."} />}
      />
      {canDelete && !suspended ? (
        <FormPanel className="max-w-none">
          <DangerCard
            title="Delete team"
            description="Members stay in the workspace. Addresses shared with this team lose that access."
            buttonLabel="Delete team"
            confirmTitle={`Delete ${team.name}?`}
            onConfirm={async () => {
              await deleteTeamFn({ data: { teamId } });
              await navigate({ to: "/settings/teams" });
            }}
          />
        </FormPanel>
      ) : null}
    </>
  );
}
