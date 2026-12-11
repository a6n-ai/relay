import { Badge } from "@foundry/ui/badge";
import { Button } from "@foundry/ui/button";
import { toast } from "@foundry/ui/toast";
import { createFileRoute, Link, useRouter, useSearch } from "@tanstack/react-router";
import { GlobeIcon } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { PageDenied } from "../../components/page/page-denied";
import { DnsRecords } from "../../components/domains/dns-records";
import { DomainDeleteDialog } from "../../components/domains/domain-delete-dialog";
import { errorText } from "../../components/lib/error-text";
import { confirmAction, runAction } from "../../components/lib/run-action";
import { ResourceTable } from "../../components/page/resource-table";
import { StatusBadge } from "../../components/page/status-badge";
import { useCan } from "../../components/lib/use-can";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { FilterMenu } from "../../components/page/filter-menu";
import { FormPanel } from "../../components/form/form-parts";
import { SettingsCard } from "../../components/page/settings-card";
import { ResourceCard, ResourceGrid } from "../../components/page/resource-grid";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { SearchInput, Toolbar } from "@foundry/ui/admin/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { ViewToggle } from "../../components/page/view-toggle";
import { type View, viewPref } from "../../components/page/view-pref";
import { PageHeader } from "../../components/shell/page-header";
import {
  checkDomainFn,
  closePersonalMailboxFn,
  fetchAddresses,
  fetchDomains,
  fetchPersonalMailboxes,
  releaseDomainFn,
  reopenPersonalMailboxFn,
  removeAddressFn,
  setDomainProtectedFn,
} from "../../console/domains.fns";
import { Hint, Mono } from "../../components/form/text";
import { KIND_LABEL } from "../../components/lib/address-kinds";
import { formatWhen } from "../../components/lib/format-date";
import { oneOf, str } from "../../components/lib/route-search";
import type { RowAction } from "../../components/page/row-menu";

export const Route = createFileRoute("/_app/domains")({
  staticData: { title: "Domains", copy: "Domains you send from and receive on, and the addresses on them." },
  validateSearch: (search: Record<string, unknown>) => ({
    q: str(search.q),
    status: oneOf(["verified", "pending", "failed"] as const, search.status),
  }),
  loader: async () => {
    const domains = await fetchDomains();
    if (!domains) return null;
    return { domains, addresses: await fetchAddresses(), personal: (await fetchPersonalMailboxes()) ?? [] };
  },
  pendingComponent: () => <ListSkeleton columns={3} sections={["Domains", "Addresses"]} search filter view action />,
  component: DomainsPage,
});

const STATUS_FACET = {
  key: "status",
  label: "Status",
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
  const [view, setView] = useState<View>(() => viewPref.read("/domains"));
  const canWrite = useCan({ sending: ["write"] });
  const canManageMail = useCan({ mailbox: ["manage"] });
  const [releasing, setReleasing] = useState<{ id: string; domain: string } | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; domain: string } | null>(null);
  const [removing, setRemoving] = useState<{ id: string; email: string } | null>(null);
  const [closing, setClosing] = useState<{ id: string; email: string } | null>(null);
  if (!data) {
    return <PageDenied />;
  }
  const needle = q.trim().toLowerCase();
  const domains = data.domains.filter(
    (d) => (!needle || d.domain.toLowerCase().includes(needle)) && (!search.status || d.status === search.status),
  );
  const addressCount = new Map<string, number>();
  for (const a of data.addresses) {
    const d = a.email.slice(a.email.lastIndexOf("@") + 1);
    addressCount.set(d, (addressCount.get(d) ?? 0) + 1);
  }
  const addresses = needle
    ? data.addresses.filter((a) => [a.email, a.appName, a.displayName ?? ""].some((v) => v.toLowerCase().includes(needle)))
    : data.addresses;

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
  const remove = (id: string) => confirmAction(() => removeAddressFn({ data: { id } }), "Address removed", () => router.invalidate());

  const closeMailbox = (id: string) => confirmAction(() => closePersonalMailboxFn({ data: { id } }), "Mailbox closed", () => router.invalidate());
  const reopenMailbox = (id: string) =>
    runAction(() => reopenPersonalMailboxFn({ data: { id } }), "Mailbox reopened", () => router.invalidate(), "Could not reopen the mailbox");

  const domainMenu = (d: (typeof domains)[number]): RowAction[] => [
    { label: "Check now", hidden: !canWrite, onSelect: () => void check(d.id) },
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
        view={<ViewToggle route="/domains" value={view} onChange={setView} />}
      >
        {canWrite ? (
          <Button variant="outline" render={<Link to="/domains/addresses/new" search={{ appId: scopeParam }} />}>
            Add address
          </Button>
        ) : null}
        {canWrite ? <Button render={<Link to="/domains/new" />}>Add domain</Button> : null}
      </Toolbar>

      <FormPanel className="max-w-none">
      {view === "grid" ? (
        <section className="-mx-4">
        <h2 className="px-4 pb-2 text-base font-semibold">Domains</h2>
        <ResourceGrid
          items={domains}
          rowKey={(d) => d.id}
          rowLabel={(d) => d.domain}
          menu={domainMenu}
          empty={domainsEmpty}
          card={(d) => (
            <ResourceCard
              title={<Mono>{d.domain}</Mono>}
              badge={
                <div className="flex items-center gap-2">
                  <StatusBadge status={d.status} />
                  {d.protected ? <Badge variant="warning">Protected</Badge> : null}
                </div>
              }
              hints={[`${addressCount.get(d.domain) ?? 0} ${addressCount.get(d.domain) === 1 ? "address" : "addresses"} · ${d.sesRegion}`]}
            />
          )}
        />
        </section>
      ) : (
        <SettingsCard title="Domains" description="Domains you send from and receive on.">
        <ResourceTable
          columns={[
            {
              header: "Domain",
              cell: (d) => (
                <div className="flex flex-col gap-1">
                  <Mono>{d.domain}</Mono>
                  {d.protected ? (
                    <>
                      <Badge variant="warning">Protected</Badge>
                      <Hint as="span" size="xs">Mail sent from this domain stops if it is released or deleted.</Hint>
                    </>
                  ) : null}
                </div>
              ),
            },
            { header: "Status", cell: (d) => <StatusBadge status={d.status} /> },
            { header: "DNS", secondary: true, cell: (d) => <DnsRecords records={d.records} /> },
          ]}
          rows={domains}
          rowKey={(d) => d.id}
          rowLabel={(d) => d.domain}
          menu={domainMenu}
          empty={domainsEmpty}
        />
        </SettingsCard>
      )}

      <SettingsCard title="Addresses" description="The addresses on those domains.">
      <ResourceTable
        columns={[
          {
            header: "Address",
            cell: (a) =>
              canWrite || canManageMail ? (
                <Link to="/domains/addresses/$addressId" params={{ addressId: a.id }} className="font-mono text-xs hover:underline">
                  {a.email}
                </Link>
              ) : (
                <Mono>{a.email}</Mono>
              ),
          },
          { header: "App", secondary: true, cell: (a) => a.appName },
          { header: "Name", secondary: true, cell: (a) => a.displayName ?? "—" },
          { header: "Reply-To", secondary: true, cell: (a) => a.replyTo ?? "—" },
          { header: "Mail", secondary: true, cell: (a) => KIND_LABEL[a.kind] },
        ]}
        rows={addresses}
        rowKey={(a) => a.id}
        rowLabel={(a) => a.email}
        menu={(a) => [
          { label: "Edit", hidden: !(canWrite || canManageMail), to: "/domains/addresses/$addressId", params: { addressId: a.id } },
          { label: "Remove", hidden: !canWrite, destructive: true, onSelect: () => setRemoving({ id: a.id, email: a.email }) },
        ]}
        empty={needle ? "No addresses match your search." : "No addresses yet. Add one on a verified domain to send from it."}
      />
      </SettingsCard>
      {canManageMail ? (
        <SettingsCard title="Personal mailboxes" description="One mailbox for each member who was invited with one.">
          <ResourceTable
            columns={[
              { header: "Address", cell: (m) => <Mono>{m.email}</Mono> },
              { header: "Owner", cell: (m) => m.ownerName },
              { header: "Recovery email", secondary: true, cell: (m) => (m.recoveryEmail ? <Mono>{m.recoveryEmail}</Mono> : "—") },
              { header: "Status", cell: (m) => <Badge variant={m.closed ? "neutral" : "success"}>{m.closed ? "Closed" : "Open"}</Badge> },
              { header: "Created", secondary: true, cell: (m) => formatWhen(m.createdAt) },
            ]}
            rows={data.personal}
            rowKey={(m) => m.id}
            rowLabel={(m) => m.email}
            menu={(m) => [
              { label: "Open mail", hidden: !m.canRead, to: "/messages", search: { dir: "in", addressId: m.id } },
              { label: "Close", hidden: m.closed, destructive: true, onSelect: () => setClosing({ id: m.id, email: m.email }) },
              { label: "Reopen", hidden: !m.closed, onSelect: () => void reopenMailbox(m.id) },
            ]}
            empty="No personal mailboxes yet."
          />
        </SettingsCard>
      ) : null}
      </FormPanel>
      <ConfirmDialog
        open={closing !== null}
        onOpenChange={(o) => !o && setClosing(null)}
        title={`Close ${closing?.email ?? "this mailbox"}?`}
        description="Mail to it stops being received and its owner can no longer send from it. You can reopen it while the owner is still a member."
        confirmLabel="Close mailbox"
        onConfirm={async () => {
          if (closing) await closeMailbox(closing.id);
        }}
      />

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
