import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { CreateDialog } from "@foundry/ui/admin/create-dialog";
import { Toolbar } from "@foundry/ui/admin/toolbar";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { PageDenied } from "../../components/page/page-denied";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { ResourceTable } from "../../components/page/resource-table";
import { confirmAction } from "../../components/lib/run-action";
import { useCan } from "../../components/lib/use-can";
import { RoleForm } from "../../components/settings/role-form";
import { PageHeader } from "../../components/shell/page-header";
import { deleteRoleFn, fetchRoles } from "../../console/roles.fns";
import { ROLE_LABEL, isOrgRole } from "../../shared/roles";

export const Route = createFileRoute("/_app/settings_/roles")({
  staticData: { title: "Roles", copy: "What each role can do in this workspace." },
  loader: () => fetchRoles(),
  pendingComponent: () => <ListSkeleton columns={3} action />,
  component: RolesPage,
});

function RolesPage() {
  const roles = Route.useLoaderData();
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const grants = shell.active?.grants ?? [];
  const canCreate = useCan({ ac: ["create"] });
  const canUpdate = useCan({ ac: ["update"] });
  const canDelete = useCan({ ac: ["delete"] });
  const [opened, setOpened] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  if (!roles) {
    return <PageDenied />;
  }
  const label = (name: string) => (isOrgRole(name) ? ROLE_LABEL[name] : name);
  const openedRole = roles.find((r) => r.name === opened);
  const deletingRole = roles.find((r) => r.id === deleting);

  return (
    <>
      <PageHeader />
      {canCreate ? (
        <Toolbar>
          <CreateDialog trigger="New role" title="New role">
            {(done) => <RoleForm grants={grants} done={done} />}
          </CreateDialog>
        </Toolbar>
      ) : null}
      <ResourceTable
        columns={[
          { header: "Name", cell: (r) => label(r.name) },
          { header: "Type", cell: (r) => (r.builtIn ? "Built-in" : "Custom") },
          { header: "Members", cell: (r) => String(r.members) },
        ]}
        rows={roles}
        rowKey={(r) => r.name}
        rowLabel={(r) => label(r.name)}
        empty={<EmptyState icon={ShieldCheck} title="No roles" description="Built-in roles appear here." />}
        menu={(r) => [
          { label: r.builtIn || !canUpdate ? "View permissions" : "Edit role", onSelect: () => setOpened(r.name) },
          { label: "Delete role", destructive: true, hidden: r.builtIn || !canDelete, onSelect: () => setDeleting(r.id) },
        ]}
      />
      <CreateDialog title={openedRole ? label(openedRole.name) : "Role"} open={openedRole !== undefined} onOpenChange={(o) => !o && setOpened(null)}>
        {(done) => (openedRole ? <RoleForm key={openedRole.name} role={canUpdate ? openedRole : { ...openedRole, builtIn: true }} grants={grants} done={done} /> : null)}
      </CreateDialog>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deletingRole?.name ?? "this role"}?`}
        description="Only a role nobody has can be deleted."
        confirmLabel="Delete role"
        onConfirm={async () => {
          const id = deleting;
          if (id) await confirmAction(() => deleteRoleFn({ data: { id } }), "Role deleted", () => router.invalidate());
        }}
      />
    </>
  );
}
