import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { UsersRound } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { CreateDialog } from "../../components/kit/create-dialog";
import { SearchInput } from "../../components/kit/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { oneOf, str } from "../../components/lib/route-search";
import { FilterMenu } from "../../components/page/filter-menu";
import { Toolbar } from "../../components/page/toolbar";
import { PageDenied } from "../../components/page/page-denied";
import { EmptyState } from "../../components/kit/empty-state";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { ResourceTable } from "../../components/page/resource-table";
import { Avatar } from "@astryxdesign/core/Avatar";
import { AvatarGroup, AvatarGroupOverflow } from "@astryxdesign/core/AvatarGroup";
import { confirmAction } from "../../components/lib/run-action";
import { NewTeamForm } from "../../components/settings/new-team-form";
import { RenameForm } from "../../components/form/rename-form";
import { SuspendedNotice } from "../../components/settings/suspended-notice";
import { PageHeader } from "../../components/shell/page-header";
import { useCan } from "../../components/lib/use-can";
import { deleteTeamFn, fetchPeople, renameTeamFn } from "../../console/members.fns";
import { isSuspended } from "../../shared/limits";


export const Route = createFileRoute("/_app/settings_/teams")({
  staticData: { title: "Teams", copy: "Groups of members you can give access together." },
  validateSearch: (search: Record<string, unknown>): { q?: string; members?: MemberState } => ({ q: str(search.q), members: oneOf(MEMBER_STATES, search.members) }),
  loader: () => fetchPeople(),
  pendingComponent: loadingState(TeamsPage),
  component: TeamsPage,
});

const MEMBER_STATES = ["with", "none"] as const;
type MemberState = (typeof MEMBER_STATES)[number];

const FACETS = [{ key: "members", label: "Members", options: [{ value: "with", label: "With members" }, { value: "none", label: "No members" }] }];

function TeamsPage(): ReactNode {
  const people = whileLoading(Route.useLoaderData());
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/settings/teams" });
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const suspended = isSuspended(shell.active?.status);
  const canCreateTeam = useCan({ team: ["create"] });
  const canEditTeam = useCan({ team: ["update"] });
  const canDeleteTeam = useCan({ team: ["delete"] });
  const [query, setQuery] = useUrlFilter("q");
  const confirm = (action: () => Promise<unknown>, success: string) => confirmAction(action, success, () => router.invalidate());

  if (people === null) {
    return <PageDenied />;
  }
  const q = query.trim().toLowerCase();
  const shown = people?.teams.filter(
    (t) => (!q || t.name.toLowerCase().includes(q)) && (!search.members || (search.members === "with") === (t.memberIds.length > 0)),
  );
  const namesById = new Map(people?.members.map((m) => [m.id, m.name]));
  const renamingTeam = people?.teams.find((t) => t.id === renaming);
  const deletingTeam = people?.teams.find((t) => t.id === deleting);

  return (
    <>
      <PageHeader actions={<>
        {canCreateTeam ? (
          <CreateDialog trigger="New team" title="New team">
            {(done) => <NewTeamForm done={done} />}
          </CreateDialog>
        ) : null}
      </>} />
      {suspended ? <SuspendedNotice /> : null}
      <Toolbar
        search={<SearchInput value={query} onChange={setQuery} placeholder="Search teams" />}
        filters={<FilterMenu facets={FACETS} value={search} onChange={(next) => void navigate({ search: (prev) => ({ ...prev, members: oneOf(MEMBER_STATES, next.members) }), replace: true })} />}
      />
      <ResourceTable
        columns={[
          { header: "Team", kind: "name", cell: (t) => t.name },
          {
            header: "Members",
            cell: (t) => {
              const members = t.memberIds.flatMap((id) => (namesById.has(id) ? [{ id, name: namesById.get(id)! }] : []));
              if (members.length === 0) return "None yet";
              return (
                <span className="flex items-center gap-2">
                  <AvatarGroup size="sm">
                    {members.slice(0, 3).map((m) => (
                      <Avatar key={m.id} name={m.name} tooltip />
                    ))}
                    {members.length > 3 ? <AvatarGroupOverflow count={members.length - 3} /> : null}
                  </AvatarGroup>
                  <span className="text-muted-foreground">{members.length === 1 ? "1 member" : `${members.length} members`}</span>
                </span>
              );
            },
          },
        ]}
        rows={shown}
        rowKey={(t) => t.id}
        rowLabel={(t) => t.name}
        rowHref={(t) => ({ to: "/settings/teams/$teamId", params: { teamId: t.id } })}
        menu={(t) => [
          { label: "Rename team", hidden: !canEditTeam, onSelect: () => setRenaming(t.id) },
          { label: "Delete team", destructive: true, hidden: !canDeleteTeam, onSelect: () => setDeleting(t.id) },
        ]}
        empty={
          people?.teams.length ? (
            <EmptyState icon={UsersRound} title="No teams match" description="Try a different name or clear the filter." />
          ) : (
            <EmptyState icon={UsersRound} title="No teams yet" description="Teams group members so you can share an address with all of them." />
          )
        }
      />
      <CreateDialog title="Rename team" open={renamingTeam !== undefined} onOpenChange={(o) => !o && setRenaming(null)}>
        {(done) =>
          renamingTeam ? (
            <RenameForm
              key={renamingTeam.id}
              id="rename-team"
              noun="Team"
              initial={renamingTeam.name}
              placeholder="Support"
              save={(name) => renameTeamFn({ data: { id: renamingTeam.id, name } })}
              done={done}
            />
          ) : null
        }
      </CreateDialog>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deletingTeam?.name ?? "this team"}?`}
        description="Members stay in the workspace. Addresses shared with this team lose that access."
        confirmLabel="Delete team"
        onConfirm={async () => {
          const teamId = deleting;
          if (teamId) await confirm(() => deleteTeamFn({ data: { teamId } }), "Team deleted");
        }}
      />
    </>
  );
}
