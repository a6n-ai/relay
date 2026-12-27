import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { createFileRoute } from "@tanstack/react-router";
import Phone from "lucide-react/icons/phone";
import { PageDenied } from "../../components/page/page-denied";
import { ResourceTable } from "../../components/page/resource-table";
import { StatusBadge } from "../../components/page/status-badge";
import { PageHeader } from "../../components/shell/page-header";
import { fetchWhatsAppNumbers } from "../../console/whatsapp.fns";

export const Route = createFileRoute("/_app/whatsapp_/numbers")({
  staticData: { title: "WhatsApp numbers", copy: "The numbers you write from, and who can use each one." },
  loader: () => fetchWhatsAppNumbers(),
  pendingComponent: loadingState(NumbersPage),
  component: NumbersPage,
});

function NumbersPage() {
  const numbers = whileLoading(Route.useLoaderData());
  if (numbers === null) return <PageDenied />;
  return (
    <>
      <PageHeader />
      <ResourceTable
        columns={[
          { header: "Number", kind: "name", cell: (n) => n.phone },
          { header: "App", secondary: true, cell: (n) => n.appName || "—" },
          { header: "Shared with", secondary: true, cell: (n) => (n.shared === 0 ? "Owners and admins" : `${n.shared} ${n.shared === 1 ? "member or team" : "members and teams"}`) },
          { header: "Status", cell: (n) => <StatusBadge status={n.status} /> },
        ]}
        rows={numbers}
        rowKey={(n) => n.id}
        rowLabel={(n) => n.phone}
        rowHref={(n) => ({ to: "/whatsapp/numbers/$numberId", params: { numberId: n.id } })}
        empty={<EmptyState icon={Phone} title="No WhatsApp number yet" description="Ask Relay to connect your number. It then shows here." />}
      />
    </>
  );
}
