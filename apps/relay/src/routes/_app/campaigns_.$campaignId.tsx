import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { CampaignEditor } from "../../components/campaigns/campaign-editor";
import { CampaignReport } from "../../components/campaigns/campaign-report";
import { PageDenied } from "../../components/page/page-denied";
import { orMissing } from "../../components/lib/scoped-load";
import { StatusBadge } from "../../components/page/status-badge";
import { fetchAudienceHook } from "../../console/apps.fns";
import { fetchCampaign, fetchCampaignOptions, fetchCampaignStats, openCampaignEditorFn } from "../../console/campaigns.fns";
import { DetailSkeleton } from "../../components/page/page-skeleton";
import { appName } from "../../shared/scope";
import { str } from "../../components/lib/route-search";

type CampaignSearch = { appId?: string };

export const Route = createFileRoute("/_app/campaigns_/$campaignId")({
  validateSearch: (search: Record<string, unknown>): CampaignSearch => ({
    appId: str(search.appId),
  }),
  loader: async ({ params }) => {
    const campaign = await orMissing(fetchCampaign({ data: { id: params.campaignId } }));
    if (!campaign) return null;
    if ("missing" in campaign) return campaign;
    if (campaign.status !== "draft") {
      const [stats, options] = await Promise.all([
        fetchCampaignStats({ data: { id: params.campaignId } }),
        fetchCampaignOptions({ data: { appId: campaign.appId } }),
      ]);
      if (!stats) return null;
      return { campaign, stats, options };
    }
    const [opened, options, hook] = await Promise.all([
      openCampaignEditorFn({ data: { id: params.campaignId } }),
      fetchCampaignOptions({ data: { appId: campaign.appId } }),
      fetchAudienceHook({ data: { appId: campaign.appId } }),
    ]);
    if (!opened || !options) return null;
    return { campaign: opened.campaign, opened, options, hookReady: hook?.enabled === true };
  },
  // The editor starts from this data and saves against its revision, so an earlier copy must never be shown first.
  gcTime: 0,
  preload: false,
  pendingComponent: () => <DetailSkeleton crumbs={[{ label: "Campaigns", to: "/campaigns" }, { label: "Campaign" }]} />,
  component: CampaignPage,
});

function CampaignPage() {
  const page = Route.useLoaderData();
  const search = Route.useSearch();
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const [reloads, setReloads] = useState(0);
  const [outdated, setOutdated] = useState<typeof page | null>(null);
  // Restart the editor only once the new data is here; the old data would bring the old revision back.
  if (outdated && page !== outdated) {
    setOutdated(null);
    setReloads(reloads + 1);
  }
  if (!page) {
    return <PageDenied crumbs={[{ label: "Campaigns", to: "/campaigns", search: { appId: search.appId } }, { label: "Campaign" }]} />;
  }
  if ("missing" in page) {
    return <PageDenied crumbs={[{ label: "Campaigns", to: "/campaigns", search: { appId: search.appId } }, { label: "Campaign" }]} reason="not-found" label="Campaign not found" />;
  }
  const { campaign } = page;
  const header = {
    crumbs: [{ label: "Campaigns", to: "/campaigns" as const, search: { appId: search.appId } }, { label: campaign.name }],
    badge: <StatusBadge status={campaign.status} />,
  };
  return page.stats ? (
    <CampaignReport {...header} campaign={campaign} stats={page.stats} options={page.options} />
  ) : (
    <CampaignEditor
      {...header}
      key={`${campaign.id}:${reloads}`}
      opened={page.opened}
      onReload={() => {
        setOutdated(page);
        void router.invalidate();
      }}
      options={page.options}
      hookReady={page.hookReady}
      appName={appName(shell.apps, campaign.appId, "—")}
    />
  );
}
