import type { ReactNode } from "react";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { Button } from "../../components/kit/button";
import { createFileRoute, Link } from "@tanstack/react-router";
import { GlobeIcon } from "lucide-react";
import { PageDenied } from "../../components/page/page-denied";
import { useCan } from "../../components/lib/use-can";
import { EmptyState } from "../../components/kit/empty-state";
import { FilterMenu } from "../../components/page/filter-menu";
import { FormPanel } from "../../components/form/form-parts";
import { AddressList } from "../../components/domains/address-list";
import { formatWhen } from "../../components/lib/format-date";
import { ResourceTable } from "../../components/page/resource-table";
import { StatusBadge } from "../../components/page/status-badge";
import { SearchInput } from "../../components/kit/toolbar";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { PageHeader } from "../../components/shell/page-header";
import { fetchAddresses, fetchDomains } from "../../console/domains.fns";
import { oneOf, str } from "../../components/lib/route-search";

export const Route = createFileRoute("/_app/domains")({
  staticData: { title: "Domains", copy: "Domains you send from and receive on. Apps send from the addresses on them, and mail sent to those addresses shows up in Mail." },
  validateSearch: (search: Record<string, unknown>) => ({
    q: str(search.q),
    status: oneOf(["verified", "pending", "failed"] as const, search.status),
  }),
  loader: async () => {
    const [domains, addresses] = await Promise.all([fetchDomains(), fetchAddresses()]);
    if (!domains || !addresses) return null;
    return { domains, addresses };
  },
  pendingComponent: loadingState(DomainsPage),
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

function DomainsPage(): ReactNode {
  const data = whileLoading(Route.useLoaderData());
  const [q, setQ] = useUrlFilter("q");
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const canWrite = useCan({ sending: ["write"] });
  if (data === null) {
    return <PageDenied />;
  }
  const needle = q.trim().toLowerCase();
  const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1);
  const matchesAddress = (a: NonNullable<typeof data>["addresses"][number]) => [a.email, a.appName, a.displayName ?? ""].some((v) => v.toLowerCase().includes(needle));
  const addressesByDomain = new Map<string, NonNullable<typeof data>["addresses"]>();
  const addresses = data?.addresses ?? [];
  const domains = data?.domains ?? [];
  for (const a of addresses) addressesByDomain.set(domainOf(a.email), [...(addressesByDomain.get(domainOf(a.email)) ?? []), a]);
  // A search finds a domain by its own name or by an address on it.
  const shown = domains.filter(
    (d) =>
      (!search.status || d.status === search.status) &&
      (!needle || d.domain.includes(needle) || (addressesByDomain.get(d.domain) ?? []).some(matchesAddress)),
  );
  const known = new Set(domains.map((d) => d.domain));
  const orphans = addresses.filter((a) => !known.has(domainOf(a.email)) && (!needle || matchesAddress(a)));
  const openRow = (d: { id: string }) => ({ to: "/domains/$domainId" as const, params: { domainId: d.id } });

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
      <PageHeader actions={<>
        {canWrite ? <Button render={<Link to="/domains/new" />}>Add domain</Button> : null}
      </>} />
      <Toolbar
        search={<SearchInput value={q} onChange={setQ} placeholder="Search domains and addresses" />}
        filters={<FilterMenu facets={[STATUS_FACET]} value={search} onChange={(next) => void navigate({ to: ".", search: (prev) => ({ ...prev, status: oneOf(["verified", "pending", "failed"] as const, next.status) }) })} />}
      />

      <ResourceTable
        columns={[
          { header: "Domain", kind: "name", cell: (d) => d.domain },
          { header: "Status", cell: (d) => <StatusBadge status={d.status} /> },
          { header: "Addresses", numeric: true, secondary: true, cell: (d) => addressesByDomain.get(d.domain)?.length ?? 0 },
          { header: "Added", sort: (d) => Number(new Date(d.createdAt)), secondary: true, cell: (d) => <span className="tabular-nums">{formatWhen(d.createdAt)}</span> },
        ]}
        rows={data ? shown : undefined}
        rowKey={(d) => d.id}
        rowHref={openRow}
        rowLabel={(d) => d.domain}
        empty={domainsEmpty}
      />
      {orphans.length > 0 ? (
        <FormPanel>
          <AddressList title="Other addresses" description="These are not on any of your domains." addresses={orphans} empty="" />
        </FormPanel>
      ) : null}
    </>
  );
}
