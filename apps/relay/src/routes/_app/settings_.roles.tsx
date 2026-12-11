import { createFileRoute, useRouter } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { CreateDialog } from "@foundry/ui/admin/create-dialog";
import { SearchInput } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { str } from "../../components/lib/route-search";
import { Toolbar } from "../../components/page/toolbar";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { PageDenied } from "../../components/page/page-denied";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { EntitySection } from "../../components/page/entity-section";
import { RowMenu } from "../../components/page/row-menu";
import { Entity, EntityContent } from "@foundry/ui/admin/entity";
import { FormPanel } from "../../components/form/form-parts";
import { confirmAction } from "../../components/lib/run-action";
import { useCan } from "../../components/lib/use-can";
import { RoleForm } from "../../components/settings/role-form";
import { PageHeader } from "../../components/shell/page-header";
import { deleteRoleFn, fetchRoles } from "../../console/roles.fns";
import { ROLE_LABEL, isOrgRole } from "../../shared/roles";

export const Route = createFileRoute("/_app/settings_/roles")({
  staticData: { title: "Roles", copy: "What each role can do in this workspace." },
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({ q: str(search.q) }),
  loader: () => fetchRoles(),
  pendingComponent: () => <ListSkeleton columns={3} rows={4} entity search action />,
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

  const [query, setQuery] = useUrlFilter("q");

  if (!roles) {
    return <PageDenied />;
  }
  const label = (name: string) => (isOrgRole(name) ? ROLE_LABEL[name] : name);
  const q = query.trim().toLowerCase();
  const shown = q ? roles.filter((r) => label(r.name).toLowerCase().includes(q)) : roles;
  const openedRole = roles.find((r) => r.name === opened);
  const deletingRole = roles.find((r) => r.id === deleting);

  return (
    <>
      <PageHeader />
      <Toolbar search={<SearchInput value={query} onChange={setQuery} placeholder="Search roles" />}>
        {canCreate ? (
          <CreateDialog trigger="New role" title="New role">
            {(done) => <RoleForm grants={grants} done={done} />}
          </CreateDialog>
        ) : null}
      </Toolbar>
      <FormPanel className="max-w-none">
        <EntitySection empty={roles.length > 0 ? "No roles match your search." : <EmptyState icon={ShieldCheck} title="No roles" description="Built-in roles appear here." />}>
          {shown.map((r) => (
            <Entity
              key={r.name}
              link={<button type="button" aria-label={`Open ${label(r.name)}`} onClick={() => setOpened(r.name)} />}
              right={<RowMenu label={`${label(r.name)} actions`} actions={[{ label: "Delete role", destructive: true, hidden: r.builtIn || !canDelete, onSelect: () => setDeleting(r.id) }]} />}
            >
              <EntityContent fill title={label(r.name)} description={`${r.builtIn ? "Built-in" : "Custom"} · ${r.members} ${r.members === 1 ? "member" : "members"}`} />
            </Entity>
          ))}
        </EntitySection>
      </FormPanel>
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
