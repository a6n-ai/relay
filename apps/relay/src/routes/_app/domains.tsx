import { Button } from "@foundry/ui/admin/button";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, Link, useRouter, useSearch } from "@tanstack/react-router";
import { GlobeIcon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { PageDenied } from "../../components/page/page-denied";
import { DomainDeleteDialog } from "../../components/domains/domain-delete-dialog";
import { errorText } from "../../components/lib/error-text";
import { confirmAction, runAction } from "../../components/lib/run-action";
import { useCan } from "../../components/lib/use-can";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { FilterMenu } from "../../components/page/filter-menu";
import { FormPanel } from "../../components/form/form-parts";
import { EntitySection } from "../../components/page/entity-section";
import { AddressRow } from "../../components/domains/address-row";
import { DomainRow } from "../../components/domains/domain-row";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { SearchInput } from "@foundry/ui/admin/toolbar";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { PageHeader } from "../../components/shell/page-header";
import {
  checkDomainFn,
  fetchAddresses,
  fetchDomains,
  releaseDomainFn,
  removeAddressFn,
  setDomainProtectedFn,
} from "../../console/domains.fns";
import { oneOf, str } from "../../components/lib/route-search";
import type { RowAction } from "../../components/page/row-menu";

export const Route = createFileRoute("/_app/domains")({
  staticData: { title: "Domains", copy: "Domains you send from and receive on, and the addresses on them." },
  validateSearch: (search: Record<string, unknown>) => ({
    q: str(search.q),
    status: oneOf(["verified", "pending", "failed"] as const, search.status),
  }),
  loader: async () => {
    const [domains, addresses] = await Promise.all([fetchDomains(), fetchAddresses()]);
    if (!domains || !addresses) return null;
    return { domains, addresses };
  },
  pendingComponent: () => <ListSkeleton entity nested columns={3} rows={3} sections={["Domains"]} search filter action />,
  component: DomainsPage,
});

const STATUS_FACET = {
  key: "status",
  label: "Domain status",
  options: [
    { value: "verified", label: "Verified" },
    { value: "pending", label: "Pending" },
    { value: "failed", label: "Failed" },
  ],
};

function DomainsPage() {
  const data = Route.useLoaderData();
  const [q, setQ] = useUrlFilter("q");
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { appId: scopeParam } = useSearch({ strict: false }) as { appId?: string };
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const canWrite = useCan({ sending: ["write"] });
  const canManageMail = useCan({ mailbox: ["manage"] });
  const [releasing, setReleasing] = useState<{ id: string; domain: string } | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; domain: string } | null>(null);
  const [removing, setRemoving] = useState<{ id: string; email: string } | null>(null);
  if (!data) {
    return <PageDenied />;
  }
  const needle = q.trim().toLowerCase();
  const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1);
  const matchesAddress = (a: (typeof data.addresses)[number]) => [a.email, a.appName, a.displayName ?? ""].some((v) => v.toLowerCase().includes(needle));
  const addressesByDomain = new Map<string, typeof data.addresses>();
  for (const a of data.addresses) addressesByDomain.set(domainOf(a.email), [...(addressesByDomain.get(domainOf(a.email)) ?? []), a]);
  // A search that names the domain keeps all its addresses; one that names an address keeps its domain and that address.
  const shown = data.domains
    .filter((d) => !search.status || d.status === search.status)
    .flatMap((d) => {
      const all = addressesByDomain.get(d.domain) ?? [];
      if (!needle || d.domain.toLowerCase().includes(needle)) return [{ domain: d, addresses: all, total: all.length }];
      const hits = all.filter(matchesAddress);
      return hits.length ? [{ domain: d, addresses: hits, total: all.length }] : [];
    });
  const known = new Set(data.domains.map((d) => d.domain));
  const orphans = data.addresses.filter((a) => !known.has(domainOf(a.email)) && (!needle || matchesAddress(a)));
  async function check(id: string) {
    try {
      const { status } = await checkDomainFn({ data: { id } });
      if (status === "verified") toast.success("Domain verified");
      else toast("Not verified yet", { description: "DNS can take a while to update." });
      await router.invalidate();
    } catch (err) {
      toast.error(errorText(err, "Could not check the domain"));
    }
  }

  const release = (id: string) => confirmAction(() => releaseDomainFn({ data: { id } }), "Domain released", () => router.invalidate());
  const setProtected = (id: string, protectedNow: boolean) =>
    runAction(() => setDomainProtectedFn({ data: { id, protected: protectedNow } }), protectedNow ? "Domain protected" : "Domain unprotected", () => router.invalidate(), "Could not change protection");
  const addressRow = (a: (typeof data.addresses)[number]) => (
    <AddressRow
      key={a.id}
      address={a}
      link={canWrite || canManageMail ? <Link to="/domains/addresses/$addressId" params={{ addressId: a.id }} aria-label={`Open ${a.email}`} /> : undefined}
      actions={[
        { label: "Edit", hidden: !(canWrite || canManageMail), to: "/domains/addresses/$addressId", params: { addressId: a.id } },
        { label: "Remove", hidden: !canWrite, destructive: true, onSelect: () => setRemoving({ id: a.id, email: a.email }) },
      ]}
    />
  );
  const remove = (id: string) => confirmAction(() => removeAddressFn({ data: { id } }), "Address removed", () => router.invalidate());


  const domainMenu = (d: (typeof data.domains)[number]): RowAction[] => [
    { label: "Add address", hidden: !canWrite, to: "/domains/addresses/new", search: { appId: scopeParam } },
    { label: "Check now", hidden: !canWrite || d.status !== "verified", onSelect: () => void check(d.id) },
    { label: d.protected ? "Unprotect" : "Protect", hidden: !shell.platformAdmin, onSelect: () => void setProtected(d.id, !d.protected) },
    { label: "Release", hidden: !(shell.platformAdmin && d.releasable), onSelect: () => setReleasing({ id: d.id, domain: d.domain }) },
    { label: "Delete", hidden: !shell.platformAdmin, destructive: true, onSelect: () => setDeleting({ id: d.id, domain: d.domain }) },
  ];

  const domainsEmpty = needle || search.status ? (
    "No domains match your filters."
  ) : (
    <EmptyState
      icon={GlobeIcon}
      title="No domains yet"
      description="Add a domain to send from your own address."
      action={
        canWrite ? (
          <Button variant="outline" render={<Link to="/domains/new" />}>
            Add domain
          </Button>
        ) : undefined
      }
    />
  );

  return (
    <>
      <PageHeader />
      <Toolbar
        search={<SearchInput value={q} onChange={setQ} placeholder="Search domains and addresses" />}
        filters={<FilterMenu facets={[STATUS_FACET]} value={search} onChange={(next) => void navigate({ to: ".", search: (prev) => ({ ...prev, status: oneOf(["verified", "pending", "failed"] as const, next.status) }) })} />}
      >
        {canWrite ? (
          <Button variant="outline" className="max-sm:hidden" render={<Link to="/domains/addresses/new" search={{ appId: scopeParam }} />}>
            Add address
          </Button>
        ) : null}
        {canWrite ? <Button render={<Link to="/domains/new" />}>Add domain</Button> : null}
      </Toolbar>

      <FormPanel className="max-w-none">
        <EntitySection title="Domains" description="Each domain with the addresses on it. Apps send from these addresses, and mail sent to them shows up in Mail." empty={domainsEmpty}>
          {shown.map(({ domain: d, addresses, total }) => (
            <DomainRow
              key={d.id}
              domain={d}
              addresses={total}
              actions={domainMenu(d)}
              onCheck={canWrite && d.status !== "verified" ? () => void check(d.id) : undefined}
            >
              {addresses.length > 0 ? addresses.map(addressRow) : null}
            </DomainRow>
          ))}
        </EntitySection>
        {orphans.length > 0 ? (
          <EntitySection title="Other addresses" description="These are not on any of your domains." empty="">
            {orphans.map(addressRow)}
          </EntitySection>
        ) : null}
      </FormPanel>

      <ConfirmDialog
        open={releasing !== null}
        onOpenChange={(o) => !o && setReleasing(null)}
        title={`Release ${releasing?.domain ?? "this domain"}?`}
        description="The domain is removed from Relay and from the sending service. If you add it again, the DNS records change and you must update them."
        confirmLabel="Release domain"
        onConfirm={async () => {
          if (releasing) await release(releasing.id);
        }}
      />
      {deleting ? <DomainDeleteDialog id={deleting.id} domain={deleting.domain} open onOpenChange={(o) => !o && setDeleting(null)} /> : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.email ?? "this address"}?`}
        description="Mail to it stops being received, its access grants are deleted, and the app can no longer send from it."
        confirmLabel="Remove address"
        onConfirm={async () => {
          if (removing) await remove(removing.id);
        }}
      />
    </>
  );
}
