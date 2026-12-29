import { Badge } from "../kit/badge";
import { EmptyState } from "../kit/empty-state";
import { MailXIcon } from "lucide-react";
import { BOUNCE_DAYS, type BounceKind, type BounceView, type DomainBounces } from "../../shared/bounces";
import { Hint } from "../form/text";
import { formatWhen } from "../lib/format-date";
import { ResourceTable } from "../page/resource-table";
import { StatStrip } from "../page/stat-tile";

const KIND = {
  permanent: { tone: "danger", label: "Permanent" },
  temporary: { tone: "warning", label: "Temporary" },
  unknown: { tone: "neutral", label: "Unknown" },
} as const satisfies Record<BounceKind, { tone: string; label: string }>;

export const RECENT_BOUNCES = "Open one to see the email and why it came back.";

const fmt =(n: number) => n.toLocaleString("en-CA");
// One decimal: a bounce rate matters well before it moves by a whole percent.
const percent = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "—");

/** Mail sent and bounced lately, from one domain or from all of them. `domains` is undefined while the page loads. */
export function BounceStats({ domains, domain }: { domains: DomainBounces[] | undefined; domain?: string }) {
  const shown = domains?.filter((d) => !domain || d.domain === domain);
  const sent = shown?.reduce((n, d) => n + d.sent, 0);
  const bounced = shown?.reduce((n, d) => n + d.bounced, 0);
  return (
    <div className="grid gap-2">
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
  );
}

/** Emails that came back, each opening its message. `rows` is undefined while the page loads. */
export function BouncesTable({ rows, domain, searched = false }: { rows: BounceView[] | undefined; domain?: string; searched?: boolean }) {
  return (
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
        { header: "Bounced", sort: (b) => Number(new Date(b.createdAt)), secondary: true, kind: "time", cell: (b) => formatWhen(b.createdAt) },
      ]}
      rows={rows}
      rowKey={(b) => b.id}
      rowLabel={(b) => `the email to ${b.toEmail ?? "an unknown address"}`}
      rowHref={(b) => ({ to: "/messages/$messageId", params: { messageId: b.messageId } })}
      empty={
        searched ? (
          <EmptyState icon={MailXIcon} title="No bounces match" description="Try a different address or clear the filter." />
        ) : (
          <EmptyState icon={MailXIcon} title={domain ? `No bounces from ${domain}` : "No bounces"} description="An email that cannot be delivered shows up here with the reason." />
        )
      }
    />
  );
}
