import { Button } from "@foundry/ui/admin/button";
import { Card, CardContent, CardHeader, CardTitle } from "@foundry/ui/card";
import { cn } from "@foundry/ui/cn";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { fetchOverview } from "../console/overview.fns";
import { PageDenied } from "./page/page-denied";
import { MeterBar } from "./page/meter-bar";
import { Hint, SectionTitle } from "./form/text";
import { createItems } from "./shell/nav";
import { PageHeader } from "./shell/page-header";
import { SendingHealthBanner, SendingHealthCard } from "./sending-health";
import { StatStrip } from "./page/stat-tile";
import { rate } from "./campaigns/rate";
import { monthName } from "./lib/format-date";
import { BarChart, lastDays } from "./page/bar-chart";
import { formatStorage } from "../shared/bytes";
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
const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
const CHART_DAYS = 14;

function Stats({ usage }: { usage: NonNullable<OverviewData["usage"]> }) {
  const { sent, delivered, bounced, inbound } = usage;
  return (
    <StatStrip
      stats={[
        { label: "Sent", value: fmt(sent) },
        { label: "Delivered", value: fmt(delivered), rate: rate(delivered, sent) },
        { label: "Bounced", value: fmt(bounced), rate: rate(bounced, sent) },
        { label: "Received", value: fmt(inbound) },
      ]}
    />
  );
}

function Activity({ usage }: { usage: NonNullable<OverviewData["usage"]> }) {
  const { month, quota, sent, storedBytes, days } = usage;
  const bars = lastDays(days.map((d) => ({ day: d.day, value: d.sent })), CHART_DAYS);
  return (
    <Card className={bars.length > 0 ? "h-full" : undefined}>
      <CardHeader>
        <CardTitle>Sent per day</CardTitle>
        <Hint>{bars.length > 0 ? `Last ${CHART_DAYS} days of ${monthName(month)}.` : `Nothing sent in ${monthName(month)} yet.`}</Hint>
      </CardHeader>
      <CardContent className="grid flex-1 grid-rows-[1fr_auto] gap-6">
        {bars.length > 0 ? <BarChart bars={bars} label="Messages sent per day" /> : null}
        <div className="grid gap-2">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-muted-foreground">{`${monthName(month)} usage`}</span>
            <span className="tabular-nums">{quota === 0 ? `${fmt(sent)} sent, unlimited` : `${fmt(sent)} of ${fmt(quota)}`}</span>
          </div>
          {quota === 0 ? null : <MeterBar percent={(sent / quota) * 100} />}
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-muted-foreground">Mail stored</span>
            <span className="tabular-nums">{formatStorage(storedBytes)}</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// A small card: one number that matters, one line of context, and where to go next.
function InfoCard({ title, value, hint, children }: { title: string; value: string; hint: string; children?: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        <div>
          <p className="text-2xl font-semibold tabular-nums">{value}</p>
          <Hint>{hint}</Hint>
        </div>
        {children ? <div className="flex flex-wrap gap-2">{children}</div> : null}
      </CardContent>
    </Card>
  );
}

function MailCard({ mail }: { mail: NonNullable<OverviewData["mail"]> }) {
  return (
    <InfoCard
      title="Mail"
      value={mail.unread === 0 ? "All read" : `${fmt(mail.unread)} unread`}
      hint={mail.mailboxes === 0 ? "No mailboxes yet." : `Across ${plural(mail.mailboxes, "mailbox", "mailboxes")} you can read.`}
    >
      <Button variant="outline" render={<Link to="/mail" search={{ tab: "all" }} />}>
        Open inbox
      </Button>
      {mail.canSend ? (
        <Button variant="outline" render={<Link to="/mail/new" />}>
          New message
        </Button>
      ) : null}
    </InfoCard>
  );
}

function AttentionCard({ attention }: { attention: NonNullable<OverviewData["attention"]> }) {
  const items = [
    attention.unverifiedDomains > 0 && { text: `${plural(attention.unverifiedDomains, "domain")} waiting for DNS records`, to: "/domains" as const },
    attention.failedInbound > 0 && {
      text: `${attention.failedInbound}${attention.failedInboundMore ? "+" : ""} received ${attention.failedInbound === 1 && !attention.failedInboundMore ? "message" : "messages"} failed to arrive`,
      to: "/messages/failures" as const,
    },
    attention.expiredInvites > 0 && { text: `${plural(attention.expiredInvites, "invite")} expired without being accepted`, to: "/settings/members" as const },
  ].filter((i) => i !== false);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Needs attention</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {items.length === 0 ? (
          <div>
            <p className="text-2xl font-semibold">All clear</p>
            <Hint>Domains are verified, no invites are waiting and no mail failed to arrive.</Hint>
          </div>
        ) : (
          <ul className="grid divide-y">
            {items.map((i) => (
              <li key={i.to} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0 text-sm">
                <span>{i.text}</span>
                <Button variant="outline" render={<Link to={i.to} />}>
                  Review
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function PeopleCard({ people }: { people: NonNullable<OverviewData["people"]> }) {
  const extras = [people.pendingInvites > 0 && `${plural(people.pendingInvites, "invite")} pending`, people.personalMailboxes > 0 && plural(people.personalMailboxes, "personal mailbox", "personal mailboxes")].filter(Boolean);
  return (
    <InfoCard title="People" value={plural(people.members, "member")} hint={extras.length > 0 ? extras.join(" · ") : "Everyone in this workspace."}>
      <Button variant="outline" render={<Link to="/settings/members" />}>
        Manage members
      </Button>
    </InfoCard>
  );
}

export default function Overview({ overview, shell }: { overview: OverviewData | null; shell: Shell }) {
  if (!overview) {
    return <PageDenied />;
  }
  const { usage, mail, attention, people, health } = overview;
  const cards = [mail && <MailCard key="mail" mail={mail} />, attention && <AttentionCard key="attention" attention={attention} />, health && shell.apps.length > 0 && <SendingHealthCard key="health" health={health} />, people &&<PeopleCard key="people" people={people} />].filter(Boolean);
  return (
    <>
      <PageHeader />
      <div className="grid gap-4 p-4">
        <SendingHealthBanner health={health} />
        {shell.apps.length === 0 ? <GetStarted shell={shell} /> : null}
        {usage && shell.apps.length > 0 ? <Stats usage={usage} /> : null}
        {usage || cards.length > 0 ? (
          <div className="grid gap-4 lg:grid-cols-3">
            {usage ? (
              <div className="lg:col-span-2">
                <Activity usage={usage} />
              </div>
            ) : null}
            {cards.length > 0 ? <div className={cn("grid content-start gap-4", usage ? null : "md:grid-cols-2 lg:col-span-3 lg:grid-cols-3")}>{cards}</div> : null}
          </div>
        ) : null}
        {cards.length === 0 && !usage ? <p className="p-4 text-sm text-muted-foreground">Nothing to show for your role yet.</p> : null}
      </div>
    </>
  );
}
