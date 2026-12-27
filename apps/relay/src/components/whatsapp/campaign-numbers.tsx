import { Note, NoteContent } from "@foundry/ui/admin/note";
import { useState } from "react";
import { type fetchWhatsAppCampaign, previewWhatsAppAudienceFn } from "../../console/whatsapp.fns";
import { copyOf } from "../../shared/errors";
import { rate } from "../campaigns/rate";
import { Hint, SectionTitle } from "../form/text";
import { formatWhen } from "../lib/format-date";
import { useLoad } from "../lib/use-load";
import { MeterBar } from "../page/meter-bar";
import { StatTile } from "../page/stat-tile";

export type WhatsAppCampaign = Extract<NonNullable<Awaited<ReturnType<typeof fetchWhatsAppCampaign>>>, { campaign: unknown }>["campaign"];

/** Progress and results, on the report and in the inbox. */
export function CampaignNumbers({ campaign }: { campaign: WhatsAppCampaign }) {
  const { id, status, counts, numberId, segmentIds } = campaign;
  const sending = status === "sending" || status === "paused";
  // Counted once for the meter, not on every live change.
  const [reachable, setReachable] = useState<number | null>(null);
  useLoad(sending ? () => previewWhatsAppAudienceFn({ data: { numberId, segmentIds } }) : null, [id, sending], {
    onData: (a) => setReachable(a?.reachable ?? null),
    fallback: "Could not count the people.",
  });
  // Someone may have said STOP since their message went out.
  const total = reachable === null ? null : Math.max(reachable, counts.people);
  const times = [
    status === "scheduled" ? `Sends ${formatWhen(campaign.scheduledAt)}` : null,
    campaign.startedAt !== null ? `Started ${formatWhen(campaign.startedAt)}` : null,
    campaign.finishedAt !== null ? `Finished ${formatWhen(campaign.finishedAt)}` : null,
  ].filter((t) => t !== null);
  const tiles: [string, number, string?][] = [
    ["Sent", counts.sent, rate(counts.sent, counts.people)],
    ["Delivered", counts.delivered, rate(counts.delivered, counts.sent)],
    ["Read", counts.read, rate(counts.read, counts.delivered)],
    ["Failed", counts.failed, rate(counts.failed, counts.people)],
    ...(counts.waiting > 0 ? [["Waiting", counts.waiting, rate(counts.waiting, counts.people)] satisfies [string, number, string]] : []),
    ...(counts.unknown > 0 ? [["Not confirmed", counts.unknown, rate(counts.unknown, counts.people)] satisfies [string, number, string]] : []),
  ];
  return (
    <div className="grid gap-4">
      {status === "paused" && campaign.error ? (
        <Note variant="warning">
          <NoteContent>{copyOf(campaign.error) ?? "Something went wrong. Resume the campaign to try again."}</NoteContent>
        </Note>
      ) : null}
      {status === "sending" && campaign.waiting ? (
        <Note>
          <NoteContent>Meta's daily limit for this account is used up. The rest goes out by itself as the limit frees up.</NoteContent>
        </Note>
      ) : null}
      {times.length > 0 ? <Hint>{times.join(" · ")}</Hint> : null}
      {sending && total !== null ? (
        <div className="flex items-center gap-3">
          <MeterBar percent={total > 0 ? (counts.people / total) * 100 : 0} />
          <span className="text-xs tabular-nums text-muted-foreground">
            {counts.people} of {total}
          </span>
        </div>
      ) : null}
      <section aria-label="Results" className="grid gap-2">
        <SectionTitle>Results</SectionTitle>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {tiles.map(([label, value, share]) => (
            <StatTile key={label} label={label} value={String(value)} rate={share} />
          ))}
        </div>
      </section>
    </div>
  );
}
