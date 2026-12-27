import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { Button } from "@foundry/ui/admin/button";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import Megaphone from "lucide-react/icons/megaphone";
import { formatWhen } from "../../components/lib/format-date";
import { str } from "../../components/lib/route-search";
import { shellCache } from "../../components/lib/shell-cache";
import { useCan } from "../../components/lib/use-can";
import { useLive } from "../../components/lib/use-live";
import { LoadMore } from "../../components/page/load-more";
import { PageDenied } from "../../components/page/page-denied";
import { ResourceTable } from "../../components/page/resource-table";
import { StatusBadge } from "../../components/page/status-badge";
import { Toolbar } from "../../components/page/toolbar";
import { PageHeader } from "../../components/shell/page-header";
import { fetchWhatsAppCampaigns } from "../../console/whatsapp.fns";

export const Route = createFileRoute("/_app/whatsapp_/campaigns")({
  staticData: { title: "WhatsApp campaigns", copy: "One WhatsApp message to everyone on a segment who agreed to it." },
  validateSearch: (search: Record<string, unknown>): { cursor?: string } => ({ cursor: str(search.cursor) }),
  loaderDeps: ({ search }) => ({ cursor: search.cursor }),
  loader: ({ deps }) => fetchWhatsAppCampaigns({ data: deps }),
  pendingComponent: loadingState(WhatsAppCampaignsPage),
  component: WhatsAppCampaignsPage,
});

function WhatsAppCampaignsPage() {
  const page = whileLoading(Route.useLoaderData());
  const { cursor } = Route.useSearch();
  const canSend = useCan({ campaign: ["send"] });
  const router = useRouter();
  useLive("whatsapp", () => {
    shellCache.keepOnce();
    return router.invalidate();
  });
  if (page === null || (page && "missing" in page)) return <PageDenied />;
  const phones = new Map(page?.numbers.map((n) => [n.id, n.phone]));
  const create = canSend ? <Button render={<Link to="/whatsapp/campaigns/new" />}>New campaign</Button> : null;
  return (
    <>
      <PageHeader />
      {create ? <Toolbar>{create}</Toolbar> : null}
      <ResourceTable
        columns={[
          { header: "Name", kind: "name", cell: (c) => c.name },
          { header: "Template", secondary: true, cell: (c) => c.templateName },
          { header: "Number", secondary: true, cell: (c) => phones.get(c.numberId) ?? "—" },
          { header: "Time", secondary: true, cell: (c) => formatWhen(c.startedAt ?? c.scheduledAt) },
          { header: "Status", cell: (c) => <StatusBadge status={c.status} /> },
        ]}
        rows={page?.campaigns}
        rowKey={(c) => c.id}
        rowLabel={(c) => c.name}
        rowHref={(c) => ({ to: "/whatsapp/campaigns/$campaignId", params: { campaignId: c.id } })}
        empty={<EmptyState icon={Megaphone} title="No WhatsApp campaigns yet" description="Send an approved template to everyone on a segment who agreed to WhatsApp." />}
      />
      <LoadMore
        hasMore={Boolean(page?.nextCursor)}
        to="/whatsapp/campaigns"
        search={{ cursor: page?.nextCursor ?? undefined }}
        resetTo={cursor ? "/whatsapp/campaigns" : undefined}
        resetSearch={{}}
      />
    </>
  );
}
