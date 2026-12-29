import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { ResourceTable } from "../../components/page/resource-table";
import { Switch } from "@astryxdesign/core/Switch";
import { Badge } from "../../components/kit/badge";
import { Button } from "../../components/kit/button";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { WebhookIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { CreateDialog } from "../../components/kit/create-dialog";
import { str } from "../../components/lib/route-search";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { Toolbar } from "../../components/page/toolbar";
import { PageDenied } from "../../components/page/page-denied";
import { EmptyState } from "../../components/kit/empty-state";
import { SearchInput } from "../../components/kit/toolbar";
import { MiddleTruncate } from "@foundry/ui/admin/middle-truncate";
import { PageHeader } from "../../components/shell/page-header";
import { confirmAction, runAction } from "../../components/lib/run-action";
import { SecretOnce } from "../../components/page/secret-once";
import { useCan } from "../../components/lib/use-can";
import { WEBHOOK_EVENT_LABELS, WEBHOOK_EVENT_LIST } from "../../components/webhooks/webhook-events";
import { attemptsFrom, EditWebhookForm, WebhookAttemptsField, WebhookEventsField, WebhookUrlField } from "../../components/webhooks/webhook-form";
import { WEBHOOK_ATTEMPTS_DEFAULT } from "../../shared/limits";
import { createWebhookFn, deleteWebhookFn, fetchWebhooks, updateWebhookFn } from "../../console/webhooks.fns";
import { FormBody, FormActions } from "../../components/form/form-parts";
import { type WebhookEvent } from "../../shared/mail";
import { hostOf } from "../../components/lib/path";
import { appName } from "../../shared/scope";
import { useSubmit } from "../../components/lib/use-submit";
import type { Crumb } from "../../components/shell/page-header";

const DESCRIPTION = "Where Relay tells your app about message events.";

export const Route = createFileRoute("/_app/apps_/$appId_/webhooks")({
  validateSearch: (raw: Record<string, unknown>): { q?: string } => ({ q: str(raw.q) }),
  loader: ({ params }) => fetchWebhooks({ data: { appId: params.appId } }),
  pendingComponent: loadingState(WebhooksPage),
  component: WebhooksPage,
});

function WebhooksPage() {
  const webhooks = whileLoading(Route.useLoaderData());
  const { appId } = Route.useParams();
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const canWrite = useCan({ webhook: ["write"] });
  const [query, setQuery] = useUrlFilter("q");
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const appLabel = appName(shell.apps, appId, "App");
  const crumbs: Crumb[] = [
    { label: "Apps", to: "/apps" },
    { label: appLabel, to: "/apps/$appId", params: { appId } },
    { label: "Webhooks" },
  ];
  const editing = webhooks?.find((w) => w.id === editId);
  const deleting = webhooks?.find((w) => w.id === deleteId);
  if (webhooks === null) {
    return <PageDenied crumbs={crumbs} description={DESCRIPTION} />;
  }

  return (
    <>
      <PageHeader crumbs={crumbs} description={DESCRIPTION} actions={<>
        {canWrite ? (
          <CreateDialog trigger="New webhook" title="New webhook" open={createOpen} onOpenChange={setCreateOpen}>
            {(done, lock) => <NewWebhookForm appId={appId} done={done} lock={lock} />}
          </CreateDialog>
        ) : null}
      </>} />
      <Toolbar search={<SearchInput value={query} onChange={setQuery} placeholder="Search webhooks" />} />
      <ResourceTable
        columns={[
          { header: "Address", text: (w) => w.url, cell: (w) => <MiddleTruncate value={w.url} tail={12} className="font-mono" /> },
          { header: "Events", secondary: true, cell: (w) => w.events.map((e) => WEBHOOK_EVENT_LABELS[e]).join(", ") || "—" },
          {
            header: "Enabled",
            text: (w) => (w.enabled ? "On" : "Off"),
            cell: (w) =>
              canWrite ? (
                <Switch
                  label={`Enabled for ${w.url}`}
                  isLabelHidden
                  value={w.enabled}
                  onChange={(on: boolean) =>
                    runAction(
                      () => updateWebhookFn({ data: { appId, id: w.id, enabled: on } }),
                      on ? "Webhook turned on" : "Webhook turned off",
                      () => router.invalidate(),
                    )
                  }
                />
              ) : (
                <Badge variant={w.enabled ? "secondary" : "outline"}>{w.enabled ? "On" : "Off"}</Badge>
              ),
          },
        ]}
        rows={webhooks?.filter((w) => w.url.toLowerCase().includes(query.trim().toLowerCase()))}
        rowKey={(w) => w.id}
        rowLabel={(w) => w.url}
        rowHref={(w) => ({ to: "/apps/$appId/webhooks/$webhookId", params: { appId, webhookId: w.id } })}
        menu={(w) => [
          { label: "Edit webhook", hidden: !canWrite, onSelect: () => setEditId(w.id) },
          { label: "View deliveries", hidden: !canWrite, to: "/apps/$appId/webhooks/$webhookId", params: { appId, webhookId: w.id } },
          { label: "Delete webhook", destructive: true, hidden: !canWrite, onSelect: () => setDeleteId(w.id) },
        ]}
        empty={
          webhooks?.length ? (
            <EmptyState icon={WebhookIcon} title="No webhooks match" description="Try a different address." />
          ) : (
            <EmptyState
              icon={WebhookIcon}
              title="No webhooks yet"
              description="Relay calls your URL when mail is received."
              action={canWrite ? <Button variant="outline" onClick={() => setCreateOpen(true)}>New webhook</Button> : undefined}
            />
          )
        }
      />
      <CreateDialog
        title="Edit webhook"
        open={editing !== undefined}
        onOpenChange={(o) => {
          if (!o) setEditId(null);
        }}
      >
        {(done) => (editing ? <EditWebhookForm key={editing.id} appId={appId} webhook={editing} done={done} /> : null)}
      </CreateDialog>
      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(o) => {
          if (!o) setDeleteId(null);
        }}
        title={deleting ? `Delete webhook for ${hostOf(deleting.url)}?` : "Delete this webhook?"}
        description="Relay stops calling this URL right away. Deliveries still waiting are marked failed."
        confirmLabel="Delete webhook"
        onConfirm={async () => {
          if (deleteId) await confirmAction(() => deleteWebhookFn({ data: { appId, id: deleteId } }), "Webhook deleted", () => router.invalidate());
        }}
      />
    </>
  );
}


function NewWebhookForm({ appId, done, lock }: { appId: string; done: () => void; lock: (locked: boolean) => void }) {
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<WebhookEvent[]>(WEBHOOK_EVENT_LIST);
  const [attempts, setAttempts] = useState(String(WEBHOOK_ATTEMPTS_DEFAULT));
  const maxAttempts = attemptsFrom(attempts);
  const [created, setCreated] = useState<string | null>(null);
  const { pending, run } = useSubmit();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (events.length === 0 || maxAttempts === null) return;
    await run(async () => {
      const result = await createWebhookFn({ data: { appId, url, events, maxAttempts } });
      setCreated(result.secret);
      lock(true);
    }, "Could not create the webhook.", { success: "Webhook created" });
  }

  if (created) return <SecretOnce secret={created} label="Signing secret" onDone={done} />;

  return (
    <FormBody onSubmit={submit}>
      <WebhookUrlField value={url} onChange={setUrl} />
      <WebhookEventsField value={events} onChange={setEvents} />
      <WebhookAttemptsField value={attempts} onChange={setAttempts} />
      <FormActions cancel submitLabel="Create webhook" pending={pending} pendingLabel="Creating…" disabled={events.length === 0 || maxAttempts === null} disabledReason={events.length === 0 ? "Pick at least one event." : "Check the number of attempts."} />
    </FormBody>
  );
}
