import { toast } from "../../components/kit/toast";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { confirmAction } from "../../components/lib/run-action";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { PageDenied } from "../../components/page/page-denied";
import { errorText } from "../../components/lib/error-text";
import { FilterMenu } from "../../components/page/filter-menu";
import { LoadMore } from "../../components/page/load-more";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { EmptyState } from "../../components/kit/empty-state";
import { SearchInput } from "../../components/kit/toolbar";
import { MailCheckIcon } from "lucide-react";
import { PageHeader } from "../../components/shell/page-header";
import { formatWhen } from "../../components/lib/format-date";
import { ResourceTable } from "../../components/page/resource-table";
import { useCan } from "../../components/lib/use-can";
import { deleteFailureFn, fetchFailures, replayFailureFn } from "../../console/failures.fns";
import { liveApps } from "../../shared/scope";
import { str } from "../../components/lib/route-search";

type FailuresSearch = { appId?: string; q?: string; cursor?: string };

export const Route = createFileRoute("/_app/messages_/failures")({
  staticData: { title: "Failed", copy: "Messages that reached Relay but could not be accepted." },
  validateSearch: (raw: Record<string, unknown>): FailuresSearch => ({
    appId: str(raw.appId),
    q: str(raw.q),
    cursor: str(raw.cursor),
  }),
  loaderDeps: ({ search }) => ({ appId: search.appId, q: search.q, cursor: search.cursor }),
  loader: ({ deps }) => fetchFailures({ data: deps }),
  pendingComponent: loadingState(FailuresPage),
  component: FailuresPage,
});

function FailuresPage(): ReactNode {
  const page = whileLoading(Route.useLoaderData());
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/messages/failures" });
  const [query, setQuery] = useUrlFilter("q", { resetCursor: true });
  const canManage = useCan({ mailbox: ["manage"] });
  const [deleting, setDeleting] = useState<string | null>(null);

  if (page === null) {
    return <PageDenied />;
  }

  async function retry(failureId: string) {
    try {
      const result = await replayFailureFn({ data: { id: failureId } });
      if (result.outcome === "inserted") {
        toast.success("Delivered to the inbox", {
          description: (
            <Link to="/messages/$messageId" params={{ messageId: result.messageId }} className="underline">
              Open message
            </Link>
          ),
        });
      } else if (result.outcome === "duplicate") {
        toast("Already in the inbox");
      } else {
        toast.error(result.error);
      }
      await router.invalidate();
    } catch (err) {
      toast.error(errorText(err, "Could not retry this message."));
    }
  }

  async function remove(failureId: string) {
    await confirmAction(() => deleteFailureFn({ data: { id: failureId } }), "Message deleted", () => router.invalidate());
  }

  const target = page?.rows.find((f) => f.id === deleting);
  return (
    <>
      <PageHeader />
      <Toolbar
        search={<SearchInput value={query} onChange={setQuery} placeholder="From or to address" />}
        filters={
          <FilterMenu
            facets={[{ key: "appId", label: "App", options: liveApps(shell.apps, search.appId).map((a) => ({ value: a.id, label: a.name })) }]}
            value={search}
            onChange={(next) => navigate({ search: (prev) => ({ ...prev, appId: str(next.appId), cursor: undefined }), replace: true })}
          />
        }
      />
      <ResourceTable
        columns={[
          { header: "Received", sort: (f) => Number(new Date(f.receivedAt)), kind: "time", secondary: true, cell: (f) => formatWhen(f.receivedAt) },
          { header: "From", secondary: true, cell: (f) => f.envelopeFrom ?? "—" },
          { header: "To", cell: (f) => f.envelopeTo },
          // No detail page to open, so the reason wraps instead of being cut.
          { header: "Error", cell: (f) => <span className="block min-w-36 max-w-80 break-words whitespace-normal">{f.error}</span> },
          { header: "Attempts", secondary: true, numeric: true, cell: (f) => f.attempts },
        ]}
        rows={page?.rows}
        rowKey={(f) => f.id}
        rowLabel={(f) => f.envelopeTo}
        empty={search.appId || search.q ? "No failed messages match." : <EmptyState icon={MailCheckIcon} title="Nothing failed to arrive" description="Messages that could not be accepted appear here, ready to retry." />}
        menu={(f) => [
          { label: "Retry", onSelect: () => retry(f.id), hidden: !canManage },
          { label: "Delete", onSelect: () => setDeleting(f.id), destructive: true, hidden: !canManage },
        ]}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={target ? `Delete the message to ${target.envelopeTo}?` : "Delete this message?"}
        description="The message is removed and will not be retried."
        confirmLabel="Delete message"
        onConfirm={async () => {
          if (deleting) await remove(deleting);
        }}
      />
      <LoadMore
        empty={!page?.rows?.length}
        hasMore={Boolean(page?.nextCursor)}
        to="/messages/failures"
        search={{ appId: search.appId, q: search.q, cursor: page?.nextCursor }}
        resetTo={search.cursor ? "/messages/failures" : undefined}
        resetSearch={{ appId: search.appId, q: search.q }}
      />
    </>
  );
}
