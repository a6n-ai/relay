import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Users } from "lucide-react";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { PageDenied } from "../../components/page/page-denied";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { SearchInput } from "@foundry/ui/admin/toolbar";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { EntitySection } from "../../components/page/entity-section";
import { RowMenu } from "../../components/page/row-menu";
import { Avatar } from "@foundry/ui/admin/avatar";
import { Entity, EntityContent } from "@foundry/ui/admin/entity";
import { MiddleTruncate } from "@foundry/ui/admin/middle-truncate";
import { Badge } from "@foundry/ui/admin/badge";
import { FormPanel } from "../../components/form/form-parts";
import { CreateDialog } from "@foundry/ui/admin/create-dialog";
import { StatusBadge } from "../../components/page/status-badge";
import { ROLE_LABEL, isOrgRole } from "../../shared/roles";
import { confirmAction, runAction } from "../../components/lib/run-action";
import { formatWhen } from "../../components/lib/format-date";
import { EditAccessDialog } from "../../components/settings/edit-access-dialog";
import { fetchRoles } from "../../console/roles.fns";
import { canGrant } from "../../shared/permissions";
import { InviteForm } from "../../components/settings/invite-form";
import { SuspendedNotice } from "../../components/settings/suspended-notice";
import { PageHeader } from "../../components/shell/page-header";
import { useCan } from "../../components/lib/use-can";
import { cancelInviteFn, fetchPeople, removeMemberFn } from "../../console/members.fns";
import { closePersonalMailboxFn, fetchDomainChoices, fetchPersonalMailboxes, reopenPersonalMailboxFn } from "../../console/domains.fns";
import { flag, str } from "../../components/lib/route-search";
import { useNewParam } from "../../components/shell/scope";
import { isSuspended } from "../../shared/limits";
import { liveApps } from "../../shared/scope";

export const Route = createFileRoute("/_app/settings_/members")({
  staticData: { title: "Members", copy: "People in this workspace, and people you have invited." },
  validateSearch: (search: Record<string, unknown>): { q?: string; new?: 1 } => ({
    q: str(search.q),
    new: flag(search.new, 1, "1") && 1,
  }),
  loader: async () => {
    const [people, domains, roles, personal] = await Promise.all([fetchPeople(), fetchDomainChoices(), fetchRoles(), fetchPersonalMailboxes()]);
    return { people, domains: domains ?? [], personal: personal ?? [], customRoles: (roles ?? []).filter((r) => !r.builtIn).map((r) => ({ name: r.name, statements: r.statements })) };
  },
  pendingComponent: () => <ListSkeleton entity columns={4} search action />,
  component: MembersPage,
});

// Accepted and cancelled invites are not people to show: the first are members, the second are gone.
type Row =
  | { kind: "member"; id: string; name: string; email: string; role: string; status: "active" }
  | { kind: "invite"; id: string; name: string; email: string; role: string; status: "invited" | "expired" };

function MembersPage() {
  const { people, domains, personal, customRoles: allCustom } = Route.useLoaderData();
  const [q, setQ] = useUrlFilter("q");
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const suspended = isSuspended(shell.active?.status);
  const ownerActor = (shell.active?.roles ?? []).includes("owner");
  const canManage = useCan({ member: ["update"] });
  const grants = shell.active?.grants ?? [];
  // Only roles the actor holds in full; the server refuses the rest.
  const customRoles = allCustom.filter((r) => canGrant(grants, r.statements)).map((r) => r.name);
  const canRemove = useCan({ member: ["delete"] });
  const canInvite = useCan({ invitation: ["create"] });
  const canManageMail = useCan({ mailbox: ["manage"] });
  const canCancel = useCan({ invitation: ["cancel"] });
  const [open, setOpen] = useNewParam();
  const [removing, setRemoving] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [changing, setChanging] = useState<string | null>(null);
  const [closing, setClosing] = useState<{ id: string; email: string } | null>(null);
  const confirm = (action: () => Promise<unknown>, success: string) => confirmAction(action, success, () => router.invalidate());

  if (!people) {
    return <PageDenied />;
  }
  const all: Row[] = [
    ...people.members.map((m) => ({ kind: "member" as const, id: m.id, name: m.name, email: m.email, role: Object.keys(m.extras).length > 0 ? `${m.roleLabel} + extras` : m.roleLabel, status: "active" as const })),
    ...people.invites
      .filter((i) => i.status === "pending" || i.status === "expired")
      .map((i) => ({ kind: "invite" as const, id: i.id, name: "", email: i.email, role: isOrgRole(i.role) ? ROLE_LABEL[i.role] : i.role, status: i.status === "pending" ? ("invited" as const) : ("expired" as const) })),
  ];
  const needle = q.trim().toLowerCase();
  const rows = needle ? all.filter((r) => `${r.name} ${r.email}`.toLowerCase().includes(needle)) : all;

  const mailboxes = canManageMail ? personal.filter((m) => !needle || `${m.ownerName} ${m.email}`.toLowerCase().includes(needle)) : [];
  const reopenMailbox = (id: string) =>
    runAction(() => reopenPersonalMailboxFn({ data: { id } }), "Mailbox reopened", () => router.invalidate(), "Could not reopen the mailbox");

  const menu = (r: Row) => {
    if (r.kind === "invite") return [{ label: "Cancel invite", destructive: true, hidden: !canCancel || r.status !== "invited", onSelect: () => setCancelling(r.id) }];
    const member = people.members.find((m) => m.id === r.id);
    return [
      { label: "Edit access", hidden: !canManage || !member?.canEdit || (!ownerActor && member?.roles.includes("owner")), onSelect: () => setChanging(r.id) },
      { label: "Remove member", destructive: true, hidden: !canRemove || !member?.canEdit, onSelect: () => setRemoving(r.id) },
    ];
  };

  const changingMember = people.members.find((m) => m.id === changing);
  const removingMember = people.members.find((m) => m.id === removing);
  const cancellingInvite = people.invites.find((i) => i.id === cancelling);

  return (
    <>
      <PageHeader />
      {suspended ? <SuspendedNotice /> : null}
      <Toolbar search={<SearchInput value={q} placeholder="Search name or email" onChange={setQ} />}>
        {canInvite && !suspended ? (
          <CreateDialog trigger="Invite member" title="Invite member" open={open} onOpenChange={setOpen}>
            {(done) => <InviteForm done={done} canGrantOwner={ownerActor} domains={domains} apps={liveApps(shell.apps)} customRoles={customRoles} />}
          </CreateDialog>
        ) : null}
      </Toolbar>
      <FormPanel className="max-w-none">
        <EntitySection
          title={mailboxes.length > 0 ? "People" : undefined}
          description="Members of this workspace and people you have invited."
          empty={
            <EmptyState
              icon={Users}
              title={needle ? "No one matches" : "No members yet"}
              description={needle ? "Try a different name or email." : "Invite people to share this workspace."}
            />
          }
        >
          {rows.map((r) => (
            <Entity key={`${r.kind}:${r.id}`} left={<Avatar username={r.name || r.email} aria-hidden />} right={<RowMenu actions={menu(r)} label={`${r.name || r.email} actions`} />}>
              <EntityContent
                fill
                title={<MiddleTruncate value={r.name || r.email} tail={10} />}
                description={
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <StatusBadge status={r.status} />
                    <Badge variant="outline" className="max-w-full">
                      <span className="truncate">{r.role}</span>
                    </Badge>
                    {r.name && r.name !== r.email ? <MiddleTruncate value={r.email} tail={10} /> : null}
                  </span>
                }
              />
            </Entity>
          ))}
        </EntitySection>
        {mailboxes.length > 0 ? (
          <EntitySection title="Personal mailboxes" description="Members invited with a mailbox each have one. Close it when its owner should stop sending and receiving." empty="">
            {mailboxes.map((m) => (
              <Entity
                key={m.id}
                left={<Avatar username={m.ownerName} aria-hidden />}
                right={
                  <>
                    <Badge variant={m.closed ? "neutral" : "success"}>{m.closed ? "Closed" : "Open"}</Badge>
                    <RowMenu
                      label={`${m.email} actions`}
                      actions={[
                        { label: "Open mail", hidden: !m.canRead, to: "/mail", search: { addressId: m.id } },
                        { label: "Close mailbox", hidden: m.closed, destructive: true, onSelect: () => setClosing({ id: m.id, email: m.email }) },
                        { label: "Reopen mailbox", hidden: !m.closed, onSelect: () => void reopenMailbox(m.id) },
                      ]}
                    />
                  </>
                }
              >
                <EntityContent
                  fill
                  title={m.ownerName}
                  description={[m.email, m.recoveryEmail && `Recovery ${m.recoveryEmail}`, `Created ${formatWhen(m.createdAt)}`].filter(Boolean).join(" · ")}
                />
              </Entity>
            ))}
          </EntitySection>
        ) : null}
      </FormPanel>
      <ConfirmDialog
        open={closing !== null}
        onOpenChange={(o) => !o && setClosing(null)}
        title={`Close ${closing?.email ?? "this mailbox"}?`}
        description="Mail to it stops being received and its owner can no longer send from it. You can reopen it while the owner is still a member."
        confirmLabel="Close mailbox"
        onConfirm={async () => {
          const id = closing?.id;
          if (id) await confirm(() => closePersonalMailboxFn({ data: { id } }), "Mailbox closed");
        }}
      />
      {changingMember ? (
        <EditAccessDialog
          key={changingMember.id}
          member={changingMember}
          customRoles={customRoles}
          canGrantOwner={ownerActor}
          grants={grants}
          onOpenChange={(o) => !o && setChanging(null)}
        />
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removingMember?.name ?? "this member"}?`}
        description="They lose access to this workspace and its apps."
        confirmLabel="Remove member"
        onConfirm={async () => {
          const memberId = removing;
          if (memberId) await confirm(() => removeMemberFn({ data: { memberId } }), "Member removed");
        }}
      />
      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(o) => !o && setCancelling(null)}
        title={`Cancel the invite for ${cancellingInvite?.email ?? "this person"}?`}
        description="The link stops working. You can invite them again later."
        confirmLabel="Cancel invite"
        dismissLabel="Keep invite"
        onConfirm={async () => {
          const id = cancelling;
          if (id) await confirm(() => cancelInviteFn({ data: { id } }), "Invite cancelled");
        }}
      />
    </>
  );
}
