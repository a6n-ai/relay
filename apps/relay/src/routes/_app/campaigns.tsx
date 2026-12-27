import { useState, type ReactNode } from "react";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import MegaphoneIcon from "lucide-react/icons/megaphone";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { EditLabelsDialog } from "../../components/campaigns/edit-labels-dialog";
import { PageLocalHint } from "../../components/page/page-local-hint";
import { FilterMenu } from "../../components/page/filter-menu";
import { LoadMore } from "../../components/page/load-more";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { SearchInput } from "@foundry/ui/admin/toolbar";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { ResourceTable } from "../../components/page/resource-table";
import { PageHeader } from "../../components/shell/page-header";
import { StatusBadge } from "../../components/page/status-badge";
import { useCan } from "../../components/lib/use-can";
import { fetchCampaigns, updateCampaignFn } from "../../console/campaigns.fns";
import { fetchSendingHealth } from "../../console/sending-health.fns";
import { SendingHealthBanner } from "../../components/sending-health";
import { formatWhen } from "../../components/lib/format-date";
import { appName } from "../../shared/scope";
import { oneOf, str } from "../../components/lib/route-search";
import { shellCache } from "../../components/lib/shell-cache";
import { useLive } from "../../components/lib/use-live";
import { CAMPAIGN_CHANNELS, type CampaignChannel, CHANNEL_LABEL } from "../../shared/campaign-channel";
import { denied, ScopedDenied } from "../../components/page/scoped-page";
import { scopedLoad } from "../../components/lib/scoped-load";

type CampaignsSearch = { appId?: string; channel?: CampaignChannel; cursor?: string; q?: string; status?: string; section?: string; tag?: string };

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
  }),
  loaderDeps: ({ search }) => ({ appId: search.appId, cursor: search.cursor, channel: search.channel }),
  pendingComponent: loadingState(CampaignsPage),
  loader: ({ deps, context }) =>
    scopedLoad(deps.appId, context.shell, async (appId) => {
      // The notice is extra: the list still opens without it.
      const [campaigns, health] = await Promise.all([fetchCampaigns({ data: { appId, cursor: deps.cursor, channel: deps.channel } }), fetchSendingHealth().catch(() => null)]);
      return campaigns && { campaigns, health };
    }, {
      campaigns: { rows: [], nextCursor: null },
      health: null,
    }),
  component: CampaignsPage,
});

function CampaignsPage(): ReactNode {
  const page = whileLoading(Route.useLoaderData());
  const { apps } = Route.useRouteContext().shell;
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
  if (denied(page)) return <ScopedDenied page={page} />;
  const appId = page ? page.appId : search.appId;
  const campaigns = page?.campaigns;
  const all = campaigns?.rows ?? [];
  const filtered = Boolean(search.channel || search.status || search.section || search.tag);
  const empty =
    all.length === 0 ? (
      <EmptyState icon={MegaphoneIcon} title="No campaigns yet" description="A campaign sends one message to everyone on a segment." action={(canWrite || canSend) && appId ? <Button variant="outline" render={<Link to="/campaigns/new" search={{ appId: search.appId }} />}>New campaign</Button> : undefined} />
    ) : (
      filtered && campaigns?.nextCursor ? "None on this page" : "No campaigns match."
    );
  const newButton = (canWrite || canSend) && appId ? <Button render={<Link to="/campaigns/new" search={{ appId: search.appId }} />}>New campaign</Button> : null;
  const q = query.trim().toLowerCase();
  const rows = campaigns?.rows.filter(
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
    { key: "status", label: "Status", options: [...new Set(all.map((c) => c.status))].map((s) => ({ value: s, label: `${s[0]?.toUpperCase()}${s.slice(1)}` })) },
    ...(sections.length > 0 ? [{ key: "section", label: "Section", options: sections.map((x) => ({ value: x, label: x })) }] : []),
    ...(tags.length > 0 ? [{ key: "tag", label: "Tag", options: tags.map((x) => ({ value: x, label: x })) }] : []),
  ];
  const labellingCampaign = all.find((c) => c.id === labelling);
  const showApp = !search.appId;
  const when = (c: (typeof all)[number]) => {
    const at = c.finishedAt ?? c.scheduledAt;
    return at ? formatWhen(at) : "—";
  };
  const openRow = (c: (typeof all)[number]) =>
    c.channel === "whatsapp"
      ? { to: "/campaigns/whatsapp/$campaignId" as const, params: { campaignId: c.id } }
      : { to: "/campaigns/$campaignId" as const, params: { campaignId: c.id }, search: { appId: c.appId } };
  return (
    <>
      <PageHeader />
      {page?.health?.reason ? (
        <div className="px-4 pt-3">
          <SendingHealthBanner health={page.health} />
        </div>
      ) : null}
      <Toolbar
        search={<SearchInput value={query} onChange={setQuery} placeholder="Search campaigns" />}
        filters={<FilterMenu facets={facets} value={search} onChange={(next) => navigate({ search: (prev) => ({ ...prev, cursor: undefined, channel: oneOf(CAMPAIGN_CHANNELS, next.channel), status: str(next.status), section: str(next.section), tag: str(next.tag) }), replace: true })} />}
      >
        {newButton}
      </Toolbar>
      <PageLocalHint active={filtered} hasMore={Boolean(campaigns?.nextCursor)} />
      <ResourceTable
          columns={[
          { header: "Name", kind: "name", cell: (c) => c.name },
          { header: "Channel", secondary: true, cell: (c) => CHANNEL_LABEL[c.channel] },
          { header: "Status", cell: (c) => <StatusBadge status={c.status} /> },
          ...(showApp ? [{ header: "App", cell: (c: (typeof all)[number]) => appName(apps, c.appId, "—") }] : []),
          { header: "Section", secondary: true, cell: (c) => c.section ?? "—" },
          {
            header: "Tags",
            secondary: true,
            cell: (c) =>
              c.tags.length === 0 ? (
                "—"
              ) : (
                <span className="flex flex-wrap gap-1">
                  {c.tags.map((t) => (
                    <Badge key={t} variant="outline">
                      {t}
                    </Badge>
                  ))}
                </span>
              ),
          },
          { header: "Scheduled or sent", secondary: true, cell: when },
          { header: "Recipients", secondary: true, numeric: true, cell: (c) => c.recipients ?? "—" },
        ]}
        rows={rows}
        rowKey={(c) => c.id}
        rowHref={openRow}
        rowLabel={(c) => c.name}
        menu={(c) => [{ label: "Open", ...openRow(c) }, { label: "Edit labels", hidden: !canWrite || c.channel !== "email", onSelect: () => setLabelling(c.id) }]}
        empty={empty}
      />
      <LoadMore
        hasMore={Boolean(campaigns?.nextCursor)}
        to="/campaigns"
        search={{ appId: search.appId, channel: search.channel, q: search.q, status: search.status, section: search.section, tag: search.tag, cursor: campaigns?.nextCursor }}
        resetTo={search.cursor ? "/campaigns" : undefined}
        resetSearch={{ appId: search.appId, channel: search.channel, q: search.q, status: search.status, section: search.section, tag: search.tag }}
      />
      {labellingCampaign ? <EditLabelsDialog key={labellingCampaign.id} name={labellingCampaign.name} section={labellingCampaign.section} tags={labellingCampaign.tags} sections={sections} save={(labels) => updateCampaignFn({ data: { id: labellingCampaign.id, patch: labels } })} onOpenChange={(o) => !o && setLabelling(null)} /> : null}
    </>
  );
}
