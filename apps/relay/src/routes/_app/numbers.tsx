import { Button } from "@foundry/ui/admin/button";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { createFileRoute, Link } from "@tanstack/react-router";
import Phone from "lucide-react/icons/phone";
import { PageDenied } from "../../components/page/page-denied";
import { ResourceTable } from "../../components/page/resource-table";
import { StatusBadge } from "../../components/page/status-badge";
import { PageHeader } from "../../components/shell/page-header";
import { fetchWhatsAppNumbers } from "../../console/whatsapp.fns";

type Page = Awaited<ReturnType<typeof fetchWhatsAppNumbers>>;
type NumberRow = NonNullable<Page>["numbers"][number];

export const Route = createFileRoute("/_app/numbers")({
  staticData: { title: "Numbers", copy: "The WhatsApp numbers you write from, and who can use each one." },
  loader: () => fetchWhatsAppNumbers(),
  pendingComponent: loadingState(NumbersPage),
  component: NumbersPage,
});

function NumbersPage() {
  const page: Page | undefined = whileLoading(Route.useLoaderData());
  if (page === null) return <PageDenied />;
  const several = (page?.accounts.length ?? 0) > 1;
  return (
    <>
      <PageHeader />
      <ResourceTable
        columns={[
          { header: "Number", kind: "name", cell: (n) => n.phone },
          ...(several ? [{ header: "WhatsApp account", secondary: true, cell: (n: NumberRow) => n.accountName || "—" }] : []),
          { header: "App", secondary: true, cell: (n) => n.appName || "—" },
          { header: "Shared with", secondary: true, cell: (n) => (n.shared === 0 ? "Owners and admins" : `${n.shared} ${n.shared === 1 ? "member or team" : "members and teams"}`) },
          { header: "Status", cell: (n) => <StatusBadge status={n.status} /> },
        ]}
        rows={page?.numbers}
        rowKey={(n) => n.id}
        rowLabel={(n) => n.phone}
        rowHref={(n) => ({ to: "/numbers/$numberId", params: { numberId: n.id } })}
        empty={<EmptyState icon={Phone} title="No WhatsApp number yet" description="Connect your WhatsApp account and its numbers show here." action={<Button variant="outline" render={<Link to="/settings/whatsapp/connect" />}>Connect account</Button>} />}
      />
    </>
  );
}
