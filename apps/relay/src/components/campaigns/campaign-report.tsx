import { Note, NoteContent } from "@foundry/ui/admin/note";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { useRouter } from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
import { cancelCampaignFn, pauseCampaignFn, previewAudienceFn, resumeCampaignFn, unscheduleCampaignFn, updateCampaignFn } from "../../console/campaigns.fns";
import { copyOf } from "../../shared/errors";
import { errorText } from "../lib/error-text";

import { ConfirmDialog } from "../page/confirm-dialog";
import { formatWhen } from "../lib/format-date";
import { MeterBar } from "../page/meter-bar";
import { confirmAction, runAction } from "../lib/run-action";
import { StatTile } from "../page/stat-tile";
import { Description, DescriptionList } from "@foundry/ui/admin/description";
import { type Crumb, PageHeader } from "../shell/page-header";
import { EditLabelsDialog } from "./edit-labels-dialog";
import { LetterPreview } from "./letter-preview";
import { rate } from "./rate";
import { useCan } from "../lib/use-can";
import { Hint, SectionTitle } from "../form/text";
import { type AudiencePreview, type CampaignStats, type CampaignView, type SegmentView } from "../../shared/views";
import { useLoad } from "../lib/use-load";

// A paused campaign stores a code on its row, not an Error.
export const reasonText = (code: string | null): string | null => (code ? (copyOf(code) ?? errorText(null)) : null);

const LIVE = 10_000;

export function CampaignReport({
  campaign,
  stats,
  options,
  crumbs,
  badge,
}: {
  campaign: CampaignView;
  stats: CampaignStats;
  options: { segments: SegmentView[] } | null;
  crumbs: Crumb[];
  badge: ReactNode;
}) {
  const router = useRouter();
  const canSend = useCan({ campaign: ["send"] });
  const canWrite = useCan({ campaign: ["write"] });
  const [labelling, setLabelling] = useState(false);
  const { id, status } = campaign;
  // The audience is counted once for the meter; the polled loader would re-run the whole audience count every tick.
  const [audience, setAudience] = useState<AudiencePreview | null>(null);
  useLoad(() => previewAudienceFn({ data: { id } }), [id], {
    onData: (a) => setAudience(a ?? null),
    onError: () => setAudience(null),
    fallback: "Could not count the audience.",
  });

  // Counters move while a send runs, so the loader re-reads them on an interval until the campaign settles.
  // Queued mail can still be waiting after the status reads sent, so polling continues while anything is queued.
  const waiting = stats.queued > 0;
  useEffect(() => {
    if (status !== "scheduled" && status !== "sending" && !waiting) return;
    const timer = setInterval(() => void router.invalidate(), LIVE);
    return () => clearInterval(timer);
  }, [status, waiting, router]);

  const act = (action: () => Promise<unknown>, success: string) => runAction(action, success, () => router.invalidate());
  const cancel = (
    <ConfirmDialog
      trigger="Cancel campaign"
      title={`Cancel ${campaign.name}?`}
      dismissLabel="Keep campaign"
      description="Mail not yet sent will not be sent. Mail already sent is unaffected."
      confirmLabel="Cancel campaign"
      onConfirm={() => confirmAction(() => cancelCampaignFn({ data: { id } }), "Campaign cancelled", () => router.invalidate())}
    />
  );
  const sendable = audience?.sendable ?? 0;
  const percent = sendable > 0 ? (campaign.recipients / sendable) * 100 : 0;
  const { recipients } = campaign;
  // Delivery counts against who it was for or what left, engagement against what arrived.
  const groups: [string, [string, number, string?][]][] = [
    [
      "Delivery",
      [
        ["Sent", stats.sent, rate(stats.sent, recipients)],
        ["Delivered", stats.delivered, rate(stats.delivered, stats.sent)],
        ["Bounced", stats.bounced, rate(stats.bounced, stats.sent)],
        ["Failed", stats.failed, rate(stats.failed, recipients)],
      ],
    ],
    [
      "Engagement",
      [
        ["Opened", stats.opened, rate(stats.opened, stats.delivered)],
        ["Clicked", stats.clicked, rate(stats.clicked, stats.delivered)],
        ["Unsubscribed", stats.unsubscribed, rate(stats.unsubscribed, stats.delivered)],
        ["Complaints", stats.complained, rate(stats.complained, stats.delivered)],
      ],
    ],
    [
      "Queue",
      [
        ["Recipients", recipients],
        ["Waiting", stats.queued, rate(stats.queued, recipients)],
        ["Suppressed", stats.suppressed, rate(stats.suppressed, recipients)],
      ],
    ],
  ];
  const segmentNames = campaign.segmentIds.map((segmentId) => options?.segments.find((l) => l.id === segmentId)?.name).filter(Boolean);
  const sentTo =
    campaign.audienceKind === "hook"
      ? `App audience${campaign.audienceQuery ? `: ${campaign.audienceQuery}` : ""}`
      : segmentNames.length > 0
        ? segmentNames.join(", ")
        : `${campaign.segmentIds.length} ${campaign.segmentIds.length === 1 ? "segment" : "segments"}`;
  const times = [
    campaign.scheduledAt !== null ? `Scheduled ${formatWhen(campaign.scheduledAt)}` : null,
    campaign.startedAt !== null ? `Started ${formatWhen(campaign.startedAt)}` : null,
    campaign.finishedAt !== null ? `Finished ${formatWhen(campaign.finishedAt)}` : null,
  ].filter((t): t is string => t !== null);

  const canAct = canSend && (status === "scheduled" || status === "sending" || status === "paused");
  return (
    <>
      <PageHeader
        crumbs={crumbs}
        badge={badge}
        actions={
          canAct || canWrite ? (
            <>
              {canWrite && (
                <Button variant="outline" onClick={() => setLabelling(true)}>
                  Edit labels
                </Button>
              )}
              {canAct && status === "scheduled" && (
                <Button variant="outline" onClick={() => void act(() => unscheduleCampaignFn({ data: { id } }), "Schedule removed")}>
                  Unschedule campaign
                </Button>
              )}
              {canAct && status === "sending" && (
                <Button variant="outline" onClick={() => void act(() => pauseCampaignFn({ data: { id } }), "Campaign paused")}>
                  Pause campaign
                </Button>
              )}
              {canAct && status === "paused" && (
                <Button variant="outline" onClick={() => void act(() => resumeCampaignFn({ data: { id } }), "Campaign resumed")}>
                  Resume campaign
                </Button>
              )}
              {canAct && cancel}
            </>
          ) : undefined
        }
      />
      {labelling && (
        <EditLabelsDialog
          name={campaign.name}
          section={campaign.section}
          tags={campaign.tags}
          sections={[]}
          save={async (labels) => {
            await updateCampaignFn({ data: { id, patch: labels } });
            await router.invalidate();
          }}
          onOpenChange={setLabelling}
        />
      )}
      <div className="grid gap-4 px-4 pb-4">
        {status === "paused" && campaign.error ? (
          <Note variant="warning">
            <NoteContent>{reasonText(campaign.error)}</NoteContent>
          </Note>
        ) : null}
        {times.length > 0 && <Hint>{times.join(" · ")}</Hint>}
        {status === "sending" && (
          <div className="flex items-center gap-3">
            <MeterBar percent={percent} />
            <span className="text-xs tabular-nums text-muted-foreground">
              {campaign.recipients} of {audience ? audience.sendable : "..."}
            </span>
          </div>
        )}
        {groups.map(([title, tiles]) => (
          <section key={title} aria-label={title} className="grid gap-2">
            <SectionTitle>{title}</SectionTitle>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {tiles.map(([label, value, share]) => (
                <StatTile key={label} label={label} value={String(value)} rate={share} />
              ))}
            </div>
          </section>
        ))}
        <div className="grid grid-cols-1 gap-4 pt-2 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start">
          <DescriptionList>
            <Description title="Subject" content={campaign.subject || "(no subject)"} />
            <Description title="Sent from" content={campaign.fromEmail ?? "—"} />
            <Description title="Audience" content={sentTo} />
            <Description title="Section" content={campaign.section ?? "—"} />
            <Description
              title="Tags"
              content={
                campaign.tags.length > 0 ? (
                  <span className="flex flex-wrap gap-1.5">
                    {campaign.tags.map((tag) => (
                      <Badge key={tag} variant="outline">{tag}</Badge>
                    ))}
                  </span>
                ) : (
                  "—"
                )
              }
            />
          </DescriptionList>
          <LetterPreview subject={campaign.subject} html={campaign.html} text={campaign.text} />
        </div>
      </div>
    </>
  );
}
