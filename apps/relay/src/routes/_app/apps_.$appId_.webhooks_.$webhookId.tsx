import { Description, DescriptionList } from "../../components/kit/description";
import { MiddleTruncate } from "@foundry/ui/admin/middle-truncate";
import { TextWithCopyButton } from "../../components/kit/copy-text";
import { Badge } from "../../components/kit/badge";
import { Button } from "../../components/kit/button";
import { toast } from "../../components/kit/toast";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { SendIcon } from "lucide-react";
import { useState } from "react";
import { CreateDialog } from "../../components/kit/create-dialog";
import { PageDenied } from "../../components/page/page-denied";
import { errorText } from "../../components/lib/error-text";
import { EmptyState } from "../../components/kit/empty-state";
import { LoadMore } from "../../components/page/load-more";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { CellWhen, ResourceTable } from "../../components/page/resource-table";
import { PageHeader } from "../../components/shell/page-header";
import { runAction } from "../../components/lib/run-action";
import { StatusBadge } from "../../components/page/status-badge";
import { useCan } from "../../components/lib/use-can";
import { deliveryActions, hasMessagePage } from "../../components/webhooks/webhook-delivery-actions";
import { WEBHOOK_EVENT_LABELS } from "../../components/webhooks/webhook-events";
import { EditWebhookForm } from "../../components/webhooks/webhook-form";
import { fetchDeliveries, retryDeliveryFn } from "../../console/webhooks.fns";
import { formatDate, formatWhen } from "../../components/lib/format-date";
import { type DeliveryView } from "../../shared/views";
import { appName } from "../../shared/scope";
import { hostOf } from "../../components/lib/path";
import type { Crumb } from "../../components/shell/page-header";

export const Route = createFileRoute("/_app/apps_/$appId_/webhooks_/$webhookId")({
  loader: ({ params }) => fetchDeliveries({ data: { appId: params.appId, webhookId: params.webhookId } }),
  pendingComponent: () => <ListSkeleton crumbs={[{ label: "Apps", to: "/apps" }, { label: "Webhooks" }]} columns={6} />,
  component: DeliveriesPage,
});

type Page = { rows: DeliveryView[]; nextCursor: string | null };

function DeliveriesPage() {
  const page = Route.useLoaderData();
  const { appId, webhookId } = Route.useParams();
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const canWrite = useCan({ webhook: ["write"] });
  const seesAll = useCan({ webhook: ["log_all"] });
  const [older, setOlder] = useState<Page | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const appLabel = appName(shell.apps, appId, "App");
  const base: Crumb[] = [
    { label: "Apps", to: "/apps" },
    { label: appLabel, to: "/apps/$appId", params: { appId } },
    { label: "Webhooks", to: "/apps/$appId/webhooks", params: { appId } },
  ];

  if (!page) {
    return <PageDenied crumbs={[...base, { label: "Deliveries" }]} />;
  }

  const rows = [...page.rows, ...(older?.rows ?? [])];
  const nextCursor = older ? older.nextCursor : page.nextCursor;
  const host = hostOf(page.webhook.url);

  async function loadOlder() {
    if (!nextCursor) return;
    setLoadingOlder(true);
    try {
      const next = await fetchDeliveries({ data: { appId, webhookId, cursor: nextCursor } });
      if (next) setOlder({ rows: [...(older?.rows ?? []), ...next.rows], nextCursor: next.nextCursor });
    } catch (err) {
      toast.error(errorText(err, "Could not load older deliveries."));
    } finally {
      setLoadingOlder(false);
    }
  }

  return (
    <>
      <PageHeader description="Where Relay sends this app's events, and what was delivered."
        crumbs={[...base, { label: host }]}
        actions={
          canWrite ? (
            <Button type="button" variant="outline" onClick={() => setEditOpen(true)}>
              Edit webhook
            </Button>
          ) : undefined
        }
      />
      <CreateDialog title="Edit webhook" open={editOpen} onOpenChange={setEditOpen}>
        {(done) => (
          <EditWebhookForm
            appId={appId}
            webhook={{ id: webhookId, url: page.webhook.url, events: page.webhook.events, maxAttempts: page.webhook.maxAttempts }}
            done={done}
          />
        )}
      </CreateDialog>
      <div className="grid grid-cols-1 gap-4 pb-4">
        <DescriptionList columns={2} className="px-4">
          <Description title="URL" content={<TextWithCopyButton textToCopy={page.webhook.url} textLabel="URL" className="font-mono" />} />
          <Description title="Events" content={page.webhook.events.map((e) => WEBHOOK_EVENT_LABELS[e]).join(", ")} />
          <Description title="Attempts" content={`Up to ${page.webhook.maxAttempts}`} />
          <Description title="State" content={<Badge variant={page.webhook.enabled ? "secondary" : "outline"}>{page.webhook.enabled ? "Enabled" : "Disabled"}</Badge>} />
        </DescriptionList>
        <ResourceTable
          columns={[
            { header: "When", sort: (d) => Number(new Date(d.createdAt)), cell: (d) => <CellWhen when={formatDate(d.createdAt)} text={formatWhen(d.createdAt)} /> },
            {
              header: "Message",
              cell: (d) => (
                hasMessagePage(d.event) ? (
                  <Link to="/messages/$messageId" params={{ messageId: d.messageId }} className="flex w-24 font-mono text-xs hover:underline sm:w-48">
                    <MiddleTruncate value={d.messageId} />
                  </Link>
                ) : (
                  <span className="flex w-24 font-mono text-xs sm:w-48">
                    <MiddleTruncate value={d.messageId} />
                  </span>
                )
              ),
            },
            { header: "Status", cell: (d) => <StatusBadge status={d.status} /> },
            { header: "Attempts", secondary: true, numeric: true, cell: (d) => d.attempts },
            { header: "Response", secondary: true, numeric: true, cell: (d) => (d.responseStatus === null ? "—" : d.responseStatus) },
            { header: "Last error", secondary: true, cell: (d) => d.lastError ?? "—" },
          ]}
          rows={rows}
          rowKey={(d) => d.id}
          rowLabel={(d) => `delivery from ${formatWhen(d.createdAt)}`}
          menu={(d) =>
            deliveryActions(d, canWrite, () => {
              setOlder(null);
              void runAction(
                () => retryDeliveryFn({ data: { appId, id: d.id } }),
                "Retry queued",
                () => router.invalidate(),
              );
            })
          }
          empty={
            <EmptyState
              icon={SendIcon}
              title={seesAll ? "No deliveries yet" : "No deliveries you can see"}
              description={seesAll ? "Each new message that matches this webhook is listed here." : "You see deliveries for mail on addresses shared with you."}
            />
          }
        />
        <LoadMore hasMore={Boolean(nextCursor)} loading={loadingOlder} onMore={loadOlder} />
      </div>
    </>
  );
}
