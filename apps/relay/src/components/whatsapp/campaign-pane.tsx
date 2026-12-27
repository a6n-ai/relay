import { Button } from "@foundry/ui/admin/button";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { Skeleton } from "@foundry/ui/skeleton";
import { cn } from "@foundry/ui/cn";
import { Link } from "@tanstack/react-router";
import Megaphone from "lucide-react/icons/megaphone";
import { useState } from "react";
import { fetchWhatsAppCampaign } from "../../console/whatsapp.fns";
import { useLoad } from "../lib/use-load";
import { StatusBadge } from "../page/status-badge";
import { CampaignNumbers, type WhatsAppCampaign } from "./campaign-numbers";

type Loaded = { id: string; campaign: WhatsAppCampaign | null };

// `version` changes with every live change to the list, and reloads the open campaign in place.
export function CampaignPane({ id, version, onClose }: { id: string | undefined; version: number; onClose: () => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const { failed, retry } = useLoad(id ? () => fetchWhatsAppCampaign({ data: { id } }) : null, [id, version], {
    onData: (found) => id && setLoaded({ id, campaign: found && "campaign" in found ? found.campaign : null }),
    fallback: "Could not load the campaign.",
  });
  const back = (
    <Button variant="outline" className="min-[700px]:hidden" onClick={onClose}>
      Back to campaigns
    </Button>
  );
  const campaign = loaded?.id === id ? loaded?.campaign : undefined;
  if (id && campaign) {
    return (
      <main aria-label="Campaign" className="grid min-h-0 content-start gap-5 overflow-y-auto p-5">
        <div className="flex flex-wrap items-center gap-2">
          {back}
          <h2 className="min-w-0 flex-1 truncate text-base font-semibold tracking-tight">{campaign.name}</h2>
          <StatusBadge status={campaign.status} />
          <Button variant="outline" render={<Link to="/whatsapp/campaigns/$campaignId" params={{ campaignId: id }} />}>
            View report
          </Button>
        </div>
        <p className="w-fit max-w-prose rounded-md border border-border bg-muted px-3 py-2 text-sm whitespace-pre-wrap wrap-anywhere">{campaign.preview}</p>
        <CampaignNumbers campaign={campaign} />
      </main>
    );
  }
  if (id && campaign === undefined && !failed) {
    return (
      <main aria-label="Campaign" aria-busy className="grid min-h-0 content-start gap-4 p-5">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-24 w-full" />
      </main>
    );
  }
  return (
    <main aria-label="Campaign" className={cn("flex min-h-0 flex-col items-center justify-center gap-4 p-6", !id && "max-[699px]:hidden")}>
      {!id ? (
        <EmptyState icon={Megaphone} title="Select a campaign" description="Choose a campaign from the list to see how it went." />
      ) : failed ? (
        <>
          <EmptyState icon={Megaphone} title="Could not load the campaign" description="Check your connection and try again." />
          <Button variant="outline" onClick={retry}>
            Try again
          </Button>
        </>
      ) : (
        <EmptyState icon={Megaphone} title="Campaign not found" description="It may be on a number that is not shared with you." />
      )}
      {id ? back : null}
    </main>
  );
}
