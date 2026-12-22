import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { Skeleton } from "@foundry/ui/skeleton";
import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, MegaphoneIcon } from "lucide-react";
import { useState } from "react";
import { fetchCampaign } from "../../console/campaigns.fns";
import type { CampaignView } from "../../shared/views";
import { LetterPreview } from "../campaigns/letter-preview";
import { formatDate } from "../lib/format-date";
import { useLoad } from "../lib/use-load";
import type { MailSearch } from "./mail-search";

// The right-hand pane of Mail > Campaigns: the email a campaign sent, with a way into its full report.
export function CampaignMail({ search }: { search: MailSearch }) {
  const id = search.campaign;
  const [loaded, setLoaded] = useState<{ id: string; campaign: CampaignView | null } | null>(null);
  useLoad(id ? () => fetchCampaign({ data: { id } }) : null, [id], {
    onData: (campaign) => setLoaded({ id: id!, campaign }),
    onError: () => setLoaded({ id: id!, campaign: null }),
    fallback: "Could not load the campaign.",
  });
  const hidden = id ? "" : "max-[699px]:hidden group-data-[layout=full]/mail:hidden";

  if (!id) {
    return (
      <main className={`flex min-h-0 flex-col items-center justify-center p-6 ${hidden}`}>
        <EmptyState icon={MegaphoneIcon} title="Select a campaign" description="Choose a campaign to see the email it sent." />
      </main>
    );
  }
  const campaign = loaded?.id === id ? loaded.campaign : undefined;
  const back = (
    <Button variant="ghost" size="icon" aria-label="Back to campaigns" className="group-data-[layout=split]/mail:min-[700px]:hidden" render={<Link to="/mail" search={{ tab: "campaigns", appId: search.appId, addressId: search.addressId }} />}>
      <ArrowLeftIcon className="size-4" aria-hidden />
    </Button>
  );
  if (campaign === undefined) {
    return (
      <main aria-label="Campaign email" aria-busy className="grid min-h-0 content-start gap-4 p-5">
        <div role="status" aria-label="Loading" className="grid gap-3">
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="h-40 w-full" />
        </div>
      </main>
    );
  }
  if (campaign === null) {
    return (
      <main className="flex min-h-0 flex-col items-center justify-center gap-3 p-6">
        <EmptyState icon={MegaphoneIcon} title="Campaign not found" description="It may have been deleted." />
        {back}
      </main>
    );
  }
  return (
    <main aria-label="Campaign email" className="flex min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-3">
        {back}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{campaign.name}</p>
          <p className="truncate text-xs text-muted-foreground tabular-nums">
            {campaign.fromEmail ? `From ${campaign.fromEmail} · ` : ""}
            {campaign.recipients.toLocaleString()} {campaign.recipients === 1 ? "recipient" : "recipients"}
            {campaign.updatedAt ? ` · ${formatDate(campaign.updatedAt)}` : ""}
          </p>
        </div>
        <Button variant="outline" render={<Link to="/campaigns/$campaignId" params={{ campaignId: campaign.id }} search={{ appId: campaign.appId }} />}>
          Open report
        </Button>
      </header>
      {campaign.section || campaign.tags.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 border-b border-border px-4 py-2">
          {campaign.section ? <Badge variant="outline">{campaign.section}</Badge> : null}
          {campaign.tags.map((tag) => (
            <Badge key={tag} variant="outline">{tag}</Badge>
          ))}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <LetterPreview subject={campaign.subject} html={campaign.html} text={campaign.text} />
      </div>
    </main>
  );
}
