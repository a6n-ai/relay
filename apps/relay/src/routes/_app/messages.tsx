import type { ReactNode } from "react";
import { ToggleGroup, ToggleGroupItem } from "@foundry/ui/toggle-group";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { MailIcon } from "lucide-react";
import { PageDenied } from "../../components/page/page-denied";
import { type MessagesSearch, parseMessagesSearch } from "../../components/messages/messages-search";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { LoadMore } from "../../components/page/load-more";
import { SearchInput } from "@foundry/ui/admin/toolbar";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { ResourceTable } from "../../components/page/resource-table";
import { PageHeader } from "../../components/shell/page-header";
import { STATUS, StatusBadge } from "../../components/page/status-badge";
import { fetchMessages } from "../../console/messages.fns";
import { formatWhen } from "../../components/lib/format-date";
import { SHOWN_STATUSES, shownStatus } from "../../shared/mail";
import { status } from "../../components/lib/route-search";

export const Route = createFileRoute("/_app/messages")({
  staticData: { title: "Mail", copy: "Every email your apps send, with its delivery status. Received mail and its conversations are under Inbox.", scoped: "all" },
  validateSearch: (raw: Record<string, unknown>): MessagesSearch => parseMessagesSearch(raw),
  loaderDeps: ({ search }) => search,
  loader: ({ deps: { appId, ...rest } }) => fetchMessages({ data: { ...rest, app: appId } }),
  pendingComponent: loadingState(MessagesPage),
  component: MessagesPage,
});

function MessagesPage(): ReactNode {
  const page = whileLoading(Route.useLoaderData());
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/messages" });
  const [email, setEmail] = useUrlFilter("email", { resetCursor: true });

  if (page === null) {
    return <PageDenied />;
  }
  const filtered = Boolean(search.status || search.email || search.appId);
  const empty =
    page?.restricted && search.dir === "in" ? (
      <EmptyState icon={MailIcon} title="No addresses are shared with you yet." description="Ask an owner or admin to share one with you." />
    ) : filtered ? (
      <EmptyState icon={MailIcon} title="No messages match these filters" description="Try a different search or clear the filters." />
    ) : (
      <EmptyState
        icon={MailIcon}
        title="No messages yet"
        description={search.dir === "in" ? "Messages sent to your addresses show up here." : "Messages you send through the API show up here."}
      />
    );
  return (
    <>
      <PageHeader />
      <Toolbar
        search={
          <SearchInput
            value={email}
            onChange={setEmail}
            placeholder="From or to address"
          />
        }
        filters={
          // Received mail is all one state, so the chips only show there to clear a status from the URL.
          search.dir === "out" || search.status ? (
            <ToggleGroup
              type="single"
              variant="outline"
              aria-label="Status"
              // Five statuses: tighter on a phone, and it scrolls by itself on the narrowest ones instead of moving the page.
              className="max-w-full overflow-x-auto max-sm:*:shrink-0 max-sm:*:px-2"
              value={search.status ?? ""}
              onValueChange={(next) => navigate({ search: (prev) => ({ ...prev, status: status(next), cursor: undefined }), replace: true })}
            >
              {SHOWN_STATUSES.map((s) => (
                <ToggleGroupItem key={s} value={s}>
                  {STATUS[s].label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : undefined
        }
      />
      <ResourceTable
        columns={[
          { header: "When", kind: "time", cell: (m) => formatWhen(m.createdAt) },
          { header: "From / To", secondary: true, cell: (m) => (m.direction === "out" ? m.toEmail : m.fromEmail) ?? "—" },
          { header: "Subject", kind: "name", cell: (m) => m.subject || "(no subject)" },
          { header: "Status", cell: (m) => <StatusBadge status={shownStatus(m)} direction={m.direction} /> },
        ]}
        rows={page?.rows}
        rowKey={(m) => m.id}
        rowHref={(m) => ({ to: "/messages/$messageId", params: { messageId: m.id } })}
        rowLabel={(m) => m.subject || "(no subject)"}
        empty={empty}
      />
      <LoadMore
        hasMore={Boolean(page?.nextCursor)}
        to="/messages"
        search={{ ...search, cursor: page?.nextCursor }}
        resetTo={search.cursor ? "/messages" : undefined}
        resetSearch={{ ...search, cursor: undefined }}
      />
    </>
  );
}
