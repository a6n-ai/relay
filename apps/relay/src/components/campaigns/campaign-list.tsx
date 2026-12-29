import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { pixel, proportional } from "@astryxdesign/core/Table";
import { Link, useNavigate } from "@tanstack/react-router";
import { CHANNEL_LABEL, type CampaignChannel } from "../../shared/campaign-channel";
import type { DataColumn } from "../data-table/types";
import { formatWhen } from "../lib/format-date";

export type CampaignRow = {
  id: string;
  appId: string;
  name: string;
  channel: CampaignChannel;
  status: string;
  section?: string | null;
  tags: string[];
  scheduledAt?: number | string | null;
  finishedAt?: number | string | null;
  recipients?: number | null;
  archived?: boolean;
};

const BADGE: Record<string, "purple" | "green" | "blue" | "cyan" | "yellow" | "red"> = { draft: "purple", sent: "green", scheduled: "blue", sending: "cyan", paused: "yellow", failed: "red" };
const channelBadge = (c: CampaignRow) => <Badge variant={c.channel === "whatsapp" ? "green" : "blue"} label={CHANNEL_LABEL[c.channel]} />;

export const openCampaign = (c: CampaignRow) =>
  c.channel === "whatsapp"
    ? { to: "/campaigns/whatsapp/$campaignId" as const, params: { campaignId: c.id } }
    : { to: "/campaigns/$campaignId" as const, params: { campaignId: c.id }, search: { appId: c.appId } };

export const capitalise = (value: string) => `${value[0]?.toUpperCase() ?? ""}${value.slice(1)}`;

const status = (c: CampaignRow) => <Badge variant={BADGE[c.status] ?? "neutral"} label={capitalise(c.status)} />;
const sentAt = (c: CampaignRow) => c.finishedAt ?? c.scheduledAt;
const when = (c: CampaignRow) => (sentAt(c) ? formatWhen(sentAt(c)!) : "—");
const tagList = (c: CampaignRow) => (c.tags.length ? <span className="flex gap-1">{c.tags.map((t) => <Badge key={t} label={t} />)}</span> : "—");

export function campaignColumns(appName?: (appId: string) => string): DataColumn<CampaignRow>[] {
  const channel = (c: CampaignRow) => CHANNEL_LABEL[c.channel];
  const app = (c: CampaignRow) => appName!(c.appId);
  return [
    {
      key: "name",
      header: "Name",
      width: proportional(2, { minWidth: 160 }),
      phone: true,
      locked: true,
      sortValue: (c) => c.name,
      text: (c) => c.name,
      cell: (c) => (
        <Link {...openCampaign(c)} className="block truncate font-medium underline-offset-4 hover:underline" title={c.name}>
          {c.name}
        </Link>
      ),
    },
    { key: "channel", header: "Channel", width: pixel(110), sortValue: channel, group: channel, text: channel, cell: channelBadge },
    { key: "status", header: "Status", width: pixel(110), phone: true, sortValue: (c) => c.status, group: (c) => capitalise(c.status), text: (c) => capitalise(c.status), cell: status },
    ...(appName ? [{ key: "app", header: "App", width: proportional(1, { minWidth: 100 }), sortValue: app, group: app, text: app, cell: app }] : []),
    { key: "section", header: "Section", width: proportional(1, { minWidth: 100 }), sortValue: (c) => c.section ?? "", group: (c) => c.section ?? "No section", text: (c) => c.section ?? "", cell: (c) => c.section ?? "—" },
    { key: "tags", header: "Tags", width: proportional(1, { minWidth: 100 }), text: (c) => c.tags.join("; "), cell: tagList },
    { key: "sentAt", header: "Scheduled or sent", width: pixel(170), sortValue: (c) => new Date(sentAt(c) ?? 0).getTime(), text: (c) => (sentAt(c) ? formatWhen(sentAt(c)!) : ""), cell: when },
    { key: "recipients", header: "Recipients", width: pixel(115), align: "end", sortValue: (c) => c.recipients ?? 0, text: (c) => String(c.recipients ?? ""), cell: (c) => c.recipients ?? "—" },
  ];
}

export function CampaignDetail({ campaign: c, appName, onEditLabels }: { campaign: CampaignRow; appName?: (appId: string) => string; onEditLabels?: (id: string) => void }) {
  const navigate = useNavigate();
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button label="Open campaign" variant="primary" onClick={() => void navigate(openCampaign(c))} />
        {onEditLabels && c.channel === "email" ? <Button label="Edit labels" variant="secondary" onClick={() => onEditLabels(c.id)} /> : null}
      </div>
      <MetadataList columns="single" label={{ position: "start", width: 120 }}>
        <MetadataListItem label="Status">{status(c)}</MetadataListItem>
        <MetadataListItem label="Channel">{channelBadge(c)}</MetadataListItem>
        {appName ? <MetadataListItem label="App">{appName(c.appId)}</MetadataListItem> : null}
        <MetadataListItem label="Section">{c.section ?? "—"}</MetadataListItem>
        <MetadataListItem label="Tags">{tagList(c)}</MetadataListItem>
        <MetadataListItem label={c.finishedAt ? "Sent" : "Scheduled"}>{when(c)}</MetadataListItem>
        <MetadataListItem label="Recipients">{c.recipients ?? "—"}</MetadataListItem>
      </MetadataList>
    </>
  );
}
