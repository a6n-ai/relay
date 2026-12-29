import { createFileRoute, useRouter } from "@tanstack/react-router";
import { Bot, Unplug } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "../../components/kit/empty-state";
import { TextWithCopyButton } from "../../components/kit/copy-text";
import { formatDate } from "../../components/lib/format-date";
import { confirmAction } from "../../components/lib/run-action";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { ResourceTable } from "../../components/page/resource-table";
import { SettingsCard } from "../../components/page/settings-card";
import { PageHeader } from "../../components/shell/page-header";
import { disconnectAiClientFn, fetchAiClients } from "../../console/ai.fns";
import type { AiScope } from "../../shared/ai-scopes";

export const Route = createFileRoute("/_app/settings_/ai")({
  staticData: { title: "AI apps", copy: "Let Claude, ChatGPT, Cursor and other AI apps use Relay for you." },
  loader: () => fetchAiClients(),
  pendingComponent: () => <ListSkeleton columns={3} rows={3} />,
  component: AiApps,
});

const SHORT: Record<AiScope, string> = { "relay:read": "See", "relay:write": "Change", "relay:send": "Send" };

function AiApps() {
  const { clients, url } = Route.useLoaderData();
  const router = useRouter();
  const [leaving, setLeaving] = useState<string | null>(null);
  const name = clients.find((c) => c.clientId === leaving)?.name ?? "this app";
  const command = `claude mcp add --transport http relay ${url}`;

  return (
    <>
      <PageHeader />
      <SettingsCard
        title="Connect an AI app"
        description="Add this address as a connector, also called an MCP server, in your AI app. It then asks you to sign in and allow it."
        footer="The AI acts as you, within your role. For Claude Code, run the command above."
      >
        <div className="flex min-w-0 flex-col items-start gap-3">
          <TextWithCopyButton textToCopy={url} textLabel="Relay's address for AI apps">
            {url}
          </TextWithCopyButton>
          <TextWithCopyButton textToCopy={command} textLabel="the Claude Code command" ellipsis>
            {command}
          </TextWithCopyButton>
        </div>
      </SettingsCard>
      <div className="mt-6">
        <ResourceTable
          columns={[
            { header: "App", kind: "name", cell: (c) => c.name },
            { header: "Can", cell: (c) => c.scopes.map((s) => SHORT[s]).join(", ") },
            { header: "Connected", sort: (c) => Number(new Date(c.connectedAt ?? 0)), cell: (c) => formatDate(c.connectedAt ?? NaN, "UTC").slice(0, 10) },
          ]}
          quick={(c) => ({ label: `Disconnect ${c.name}`, icon: Unplug, onSelect: () => setLeaving(c.clientId) })}
          rows={clients}
          rowKey={(c) => c.clientId}
          empty={<EmptyState icon={Bot} title="No AI apps connected" description="Apps you allow appear here, and you can disconnect them at any time." />}
        />
      </div>
      <ConfirmDialog
        open={leaving !== null}
        onOpenChange={(o) => !o && setLeaving(null)}
        title={`Disconnect ${name}?`}
        description="It loses access to Relay at once. API keys, webhooks and automations it made keep working until you remove them."
        confirmLabel="Disconnect"
        onConfirm={async () => {
          if (leaving) await confirmAction(() => disconnectAiClientFn({ data: { clientId: leaving } }), "AI app disconnected", () => router.invalidate());
        }}
      />
    </>
  );
}
