import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { Badge } from "@foundry/ui/admin/badge";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { MailXIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Hint } from "../../components/form/text";
import { formatWhen } from "../../components/lib/format-date";
import { str, trimmed } from "../../components/lib/route-search";
import { FilterMenu } from "../../components/page/filter-menu";
import { LoadMore } from "../../components/page/load-more";
import { PageDenied } from "../../components/page/page-denied";
import { ResourceTable } from "../../components/page/resource-table";
import { StatStrip } from "../../components/page/stat-tile";
import { Toolbar } from "../../components/page/toolbar";
import { PageHeader } from "../../components/shell/page-header";
import { fetchBounces } from "../../console/messages.fns";
import { BOUNCE_DAYS, type BounceKind } from "../../shared/bounces";

export const Route = createFileRoute("/_app/messages_/bounces")({
  staticData: { title: "Bounces", copy: "Emails that could not be delivered, and why." },
  validateSearch: (search: Record<string, unknown>): { domain?: string; cursor?: string } => ({
    domain: trimmed(search.domain),
    cursor: str(search.cursor),
  }),
  loaderDeps: ({ search }) => ({ domain: search.domain, cursor: search.cursor }),
  loader: ({ deps }) => fetchBounces({ data: deps }),
  pendingComponent: loadingState(BouncesPage),
  component: BouncesPage,
});

const KIND = {
  permanent: { tone: "danger", label: "Permanent" },
  temporary: { tone: "warning", label: "Temporary" },
  unknown: { tone: "neutral", label: "Unknown" },
} as const satisfies Record<BounceKind, { tone: string; label: string }>;

const fmt = (n: number) => n.toLocaleString("en-CA");
// One decimal: a bounce rate matters well before it moves by a whole percent.
const percent = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "—");

function BouncesPage(): ReactNode {
  const page = whileLoading(Route.useLoaderData());
  const { domain, cursor } = Route.useSearch();
  const navigate = useNavigate();
  if (page === null) return <PageDenied />;
  const shown = page?.domains.filter((d) => !domain || d.domain === domain);
  const sent = shown?.reduce((n, d) => n + d.sent, 0);
  const bounced = shown?.reduce((n, d) => n + d.bounced, 0);
  // A domain that sent nothing lately can still be the one in the URL.
  const domains = [...new Set([...(domain ? [domain] : []), ...(page?.domains.map((d) => d.domain) ?? [])])].sort();
  return (
    <>
      <PageHeader />
      <div className="grid gap-2 px-4 pb-4">
        <StatStrip
          stats={[
            { label: "Sent", value: sent === undefined ? undefined : fmt(sent) },
            { label: "Bounced", value: bounced === undefined ? undefined : fmt(bounced) },
            { label: "Bounce rate", value: sent === undefined || bounced === undefined ? undefined : percent(bounced, sent) },
          ]}
        />
        <Hint size="xs">
          {domain ?? "All domains"}, last {BOUNCE_DAYS} days
        </Hint>
      </div>
      <Toolbar
        filters={
          <FilterMenu
            facets={[{ key: "domain", label: "Domain", options: domains.map((d) => ({ value: d, label: d })) }]}
            value={{ domain }}
            onChange={(next) => void navigate({ to: "/messages/bounces", search: { domain: trimmed(next.domain) } })}
          />
        }
      />
      <ResourceTable
        columns={[
          { header: "To", cell: (b) => b.toEmail ?? "—" },
          {
            header: "Reason",
            cell: (b) => (
              <div className="flex max-w-96 flex-col">
                <span>{b.reason}</span>
                {b.diagnostic ? (
                  <span className="truncate text-xs text-muted-foreground" title={b.diagnostic}>
                    {b.diagnostic}
                  </span>
                ) : null}
              </div>
            ),
          },
          { header: "Kind", cell: (b) => <Badge variant={KIND[b.kind].tone}>{KIND[b.kind].label}</Badge> },
          { header: "From", secondary: true, cell: (b) => b.fromEmail ?? "—" },
          { header: "Bounced", secondary: true, kind: "time", cell: (b) => formatWhen(b.createdAt) },
        ]}
        rows={page?.rows}
        rowKey={(b) => b.id}
        rowLabel={(b) => `the email to ${b.toEmail ?? "an unknown address"}`}
        rowHref={(b) => ({ to: "/messages/$messageId", params: { messageId: b.messageId } })}
        empty={<EmptyState icon={MailXIcon} title={domain ? `No bounces from ${domain}` : "No bounces"} description="An email that cannot be delivered shows up here with the reason." />}
      />
      <LoadMore
        hasMore={Boolean(page?.nextCursor)}
        to="/messages/bounces"
        search={{ domain, cursor: page?.nextCursor }}
        resetTo={cursor ? "/messages/bounces" : undefined}
        resetSearch={{ domain }}
      />
    </>
  );
}
