import { Note, NoteContent } from "../kit/note";
import { Badge } from "../kit/badge";
import { Button } from "../kit/button";
import { useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { archiveCampaignFn, cancelCampaignFn, pauseCampaignFn, previewAudienceFn, resumeCampaignFn, unscheduleCampaignFn, updateCampaignFn } from "../../console/campaigns.fns";
import { copyOf } from "../../shared/errors";
import { errorText } from "../lib/error-text";

import { ConfirmDialog } from "../page/confirm-dialog";
import { formatWhen } from "../lib/format-date";
import { MeterBar } from "../page/meter-bar";
import { confirmAction, runAction } from "../lib/run-action";
import { StatStrip } from "../page/stat-tile";
import { ResourceTable } from "../page/resource-table";
import { RecordSection } from "../page/record-section";
import { Description, DescriptionList } from "../kit/description";
import { type Crumb, PageHeader } from "../shell/page-header";
import { EditLabelsDialog } from "./edit-labels-dialog";
import { LetterPreview } from "./letter-preview";
import { rate } from "./rate";
import { useCan } from "../lib/use-can";
import { type AudiencePreview, type CampaignStats, type CampaignView, type SegmentView } from "../../shared/views";
import { shellCache } from "../lib/shell-cache";
import { useLive } from "../lib/use-live";
import { useLoad } from "../lib/use-load";

// A paused campaign stores a code on its row, not an Error.
export const reasonText = (code: string | null): string | null => (code ? (copyOf(code) ?? errorText(null)) : null);


type Result = { label: string; count: number; share: string | undefined };

function ResultTable({ title, description, rows }: { title: string; description: string; rows: Result[] }) {
  return (
    <RecordSection title={title} description={description}>
      <ResourceTable
        columns={[
          { header: "Result", cell: (r) => r.label },
          { header: "Messages", numeric: true, cell: (r) => r.count },
          { header: "Share", numeric: true, cell: (r) => r.share || "—" },
        ]}
        rows={rows}
        rowKey={(r) => r.label}
        empty="Nothing yet."
      />
    </RecordSection>
  );
}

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
  // The audience is counted once for the meter; the live reload would re-run the whole audience count every tick.
  const [audience, setAudience] = useState<AudiencePreview | null>(null);
  useLoad(() => previewAudienceFn({ data: { id } }), [id], {
    onData: (a) => setAudience(a ?? null),
    onError: () => setAudience(null),
    fallback: "Could not count the audience.",
  });

  useLive("campaigns", () => {
    shellCache.keepOnce();
    return router.invalidate();
  });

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
  const delivery: Result[] = [
    { label: "Sent", count: stats.sent, share: rate(stats.sent, recipients) },
    { label: "Delivered", count: stats.delivered, share: rate(stats.delivered, stats.sent) },
    { label: "Bounced", count: stats.bounced, share: rate(stats.bounced, stats.sent) },
    { label: "Failed", count: stats.failed, share: rate(stats.failed, recipients) },
    { label: "Waiting", count: stats.queued, share: rate(stats.queued, recipients) },
    { label: "Suppressed", count: stats.suppressed, share: rate(stats.suppressed, recipients) },
  ];
  const engagement: Result[] = [
    { label: "Opened", count: stats.opened, share: rate(stats.opened, stats.delivered) },
    { label: "Clicked", count: stats.clicked, share: rate(stats.clicked, stats.delivered) },
    { label: "Unsubscribed", count: stats.unsubscribed, share: rate(stats.unsubscribed, stats.delivered) },
    { label: "Complaints", count: stats.complained, share: rate(stats.complained, stats.delivered) },
  ];
  const segmentNames = campaign.segmentIds.map((segmentId) => options?.segments.find((l) => l.id === segmentId)?.name).filter(Boolean);
  const sentTo =
    campaign.audienceKind === "hook"
      ? `Customer source${campaign.audienceQuery ? `: ${campaign.audienceQuery}` : ""}`
      : segmentNames.length > 0
        ? segmentNames.join(", ")
        : `${campaign.segmentIds.length} ${campaign.segmentIds.length === 1 ? "segment" : "segments"}`;
  const times = [
    campaign.scheduledAt !== null ? `Scheduled ${formatWhen(campaign.scheduledAt)}` : null,
    campaign.startedAt !== null ? `Started ${formatWhen(campaign.startedAt)}` : null,
    campaign.finishedAt !== null ? `Finished ${formatWhen(campaign.finishedAt)}` : null,
  ].filter((t): t is string => t !== null);

  const canAct = canSend && (status === "scheduled" || status === "sending" || status === "paused");
  const finished = status === "sent" || status === "cancelled";
  const archived = campaign.archivedAt !== null;
  return (
    <>
      <PageHeader
        crumbs={crumbs}
        badge={badge}
        description={[`To ${sentTo}`, ...times].join(" · ")}
        actions={
          canAct || canWrite ? (
            <>
              {canWrite && (
                <Button variant="outline" onClick={() => setLabelling(true)}>
                  Edit labels
                </Button>
              )}
              {canWrite && finished && (
                <Button variant="outline" onClick={() => void act(() => archiveCampaignFn({ data: { id, archived: !archived } }), archived ? "Campaign restored" : "Campaign archived")}>
                  {archived ? "Restore campaign" : "Archive campaign"}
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
        {status === "sending" && (
          <div className="flex items-center gap-3">
            <MeterBar percent={percent} />
            <span className="text-xs tabular-nums text-muted-foreground">
              {campaign.recipients} of {audience ? audience.sendable : "..."}
            </span>
          </div>
        )}
        <StatStrip
          stats={[
            { label: "Recipients", value: String(recipients) },
            { label: "Delivered", value: String(stats.delivered), rate: rate(stats.delivered, stats.sent) },
            { label: "Opened", value: String(stats.opened), rate: rate(stats.opened, stats.delivered) },
            { label: "Clicked", value: String(stats.clicked), rate: rate(stats.clicked, stats.delivered) },
          ]}
        />
        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          <ResultTable title="Delivery" description="What happened to each message." rows={delivery} />
          <ResultTable title="Engagement" description="What people did with it." rows={engagement} />
        </div>
        <div className="grid grid-cols-1 gap-4 pt-2 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start">
          <DescriptionList>
            <Description title="Subject" content={campaign.subject || "(no subject)"} />
            <Description title="Sent from" content={campaign.fromEmail ?? "—"} />
            <Description title="Audience" content={sentTo} />
            <Description title="Recipients" content={String(recipients)} />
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
