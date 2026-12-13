import { Button } from "@foundry/ui/admin/button";
import { Card, CardContent, CardHeader, CardTitle } from "@foundry/ui/card";
import { Link } from "@tanstack/react-router";
import type { fetchOverview } from "../console/overview.fns";
import { PageDenied } from "./page/page-denied";
import { MeterBar } from "./page/meter-bar";
import { Hint, SectionTitle } from "./form/text";
import { createItems } from "./shell/nav";
import { PageHeader } from "./shell/page-header";
import { StatStrip } from "./page/stat-tile";
import { rate } from "./campaigns/rate";
import { dayName, monthName } from "./lib/format-date";
import { type Shell } from "../shared/views";
import { isSuspended } from "../shared/limits";

type OverviewData = NonNullable<Awaited<ReturnType<typeof fetchOverview>>>;

function GetStarted({ shell }: { shell: Shell }) {
  const rows = createItems(shell.active?.grants ?? [], isSuspended(shell.active?.status)).flatMap((c) => (c.start ? [{ ...c, ...c.start }] : []));
  if (rows.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Get started</CardTitle>
      </CardHeader>
      <CardContent className="grid divide-y">
        {rows.map((r) => (
          <div key={r.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
            <r.icon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <SectionTitle as="p">{r.title}</SectionTitle>
              <Hint>{r.line}</Hint>
            </div>
            <Button variant="outline" render={<Link to={r.to} search={r.new ? { new: r.new } : undefined} />}>
              {r.cta}
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

const fmt = (n: number) => n.toLocaleString("en-CA");

export default function Overview({ overview, shell }: { overview: OverviewData | null; shell: Shell }) {
  if (!overview) {
    return <PageDenied />;
  }

  const { month, quota, sent, delivered, bounced, inbound, days } = overview;
  const busiest = Math.max(1, ...days.map((d) => d.sent));
  return (
    <>
      <PageHeader />
      <div className="grid gap-4 p-4">
        {shell.apps.length === 0 ? (
          <GetStarted shell={shell} />
        ) : (
          <StatStrip
            stats={[
              { label: "Sent", value: fmt(sent) },
              { label: "Delivered", value: fmt(delivered), rate: rate(delivered, sent) },
              { label: "Bounced", value: fmt(bounced), rate: rate(bounced, sent) },
              { label: "Received", value: fmt(inbound) },
            ]}
          />
        )}
        <Card>
          <CardHeader>
            <CardTitle>{`${monthName(month)} usage`}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            {quota === 0 ? (
              <p className="text-sm tabular-nums">{fmt(sent)} sent, unlimited</p>
            ) : (
              <div className="flex items-center gap-3">
                <MeterBar percent={(sent / quota) * 100} />
                <p className="text-sm tabular-nums">
                  {fmt(sent)} of {fmt(quota)}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
        {days.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle>Sent per day</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2">
              {days.map((d) => (
                <div key={d.day} className="flex items-center gap-3 text-xs">
                  <span className="w-14 shrink-0 tabular-nums text-muted-foreground">{dayName(d.day)}</span>
                  <MeterBar percent={(d.sent / busiest) * 100} />
                  <span className="w-12 text-right tabular-nums">{fmt(d.sent)}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
