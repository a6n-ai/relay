import { Button } from "@foundry/ui/admin/button";
import { Entity, EntityContent } from "@foundry/ui/admin/entity";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { createFileRoute, Link } from "@tanstack/react-router";
import Phone from "lucide-react/icons/phone";
import { EntitySection } from "../../components/page/entity-section";
import { PageDenied } from "../../components/page/page-denied";
import { ResourceTable } from "../../components/page/resource-table";
import { StatusBadge } from "../../components/page/status-badge";
import { Toolbar } from "../../components/page/toolbar";
import { PageHeader } from "../../components/shell/page-header";
import { fetchWhatsAppNumbers } from "../../console/whatsapp.fns";

type Page = Awaited<ReturnType<typeof fetchWhatsAppNumbers>>;
type NumberRow = NonNullable<Page>["numbers"][number];

export const Route = createFileRoute("/_app/whatsapp_/numbers")({
  staticData: { title: "WhatsApp numbers", copy: "The numbers you write from, and who can use each one." },
  loader: () => fetchWhatsAppNumbers(),
  pendingComponent: loadingState(NumbersPage),
  component: NumbersPage,
});

function NumbersPage() {
  const page: Page | undefined = whileLoading(Route.useLoaderData());
  if (page === null) return <PageDenied />;
  const accounts: NonNullable<Page>["accounts"] = page?.accounts ?? [];
  const several = accounts.length > 1;
  return (
    <>
      <PageHeader />
      <Toolbar>
        <Button render={<Link to="/whatsapp/numbers/connect" />}>Connect account</Button>
      </Toolbar>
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
        rowHref={(n) => ({ to: "/whatsapp/numbers/$numberId", params: { numberId: n.id } })}
        empty={<EmptyState icon={Phone} title="No WhatsApp number yet" description="Connect your WhatsApp account and its numbers show here." />}
      />
      {accounts.length > 0 ? (
        <div className="px-4 pt-8 pb-8">
          <EntitySection title="WhatsApp accounts" description="Each one belongs to a Meta business account. You can connect as many as you need." empty="">
            {accounts.map((a) => (
              <Entity
                key={a.id}
                right={
                  <>
                    <StatusBadge status={a.status === "connected" ? "active" : "disconnected"} />
                    <Button variant="outline" render={<Link to="/whatsapp/numbers/accounts/$accountId" params={{ accountId: a.id }} />}>
                      Manage account
                    </Button>
                  </>
                }
              >
                <EntityContent fill title={a.name || a.wabaId} description={a.ownApp ? "Your own Meta app" : "Relay's Meta app"} />
              </Entity>
            ))}
          </EntitySection>
        </div>
      ) : null}
    </>
  );
}
