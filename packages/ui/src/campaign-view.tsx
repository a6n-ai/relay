import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import type { Campaign, CampaignStats, SegmentSummary, RelayClient } from "@relay/sdk";
import { useState } from "react";
import { useRelay } from "./provider";
import { useRelayQuery } from "./hooks";
import { CampaignSummary } from "./parts/campaign-summary";
import { EmailPreview } from "./parts/email-preview";
import { ErrorState, ErrorToast, failureCopy } from "./parts/error-state";
import { MeterBar } from "./parts/meter-bar";
import { StatTile } from "./parts/stat-tile";
import { StatusBadge } from "./parts/status-badge";

/** What the buttons ask for. The host runs it; a rejection's message is what the operator reads. */
export type CampaignRun = { kind: "schedule"; at: number } | { kind: "pause" } | { kind: "resume" } | { kind: "cancel" };

/** Reads Relay through the provider's client; the screen itself is CampaignDetail. */
export function CampaignView({ id, onBack, onEdit }: { id: string; onBack: () => void; onEdit: (id: string) => void }) {
  const client = useRelay();
  const campaign = useRelayQuery([id], (c) => c.campaigns.get(id));
  const stats = useRelayQuery([id], (c) => c.campaigns.stats(id));
  const segments = useRelayQuery(["segments"], (c) => c.segments.list());
  const failed = campaign.error ?? stats.error;
  if (failed)
    return (
      <ErrorState
        error={failed}
        onRetry={() => {
          campaign.reload();
          stats.reload();
        }}
      />
    );
  if (!campaign.data || !stats.data)
    return (
      <p role="status" className="p-4 text-sm text-muted-foreground">
        Loading
      </p>
    );
  const call = (what: CampaignRun, c: RelayClient) =>
    what.kind === "schedule" ? c.campaigns.schedule(id, what.at) : what.kind === "pause" ? c.campaigns.pause(id) : what.kind === "resume" ? c.campaigns.resume(id) : c.campaigns.cancel(id);
  return (
    <CampaignDetail
      campaign={campaign.data}
      stats={stats.data}
      // A segments failure only costs the names: the audience then reads as a count.
      segments={segments.data ?? undefined}
      onBack={onBack}
      onEdit={onEdit}
      run={async (what) => {
        await call(what, client);
        campaign.reload();
        stats.reload();
      }}
    />
  );
}

/** The campaign screen on data the host already holds: Relay's own wrapper reads it with the SDK, a host with a server of its own can read it there. */
export function CampaignDetail({
  campaign: c,
  stats: s,
  segments,
  samples,
  run,
  onBack,
  onEdit,
}: {
  campaign: Campaign;
  stats: CampaignStats;
  segments?: SegmentSummary[];
  samples?: Record<string, string>;
  run: (what: CampaignRun) => Promise<void>;
  onBack: () => void;
  onEdit: (id: string) => void;
}) {
  const id = c.id;
  const [confirming, setConfirming] = useState(false);
  const [at, setAt] = useState("");
  const [state, setState] = useState<{ pending: boolean; error?: string }>({ pending: false });
  const act = {
    pending: state.pending,
    error: state.error,
    run: async (what: CampaignRun) => {
      setState({ pending: true });
      try {
        await run(what);
        setState({ pending: false });
        setConfirming(false);
      } catch (e) {
        setState({ pending: false, error: failureCopy(e) });
      }
    },
  };

  const percent = s.total > 0 ? (s.sent / s.total) * 100 : 0;
  const tiles: [string, number][] = [
    ["Sent", s.sent],
    ["Delivered", s.delivered],
    ["Opened", s.opened],
    ["Clicked", s.clicked],
    ["Bounced", s.bounced],
  ];
  const cancellable = c.status === "scheduled" || c.status === "paused";

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
        <h2 className="text-lg font-medium">{c.name}</h2>
        <StatusBadge status={c.status} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {c.status === "draft" ? (
            <>
              <Button variant="outline" onClick={() => onEdit(id)}>
                Edit
              </Button>
              <Label htmlFor="relay-campaign-at" className="sr-only">
                Send at
              </Label>
              <Input id="relay-campaign-at" type="datetime-local" className="w-auto" value={at} onChange={(e) => setAt(e.target.value)} />
              <Button disabled={!at || act.pending} onClick={() => void act.run({ kind: "schedule", at: new Date(at).getTime() })}>
                Schedule
              </Button>
            </>
          ) : null}
          {c.status === "sending" ? (
            <Button variant="outline" disabled={act.pending} onClick={() => void act.run({ kind: "pause" })}>
              Pause
            </Button>
          ) : null}
          {c.status === "paused" ? (
            <Button variant="outline" disabled={act.pending} onClick={() => void act.run({ kind: "resume" })}>
              Resume
            </Button>
          ) : null}
          {cancellable && !confirming ? (
            <Button variant="outline" onClick={() => setConfirming(true)}>
              Cancel campaign
            </Button>
          ) : null}
        </div>
      </div>

      {cancellable && confirming ? (
        <div role="group" aria-label={`Cancel ${c.name}?`} className="grid gap-3 rounded-(--ui-radius-card) p-4 ring-1 ring-border">
          <p className="text-sm">Cancel {c.name}? Mail not yet sent will not be sent. Mail already sent is unaffected.</p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setConfirming(false)}>
              Keep campaign
            </Button>
            <Button variant="destructive" disabled={act.pending} onClick={() => void act.run({ kind: "cancel" })}>
              Yes, cancel campaign
            </Button>
          </div>
        </div>
      ) : null}

      <ErrorToast message={act.error} />

      <CampaignSummary campaign={c} segments={segments} />

      <div className="flex items-center gap-3">
        <MeterBar percent={percent} />
        <span className="text-xs tabular-nums text-muted-foreground">
          {s.sent} of {s.total} sent
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {tiles.map(([label, value]) => (
          <StatTile key={label} label={label} value={String(value)} />
        ))}
      </div>

      <section className="grid gap-2">
        <h3 className="text-sm font-medium">Email</h3>
        <EmailPreview html={c.html} samples={samples} />
      </section>
    </div>
  );
}
