import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { Button } from "../../components/kit/button";
import { EmptyState } from "../../components/kit/empty-state";
import { SearchInput } from "../../components/kit/toolbar";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import MessageCircle from "lucide-react/icons/message-circle";
import { oneOf, str } from "../../components/lib/route-search";
import { FilterMenu } from "../../components/page/filter-menu";
import { PageDenied } from "../../components/page/page-denied";
import { ResourceTable } from "../../components/page/resource-table";
import { StatusBadge } from "../../components/page/status-badge";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { PageHeader } from "../../components/shell/page-header";
import { fetchWhatsAppNumbers } from "../../console/whatsapp.fns";

const STATES = ["connected", "disconnected"] as const;
const FACETS = [
  { key: "status", label: "Status", options: [{ value: "connected", label: "Connected" }, { value: "disconnected", label: "Disconnected" }] },
];

export const Route = createFileRoute("/_app/settings_/whatsapp")({
  staticData: { title: "WhatsApp accounts", copy: "The Meta accounts your numbers come from. You can connect as many as you need." },
  validateSearch: (raw: Record<string, unknown>): { q?: string; status?: (typeof STATES)[number] } => ({ q: str(raw.q), status: oneOf(STATES, raw.status) }),
  loader: () => fetchWhatsAppNumbers(),
  pendingComponent: loadingState(WhatsAppAccountsPage),
  component: WhatsAppAccountsPage,
});

function WhatsAppAccountsPage() {
  const page = whileLoading(Route.useLoaderData());
  const { status } = Route.useSearch();
  const navigate = useNavigate({ from: "/settings/whatsapp" });
  const [query, setQuery] = useUrlFilter("q");
  if (page === null) return <PageDenied />;
  const q = query.trim().toLowerCase();
  const shown = page?.accounts.filter(
    (a) => (!q || `${a.name} ${a.wabaId}`.toLowerCase().includes(q)) && (!status || (status === "connected") === (a.status === "connected")),
  );
  const numbersOf = (accountId: string) => page?.numbers.filter((n) => n.accountId === accountId).length ?? 0;
  return (
    <>
      <PageHeader actions={<>
        <Button render={<Link to="/settings/whatsapp/connect" />}>Connect account</Button>
      </>} />
      <Toolbar
        search={<SearchInput value={query} onChange={setQuery} placeholder="Search accounts" />}
        filters={
          <FilterMenu facets={FACETS} value={{ status }} onChange={(next) => void navigate({ search: (prev) => ({ ...prev, status: oneOf(STATES, next.status) }), replace: true })} />
        }
      />
      <ResourceTable
        columns={[
          { header: "Account", kind: "name", cell: (a) => a.name || a.wabaId },
          { header: "Connected with", secondary: true, cell: (a) => (a.ownApp ? "Your own Meta app" : "Relay's Meta app") },
          { header: "Numbers", secondary: true, numeric: true, cell: (a) => numbersOf(a.id) },
          { header: "Status", cell: (a) => <StatusBadge status={a.status === "connected" ? "active" : "disconnected"} /> },
        ]}
        rows={shown}
        rowKey={(a) => a.id}
        rowLabel={(a) => a.name || a.wabaId}
        rowHref={(a) => ({ to: "/settings/whatsapp/$accountId", params: { accountId: a.id } })}
        empty={
          page?.accounts.length ? (
            <EmptyState icon={MessageCircle} title="No accounts match" description="Try a different name or clear the filter." />
          ) : (
            <EmptyState icon={MessageCircle} title="No WhatsApp account yet" description="Connect a WhatsApp Business account to use its numbers in Relay." />
          )
        }
      />
    </>
  );
}
