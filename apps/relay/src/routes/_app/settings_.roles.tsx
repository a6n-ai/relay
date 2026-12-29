import { createFileRoute, useRouter } from "@tanstack/react-router";
import { EyeIcon, PencilIcon, ShieldCheck } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { CreateDialog } from "../../components/kit/create-dialog";
import { SearchInput } from "../../components/kit/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { str } from "../../components/lib/route-search";
import { Toolbar } from "../../components/page/toolbar";
import { EmptyState } from "../../components/kit/empty-state";
import { PageDenied } from "../../components/page/page-denied";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { ResourceTable } from "../../components/page/resource-table";
import { Badge } from "../../components/kit/badge";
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
  pendingComponent: loadingState(RolesPage),
  component: RolesPage,
});

function RolesPage(): ReactNode {
  const roles = whileLoading(Route.useLoaderData());
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const grants = shell.active?.grants ?? [];
  const canCreate = useCan({ ac: ["create"] });
  const canUpdate = useCan({ ac: ["update"] });
  const canDelete = useCan({ ac: ["delete"] });
  const [opened, setOpened] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const [query, setQuery] = useUrlFilter("q");

  if (roles === null) {
    return <PageDenied />;
  }
  const label = (name: string) => (isOrgRole(name) ? ROLE_LABEL[name] : name);
  const q = query.trim().toLowerCase();
  const shown = q ? roles?.filter((r) => label(r.name).toLowerCase().includes(q)) : roles;
  const openedRole = roles?.find((r) => r.name === opened);
  const deletingRole = roles?.find((r) => r.id === deleting);

  return (
    <>
      <PageHeader actions={<>
        {canCreate ? (
          <CreateDialog trigger="New role" title="New role">
            {(done) => <RoleForm grants={grants} done={done} />}
          </CreateDialog>
        ) : null}
      </>} />
      <Toolbar search={<SearchInput value={query} onChange={setQuery} placeholder="Search roles" />} />
      <ResourceTable
        columns={[
          { header: "Role", kind: "name", cell: (r) => label(r.name) },
          { header: "Type", cell: (r) => <Badge variant="outline">{r.builtIn ? "Built-in" : "Custom"}</Badge> },
          { header: "Members", numeric: true, cell: (r) => r.members },
        ]}
        quick={(r) => (canUpdate && !r.builtIn ? { label: "Edit role", icon: PencilIcon, onSelect: () => setOpened(r.name) } : { label: "View role", icon: EyeIcon, onSelect: () => setOpened(r.name) })}
        rows={shown}
        rowKey={(r) => r.name}
        rowLabel={(r) => label(r.name)}
        menu={(r) => [
          { label: "View role", onSelect: () => setOpened(r.name) },
          { label: "Delete role", destructive: true, hidden: r.builtIn || !canDelete, onSelect: () => setDeleting(r.id) },
        ]}
        empty={roles?.length ? <EmptyState icon={ShieldCheck} title="No roles match" description="Try a different name." /> : <EmptyState icon={ShieldCheck} title="No roles" description="Built-in roles appear here." />}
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
