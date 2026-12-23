import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Users } from "lucide-react";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { PageDenied } from "../../components/page/page-denied";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { SearchInput } from "@foundry/ui/admin/toolbar";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { FilterMenu } from "../../components/page/filter-menu";
import { ResourceTable } from "../../components/page/resource-table";
import type { RowAction } from "../../components/page/row-menu";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { CreateDialog } from "@foundry/ui/admin/create-dialog";
import { StatusBadge } from "../../components/page/status-badge";
import { ROLE_LABEL, isOrgRole } from "../../shared/roles";
import { confirmAction, runAction } from "../../components/lib/run-action";
import { EditAccessDialog } from "../../components/settings/edit-access-dialog";
import { fetchRoles } from "../../console/roles.fns";
import { canGrant } from "../../shared/permissions";
import { InviteForm } from "../../components/settings/invite-form";
import { SuspendedNotice } from "../../components/settings/suspended-notice";
import { type PersonalMailbox, usePersonalMailboxActions } from "../../components/mailboxes/personal-mailboxes";
import { PageHeader } from "../../components/shell/page-header";
import { useCan } from "../../components/lib/use-can";
import { cancelInviteFn, fetchPeople, reinviteMemberFn, removeMemberFn } from "../../console/members.fns";
import { fetchDomainChoices, fetchPersonalMailboxes } from "../../console/domains.fns";
import { flag, oneOf, str } from "../../components/lib/route-search";
import { useNewParam } from "../../components/shell/scope";
import { isSuspended } from "../../shared/limits";
import { liveApps } from "../../shared/scope";

export const Route = createFileRoute("/_app/settings_/members")({
  staticData: { title: "Members", copy: "People in this workspace, and people you have invited." },
  validateSearch: (search: Record<string, unknown>): { q?: string; status?: Status; mailbox?: MailboxState; new?: 1 } => ({
    q: str(search.q),
    status: oneOf(STATUSES, search.status),
    mailbox: oneOf(MAILBOX_STATES, search.mailbox),
    new: flag(search.new, 1, "1") && 1,
  }),
  loader: async () => {
    const [people, domains, roles, personal] = await Promise.all([fetchPeople(), fetchDomainChoices(), fetchRoles(), fetchPersonalMailboxes()]);
    return { people, domains: domains ?? [], personal: personal ?? [], customRoles: (roles ?? []).filter((r) => !r.builtIn).map((r) => ({ name: r.name, statements: r.statements })) };
  },
  pendingComponent: () => <ListSkeleton columns={5} search filter action />,
  component: MembersPage,
});

const STATUSES = ["active", "invited", "expired"] as const;
const MAILBOX_STATES = ["open", "closed", "none"] as const;
type Status = (typeof STATUSES)[number];
type MailboxState = (typeof MAILBOX_STATES)[number];

const FACETS = [
  { key: "status", label: "Status", options: [{ value: "active", label: "Active" }, { value: "invited", label: "Invited" }, { value: "expired", label: "Expired" }] },
  { key: "mailbox", label: "Mailbox", options: [{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }, { value: "none", label: "None" }] },
];

// One row per person: a member, a pending or expired invite, or a mailbox whose owner has left. Accepted and cancelled invites are not rows: the first are members, the second are gone.
type Row = {
  key: string;
  kind: "member" | "invite" | "mailbox";
  id: string;
  name: string;
  email: string;
  role: string;
  status: Status | "former";
  mailbox: PersonalMailbox | null;
};

const mailboxState = (m: PersonalMailbox | null): MailboxState => (!m ? "none" : m.closed ? "closed" : "open");

function MembersPage() {
  const { people, domains, personal, customRoles: allCustom } = Route.useLoaderData();
  const [q, setQ] = useUrlFilter("q");
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/settings/members" });
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const mailboxActions = usePersonalMailboxActions();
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
  const confirm = (action: () => Promise<unknown>, success: string) => confirmAction(action, success, () => router.invalidate());

  if (!people) {
    return <PageDenied />;
  }
  const boxes = canManageMail ? personal : [];
  const byEmail = new Map(boxes.map((m) => [m.email.toLowerCase(), m]));
  const memberEmails = new Set(people.members.map((m) => m.email.toLowerCase()));
  const all: Row[] = [
    ...people.members.map((m) => ({
      key: `member:${m.id}`,
      kind: "member" as const,
      id: m.id,
      name: m.name,
      email: m.email,
      role: Object.keys(m.extras).length > 0 ? `${m.roleLabel} + extras` : m.roleLabel,
      status: "active" as const,
      mailbox: byEmail.get(m.email.toLowerCase()) ?? null,
    })),
    ...people.invites
      .filter((i) => i.status === "pending" || i.status === "expired")
      .map((i) => ({
        key: `invite:${i.id}`,
        kind: "invite" as const,
        id: i.id,
        name: "",
        email: i.email,
        role: isOrgRole(i.role) ? ROLE_LABEL[i.role] : i.role,
        status: i.status === "pending" ? ("invited" as const) : ("expired" as const),
        mailbox: null,
      })),
    ...boxes
      .filter((m) => !memberEmails.has(m.email.toLowerCase()))
      .map((m) => ({ key: `mailbox:${m.id}`, kind: "mailbox" as const, id: m.id, name: m.ownerName, email: m.email, role: "", status: "former" as const, mailbox: m })),
  ];
  const needle = q.trim().toLowerCase();
  const rows = all.filter(
    (r) =>
      (!needle || `${r.name} ${r.email}`.toLowerCase().includes(needle)) &&
      (!search.status || r.status === search.status) &&
      (!search.mailbox || mailboxState(r.mailbox) === search.mailbox),
  );

  const menu = (r: Row): RowAction[] => {
    if (r.kind === "invite")
      return [
        { label: "Invite again", hidden: !canInvite || suspended || r.status !== "expired", onSelect: () => void runAction(() => reinviteMemberFn({ data: { id: r.id } }), "Invite sent", () => router.invalidate()) },
        { label: "Cancel invite", destructive: true, hidden: !canCancel || r.status !== "invited", onSelect: () => setCancelling(r.id) },
      ];
    const box = r.mailbox ? mailboxActions.actions(r.mailbox) : [];
    if (r.kind === "mailbox") return box;
    const member = people.members.find((m) => m.id === r.id);
    return [
      { label: "Edit access", hidden: !canManage || !member?.canEdit || (!ownerActor && member?.roles.includes("owner")), onSelect: () => setChanging(r.id) },
      ...box,
      { label: "Remove member", destructive: true, hidden: !canRemove || !member?.canEdit, onSelect: () => setRemoving(r.id) },
    ];
  };

  // The row's first plain action sits in the row so the common step is one click; the rest stay in the menu.
  const quick = (r: Row) => (r.kind === "mailbox" ? undefined : menu(r).find((a) => !a.hidden && !a.destructive && a.onSelect));

  const changingMember = people.members.find((m) => m.id === changing);
  const removingMember = people.members.find((m) => m.id === removing);
  const cancellingInvite = people.invites.find((i) => i.id === cancelling);
  const filtered = needle || search.status || search.mailbox;

  return (
    <>
      <PageHeader />
      {suspended ? <SuspendedNotice /> : null}
      <Toolbar
        search={<SearchInput value={q} placeholder="Search name or email" onChange={setQ} />}
        filters={
          <FilterMenu
            facets={canManageMail ? FACETS : FACETS.slice(0, 1)}
            value={search}
            onChange={(next) => void navigate({ search: (prev) => ({ ...prev, status: oneOf(STATUSES, next.status), mailbox: oneOf(MAILBOX_STATES, next.mailbox) }), replace: true })}
          />
        }
      >
        {canInvite && !suspended ? (
          <CreateDialog trigger="Invite member" title="Invite member" open={open} onOpenChange={setOpen}>
            {(done) => <InviteForm done={done} grants={grants} domains={domains} apps={liveApps(shell.apps)} customRoles={customRoles} />}
          </CreateDialog>
        ) : null}
      </Toolbar>
      <ResourceTable
        columns={[
          { header: "Name", kind: "name", cell: (r) => r.name || r.email },
          { header: "Email", secondary: true, cell: (r) => r.email },
          { header: "Role", cell: (r) => (r.role ? <Badge variant="outline">{r.role}</Badge> : "—") },
          { header: "Status", cell: (r) => (r.status === "former" ? <Badge variant="outline">Former member</Badge> : <StatusBadge status={r.status} />) },
          ...(canManageMail
            ? [{ header: "Mailbox", secondary: true, cell: (r: Row) => (r.mailbox ? <Badge variant={r.mailbox.closed ? "neutral" : "success"}>{r.mailbox.closed ? "Closed" : "Open"}</Badge> : "—") }]
            : []),
          {
            header: "",
            secondary: true,
            cell: (r: Row) => {
              const action = quick(r);
              return action ? (
                <Button variant="outline" onClick={action.onSelect}>
                  {action.label}
                </Button>
              ) : null;
            },
          },
        ]}
        rows={rows}
        rowKey={(r) => r.key}
        rowLabel={(r) => r.name || r.email}
        menu={menu}
        empty={
          <EmptyState
            icon={Users}
            title={filtered ? "No one matches" : "No members yet"}
            description={filtered ? "Try a different name, email or filter." : "Invite people to share this workspace."}
          />
        }
      />
      {mailboxActions.dialogs}
      {changingMember ? (
        <EditAccessDialog
          key={changingMember.id}
          member={changingMember}
          customRoles={customRoles}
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
