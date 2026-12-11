import { createFileRoute, useRouter } from "@tanstack/react-router";
import { UsersRound } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { CreateDialog } from "@foundry/ui/admin/create-dialog";
import { SearchInput } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { str } from "../../components/lib/route-search";
import { Toolbar } from "../../components/page/toolbar";
import { PageDenied } from "../../components/page/page-denied";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { EntitySection } from "../../components/page/entity-section";
import { RowMenu } from "../../components/page/row-menu";
import { Avatar, AvatarGroup, AvatarGroupCount } from "@foundry/ui/admin/avatar";
import { Entity, EntityContent } from "@foundry/ui/admin/entity";
import { FormPanel } from "../../components/form/form-parts";
import { confirmAction, runAction } from "../../components/lib/run-action";
import { NewTeamForm } from "../../components/settings/new-team-form";
import { RenameForm } from "../../components/form/rename-form";
import { SuspendedNotice } from "../../components/settings/suspended-notice";
import { TeamMembersDialog } from "../../components/settings/team-members-dialog";
import { PageHeader } from "../../components/shell/page-header";
import { useCan } from "../../components/lib/use-can";
import { deleteTeamFn, fetchPeople, renameTeamFn, setTeamMemberFn } from "../../console/members.fns";
import { isSuspended } from "../../shared/limits";


export const Route = createFileRoute("/_app/settings_/teams")({
  staticData: { title: "Teams", copy: "Groups of members you can give access together." },
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({ q: str(search.q) }),
  loader: () => fetchPeople(),
  pendingComponent: () => <ListSkeleton columns={2} rows={4} entity search action />,
  component: TeamsPage,
});

function TeamsPage() {
  const people = Route.useLoaderData();
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const suspended = isSuspended(shell.active?.status);
  const canCreateTeam = useCan({ team: ["create"] });
  const canEditTeam = useCan({ team: ["update"] });
  const canDeleteTeam = useCan({ team: ["delete"] });
  const [query, setQuery] = useUrlFilter("q");
  const run = (action: () => Promise<unknown>, success: string) => runAction(action, success, () => router.invalidate());
  const confirm = (action: () => Promise<unknown>, success: string) => confirmAction(action, success, () => router.invalidate());

  if (!people) {
    return <PageDenied />;
  }
  const q = query.trim().toLowerCase();
  const shown = q ? people.teams.filter((t) => t.name.toLowerCase().includes(q)) : people.teams;
  const namesById = new Map(people.members.map((m) => [m.id, m.name]));
  const editingTeam = people.teams.find((t) => t.id === editing);
  const renamingTeam = people.teams.find((t) => t.id === renaming);
  const deletingTeam = people.teams.find((t) => t.id === deleting);

  return (
    <>
      <PageHeader />
      {suspended ? <SuspendedNotice /> : null}
      <Toolbar search={people.teams.length > 0 ? <SearchInput value={query} onChange={setQuery} placeholder="Search teams" /> : undefined}>
        {canCreateTeam ? (
          <CreateDialog trigger="New team" title="New team">
            {(done) => <NewTeamForm done={done} />}
          </CreateDialog>
        ) : null}
      </Toolbar>
      <FormPanel className="max-w-none">
        <EntitySection
          empty={
            people.teams.length > 0 ? (
              "No teams match your search."
            ) : (
              <EmptyState icon={UsersRound} title="No teams yet" description="Teams group members so you can share an address with all of them." />
            )
          }
        >
          {shown.map((t) => {
            const members = t.memberIds.flatMap((id) => (namesById.has(id) ? [{ id, name: namesById.get(id)! }] : []));
            return (
              <Entity
                key={t.id}
                right={
                  <>
                    {members.length > 0 ? (
                      <AvatarGroup className="gap-1 space-x-0">
                        {members.slice(0, 3).map((m) => (
                          <Avatar key={m.id} size="sm" username={m.name} title={m.name} />
                        ))}
                        {members.length > 3 ? <AvatarGroupCount>+{members.length - 3}</AvatarGroupCount> : null}
                      </AvatarGroup>
                    ) : null}
                    <RowMenu
                      label={`${t.name} actions`}
                      actions={[
                        { label: "Rename team", hidden: !canEditTeam, onSelect: () => setRenaming(t.id) },
                        { label: "Manage members", hidden: !canEditTeam, onSelect: () => setEditing(t.id) },
                        { label: "Delete team", destructive: true, hidden: !canDeleteTeam, onSelect: () => setDeleting(t.id) },
                      ]}
                    />
                  </>
                }
              >
                <EntityContent fill title={t.name} description={`${members.length} ${members.length === 1 ? "member" : "members"}`} />
              </Entity>
            );
          })}
        </EntitySection>
      </FormPanel>
      {editingTeam ? (
        <TeamMembersDialog
          team={editingTeam}
          people={people.members}
          open
          onOpenChange={(o) => !o && setEditing(null)}
          onToggle={(memberId, on) =>
            run(() => setTeamMemberFn({ data: { teamId: editingTeam.id, memberId, on } }), on ? "Added to team" : "Removed from team")
          }
        />
      ) : null}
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
