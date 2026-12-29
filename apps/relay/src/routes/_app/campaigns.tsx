import { confirmAction, runAction } from "../../components/lib/run-action";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { useState, type ReactNode } from "react";
import { Button } from "../../components/kit/button";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import MegaphoneIcon from "lucide-react/icons/megaphone";
import { EmptyState } from "../../components/kit/empty-state";
import { EditLabelsDialog } from "../../components/campaigns/edit-labels-dialog";
import { PageLocalHint } from "../../components/page/page-local-hint";
import { LoadMore } from "../../components/page/load-more";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { CampaignDetail, campaignColumns, capitalise, openCampaign, type CampaignRow } from "../../components/campaigns/campaign-list";
import { DataTable } from "../../components/data-table/data-table";
import { PageHeader } from "../../components/shell/page-header";
import { useCan } from "../../components/lib/use-can";
import { fetchCampaigns, updateCampaignFn, deleteCampaignFn, archiveCampaignFn } from "../../console/campaigns.fns";
import { fetchSendingHealth } from "../../console/sending-health.fns";
import { SendingHealthBanner } from "../../components/sending-health";
import { appName } from "../../shared/scope";
import { oneOf, str } from "../../components/lib/route-search";
import { shellCache } from "../../components/lib/shell-cache";
import { useLive } from "../../components/lib/use-live";
import { CAMPAIGN_CHANNELS, type CampaignChannel, CHANNEL_LABEL } from "../../shared/campaign-channel";
import { denied, ScopedDenied } from "../../components/page/scoped-page";
import { scopedLoad } from "../../components/lib/scoped-load";

type CampaignsSearch = { appId?: string; channel?: CampaignChannel; cursor?: string; q?: string; status?: string; section?: string; tag?: string; archived?: true };

export const Route = createFileRoute("/_app/campaigns")({
  staticData: { title: "Campaigns", copy: "Emails and WhatsApp messages you send to everyone on a segment.", scoped: "first" },
  validateSearch: (search: Record<string, unknown>): CampaignsSearch => ({
    appId: str(search.appId),
    channel: oneOf(CAMPAIGN_CHANNELS, search.channel),
    cursor: str(search.cursor),
    q: str(search.q),
    status: str(search.status),
    section: str(search.section),
    tag: str(search.tag),
    archived: search.archived === true ? true : undefined,
  }),
  loaderDeps: ({ search }) => ({ appId: search.appId, cursor: search.cursor, channel: search.channel, archived: search.archived }),
  pendingComponent: loadingState(CampaignsPage),
  loader: ({ deps, context }) =>
    scopedLoad(deps.appId, context.shell, async (appId) => {
      // The notice is extra: the list still opens without it.
      const [campaigns, health] = await Promise.all([fetchCampaigns({ data: { appId, cursor: deps.cursor, channel: deps.channel, archived: deps.archived } }), fetchSendingHealth().catch(() => null)]);
      return campaigns && { campaigns, health };
    }, {
      campaigns: { rows: [], nextCursor: null },
      health: null,
    }),
  component: CampaignsPage,
});

function CampaignsPage(): ReactNode {
  const page = whileLoading(Route.useLoaderData());
  const { apps, active: workspace } = Route.useRouteContext().shell;
  const search = Route.useSearch();
  const canWrite = useCan({ campaign: ["write"] });
  const canSend = useCan({ campaign: ["send"] });
  const router = useRouter();
  const reload = () => {
    shellCache.keepOnce();
    return router.invalidate();
  };
  useLive("campaigns", reload);
  useLive("whatsapp", reload);
  const [query, setQuery] = useUrlFilter("q");
  const navigate = useNavigate({ from: "/campaigns" });
  const [labelling, setLabelling] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  if (denied(page)) return <ScopedDenied page={page} />;
  const appId = page ? page.appId : search.appId;
  const campaigns = page?.campaigns;
  const all = campaigns?.rows ?? [];
  const filtered = Boolean(search.channel || search.status || search.section || search.tag);
  const empty =
    all.length === 0 && search.archived ? (
      "No archived campaigns."
    ) : all.length === 0 ? (
      <EmptyState icon={MegaphoneIcon} title="No campaigns yet" description="A campaign sends one message to everyone on a segment." action={(canWrite || canSend) && appId ? <Button variant="outline" render={<Link to="/campaigns/new" search={{ appId: search.appId }} />}>New campaign</Button> : undefined} />
    ) : (
      filtered && campaigns?.nextCursor ? "None on this page" : "No campaigns match."
    );
  const q = query.trim().toLowerCase();
  const rows = all.filter(
    (c) =>
      (!search.status || c.status === search.status) &&
      (!search.section || c.section === search.section) &&
      (!search.tag || c.tags.includes(search.tag)) &&
      (!q || c.name.toLowerCase().includes(q)),
  );
  const sections = [...new Set(all.flatMap((c) => (c.section ? [c.section] : [])))].sort();
  const tags = [...new Set(all.flatMap((c) => c.tags))].sort();
  const facets = [
    { key: "channel", label: "Channel", options: CAMPAIGN_CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABEL[c] })) },
    { key: "status", label: "Status", options: [...new Set(all.map((c) => c.status))].map((s) => ({ value: s, label: capitalise(s) })) },
    ...(sections.length > 0 ? [{ key: "section", label: "Section", options: sections.map((x) => ({ value: x, label: x })) }] : []),
    ...(tags.length > 0 ? [{ key: "tag", label: "Tag", options: tags.map((x) => ({ value: x, label: x })) }] : []),
    { key: "archived", label: "Archived campaigns", options: [{ value: "shown", label: "shown" }] },
  ];
  // Reversible and nothing is lost, so it asks no question first.
  const archive = (id: string, on: boolean) => runAction(() => archiveCampaignFn({ data: { id, archived: on } }), on ? "Campaign archived" : "Campaign restored", reload);
  const finished = (c: CampaignRow) => c.channel === "email" && (c.status === "sent" || c.status === "cancelled");
  const labellingCampaign = all.find((c) => c.id === labelling);
  const deletingCampaign = all.find((c) => c.id === deleting);
  const showApp = !search.appId;
  const appNameOf = showApp ? (id: string) => appName(apps, id, "—") : undefined;
  const canAdd = (canWrite || canSend) && appId;
  return (
    <>
      <PageHeader actions={canAdd ? <Button onClick={() => void navigate({ to: "/campaigns/new", search: { appId: search.appId } })}>New campaign</Button> : undefined} />
      <DataTable
        name="campaigns"
        storageKey={`relay.views.campaigns.${workspace?.id}`}
        title={Route.options.staticData!.title!}
        rows={rows}
        columns={campaignColumns(appNameOf)}
        facets={facets}
        filters={{ archived: search.archived ? "shown" : undefined, channel: search.channel, status: search.status, section: search.section, tag: search.tag }}
        onFilter={(next) => void navigate({ search: (prev) => ({ ...prev, cursor: undefined, archived: next.archived ? true : undefined, channel: oneOf(CAMPAIGN_CHANNELS, next.channel), status: str(next.status), section: str(next.section), tag: str(next.tag) }), replace: true })}
        searchLabel="Search campaigns"
        query={query}
        onQuery={setQuery}
        rowLabel={(c) => c.name}
        rowActions={[
          { label: "Open", onClick: (c) => void navigate(openCampaign(c)) },
          ...(canWrite ? [{ label: "Edit labels", onClick: (c: (typeof rows)[number]) => setLabelling(c.id), hidden: (c: (typeof rows)[number]) => c.channel !== "email" }] : []),
          ...(canWrite
            ? [
                { label: "Archive campaign", onClick: (c: (typeof rows)[number]) => void archive(c.id, true), hidden: (c: (typeof rows)[number]) => !finished(c) || Boolean(c.archived) },
                { label: "Restore campaign", onClick: (c: (typeof rows)[number]) => void archive(c.id, false), hidden: (c: (typeof rows)[number]) => !c.archived },
              ]
            : []),
          // Only a draft: a campaign that has left keeps its results. A WhatsApp draft has no delete yet.
          ...(canWrite ? [{ label: "Delete campaign", onClick: (c: (typeof rows)[number]) => setDeleting(c.id), hidden: (c: (typeof rows)[number]) => c.channel !== "email" || c.status !== "draft" }] : []),
        ]}
        detail={(c) => <CampaignDetail campaign={c} appName={appNameOf} onEditLabels={canWrite ? setLabelling : undefined} />}
        empty={empty}
        before={
          <>
            {page?.health?.reason ? <SendingHealthBanner health={page.health} /> : null}
            <PageLocalHint active={filtered} hasMore={Boolean(campaigns?.nextCursor)} />
          </>
        }
        after={
          <LoadMore
            empty={!rows?.length}
            hasMore={Boolean(campaigns?.nextCursor)}
            to="/campaigns"
            search={{ appId: search.appId, archived: search.archived, channel: search.channel, q: search.q, status: search.status, section: search.section, tag: search.tag, cursor: campaigns?.nextCursor }}
            resetTo={search.cursor ? "/campaigns" : undefined}
            resetSearch={{ appId: search.appId, archived: search.archived, channel: search.channel, q: search.q, status: search.status, section: search.section, tag: search.tag }}
          />
        }
      />
      {deletingCampaign ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setDeleting(null)}
          title={`Delete ${deletingCampaign.name}?`}
          description="The draft and its content are removed. This can't be undone."
          confirmLabel="Delete campaign"
          onConfirm={() => confirmAction(() => deleteCampaignFn({ data: { id: deletingCampaign.id } }), "Campaign deleted", reload)}
        />
      ) : null}
      {labellingCampaign ? <EditLabelsDialog key={labellingCampaign.id} name={labellingCampaign.name} section={labellingCampaign.section} tags={labellingCampaign.tags} sections={sections} save={(labels) => updateCampaignFn({ data: { id: labellingCampaign.id, patch: labels } })} onOpenChange={(o) => !o && setLabelling(null)} /> : null}
    </>
  );
}
