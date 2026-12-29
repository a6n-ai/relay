import { Button } from "../../components/kit/button";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { EmptyState } from "../../components/kit/empty-state";
import { SearchInput } from "../../components/kit/toolbar";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import Phone from "lucide-react/icons/phone";
import { str } from "../../components/lib/route-search";
import { useCan } from "../../components/lib/use-can";
import { FilterMenu } from "../../components/page/filter-menu";
import { PageDenied } from "../../components/page/page-denied";
import { ResourceTable } from "../../components/page/resource-table";
import { STATUS, StatusBadge } from "../../components/page/status-badge";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { PageHeader } from "../../components/shell/page-header";
import { fetchWhatsAppNumbers } from "../../console/whatsapp.fns";

type Page = Awaited<ReturnType<typeof fetchWhatsAppNumbers>>;
type NumberRow = NonNullable<Page>["numbers"][number];

export const Route = createFileRoute("/_app/numbers")({
  staticData: { title: "Numbers", copy: "The WhatsApp numbers you write from, and who can use each one." },
  validateSearch: (raw: Record<string, unknown>): { q?: string; status?: string; accountId?: string } => ({ q: str(raw.q), status: str(raw.status), accountId: str(raw.accountId) }),
  loader: () => fetchWhatsAppNumbers(),
  pendingComponent: loadingState(NumbersPage),
  component: NumbersPage,
});

function NumbersPage() {
  const page: Page | undefined = whileLoading(Route.useLoaderData());
  const { status, accountId } = Route.useSearch();
  const navigate = useNavigate({ from: "/numbers" });
  const [query, setQuery] = useUrlFilter("q");
  const manages = useCan({ whatsapp: ["manage"] });
  if (page === null) return <PageDenied />;
  const several = (page?.accounts.length ?? 0) > 1;
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  const shown = page?.numbers.filter(
    (n) =>
      (!q || `${n.accountName ?? ""} ${n.appName ?? ""}`.toLowerCase().includes(q) || (digits !== "" && n.phone.replace(/\D/g, "").includes(digits))) &&
      (!status || n.status === status) &&
      (!accountId || n.accountId === accountId),
  );
  const facets = [
    { key: "status", label: "Status", options: [...new Set(page?.numbers.map((n) => n.status))].map((s) => ({ value: s, label: STATUS[s].label })) },
    ...(several ? [{ key: "accountId", label: "WhatsApp account", options: (page?.accounts ?? []).map((a) => ({ value: a.id, label: a.name || a.wabaId })) }] : []),
  ];
  return (
    <>
      <PageHeader actions={<>
        {manages ? <Button render={<Link to="/settings/whatsapp/connect" />}>Connect account</Button> : null}
      </>} />
      <Toolbar
        search={<SearchInput value={query} onChange={setQuery} placeholder="Search numbers" />}
        filters={
          <FilterMenu
            facets={facets}
            value={{ status, accountId }}
            onChange={(next) => void navigate({ search: (prev) => ({ ...prev, status: str(next.status), accountId: str(next.accountId) }), replace: true })}
          />
        }
      />
      <ResourceTable
        columns={[
          { header: "Number", kind: "name", cell: (n) => n.phone },
          ...(several ? [{ header: "WhatsApp account", secondary: true, cell: (n: NumberRow) => n.accountName || "—" }] : []),
          { header: "App", secondary: true, cell: (n) => n.appName || "—" },
          { header: "Shared with", secondary: true, cell: (n) => (n.shared === 0 ? "Owners and admins" : `${n.shared} ${n.shared === 1 ? "member or team" : "members and teams"}`) },
          { header: "Status", cell: (n) => <StatusBadge status={n.status} /> },
        ]}
        rows={shown}
        rowKey={(n) => n.id}
        rowLabel={(n) => n.phone}
        rowHref={(n) => ({ to: "/numbers/$numberId", params: { numberId: n.id } })}
        empty={
          page?.numbers.length ? (
            <EmptyState icon={Phone} title="No numbers match" description="Try a different number or clear the filters." />
          ) : (
            <EmptyState icon={Phone} title="No WhatsApp number yet" description="Connect your WhatsApp account and its numbers show here." action={<Button variant="outline" render={<Link to="/settings/whatsapp/connect" />}>Connect account</Button>} />
          )
        }
      />
    </>
  );
}
