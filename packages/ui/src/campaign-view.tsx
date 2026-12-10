import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import type { RelayClient } from "@relay/sdk";
import { useState } from "react";
import { useRelayAction, useRelayQuery } from "./hooks";
import { ErrorState, FormError, errorCopy } from "./parts/error-state";
import { MeterBar } from "./parts/meter-bar";
import { StatTile } from "./parts/stat-tile";
import { StatusBadge } from "./parts/status-badge";

export function CampaignView({ id, onBack, onEdit }: { id: string; onBack: () => void; onEdit: (id: string) => void }) {
  const campaign = useRelayQuery([id], (c) => c.campaigns.get(id));
  const stats = useRelayQuery([id], (c) => c.campaigns.stats(id));
  const act = useRelayAction(async (c: RelayClient, call: (c: RelayClient) => Promise<unknown>) => {
    await call(c);
    return true;
  });
  const [confirming, setConfirming] = useState(false);
  const [at, setAt] = useState("");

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
  const c = campaign.data;
  const s = stats.data;
  if (!c || !s)
    return (
      <p role="status" className="p-4 text-sm text-muted-foreground">
        Loading
      </p>
    );

  const run = async (call: (c: RelayClient) => Promise<unknown>) => {
    if (await act.run(call)) {
      setConfirming(false);
      campaign.reload();
      stats.reload();
    }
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
              <Button disabled={!at || act.pending} onClick={() => void run((cl) => cl.campaigns.schedule(id, new Date(at).getTime()))}>
                Schedule
              </Button>
            </>
          ) : null}
          {c.status === "sending" ? (
            <Button variant="outline" disabled={act.pending} onClick={() => void run((cl) => cl.campaigns.pause(id))}>
              Pause
            </Button>
          ) : null}
          {c.status === "paused" ? (
            <Button variant="outline" disabled={act.pending} onClick={() => void run((cl) => cl.campaigns.resume(id))}>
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
            <Button variant="destructive" disabled={act.pending} onClick={() => void run((cl) => cl.campaigns.cancel(id))}>
              Yes, cancel campaign
            </Button>
          </div>
        </div>
      ) : null}

      <FormError message={errorCopy(act.error)} />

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
    </div>
  );
}
