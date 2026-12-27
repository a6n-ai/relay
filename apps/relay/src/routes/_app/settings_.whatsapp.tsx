import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { Button } from "@foundry/ui/admin/button";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { createFileRoute, Link } from "@tanstack/react-router";
import MessageCircle from "lucide-react/icons/message-circle";
import { PageDenied } from "../../components/page/page-denied";
import { ResourceTable } from "../../components/page/resource-table";
import { StatusBadge } from "../../components/page/status-badge";
import { Toolbar } from "../../components/page/toolbar";
import { PageHeader } from "../../components/shell/page-header";
import { fetchWhatsAppNumbers } from "../../console/whatsapp.fns";

export const Route = createFileRoute("/_app/settings_/whatsapp")({
  staticData: { title: "WhatsApp accounts", copy: "The Meta accounts your numbers come from. You can connect as many as you need." },
  loader: () => fetchWhatsAppNumbers(),
  pendingComponent: loadingState(WhatsAppAccountsPage),
  component: WhatsAppAccountsPage,
});

function WhatsAppAccountsPage() {
  const page = whileLoading(Route.useLoaderData());
  if (page === null) return <PageDenied />;
  const numbersOf = (accountId: string) => page?.numbers.filter((n) => n.accountId === accountId).length ?? 0;
  return (
    <>
      <PageHeader />
      <Toolbar>
        <Button render={<Link to="/settings/whatsapp/connect" />}>Connect account</Button>
      </Toolbar>
      <ResourceTable
        columns={[
          { header: "Account", kind: "name", cell: (a) => a.name || a.wabaId },
          { header: "Connected with", secondary: true, cell: (a) => (a.ownApp ? "Your own Meta app" : "Relay's Meta app") },
          { header: "Numbers", secondary: true, numeric: true, cell: (a) => numbersOf(a.id) },
          { header: "Status", cell: (a) => <StatusBadge status={a.status === "connected" ? "active" : "disconnected"} /> },
        ]}
        rows={page?.accounts}
        rowKey={(a) => a.id}
        rowLabel={(a) => a.name || a.wabaId}
        rowHref={(a) => ({ to: "/settings/whatsapp/$accountId", params: { accountId: a.id } })}
        empty={<EmptyState icon={MessageCircle} title="No WhatsApp account yet" description="Connect a WhatsApp Business account to use its numbers in Relay." />}
      />
    </>
  );
}
