import type { Campaign, SegmentSummary } from "@relay/sdk";
import { formatWhen } from "./format";

function audience(c: Campaign, segments?: SegmentSummary[]): string {
  if (c.audienceKind === "hook") return c.audienceQuery ? `Rule: ${c.audienceQuery}` : "Rule";
  const names = c.segmentIds.map((id) => segments?.find((l) => l.id === id)?.name);
  if (names.length > 0 && names.every((n): n is string => Boolean(n))) return names.join(", ");
  return `${c.segmentIds.length} ${c.segmentIds.length === 1 ? "segment" : "segments"}`;
}

/** What the campaign is: who it is from, what it says, who gets it and when. Run times appear once it has run. */
export function CampaignSummary({ campaign: c, segments }: { campaign: Campaign; segments?: SegmentSummary[] }) {
  const rows: [string, string][] = [
    ["From", c.fromEmail ?? "Not set"],
    ["Subject", c.subject || "Not set"],
    ["Audience", audience(c, segments)],
    ["Send time", c.scheduledAt ? formatWhen(c.scheduledAt) : "Not scheduled"],
  ];
  if (c.startedAt) rows.push(["Started", formatWhen(c.startedAt)]);
  if (c.finishedAt) rows.push(["Finished", formatWhen(c.finishedAt)]);
  if (c.recipients > 0) rows.push(["Recipients", String(c.recipients)]);
  return (
    <div className="grid gap-3">
      {c.error ? (
        <p role="alert" className="rounded-(--ui-radius-card) p-3 text-sm text-destructive ring-1 ring-destructive/30">
          {c.error}
        </p>
      ) : null}
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
