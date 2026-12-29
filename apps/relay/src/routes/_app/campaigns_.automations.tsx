import { Switch } from "@astryxdesign/core/Switch";
import { Button } from "../../components/kit/button";
import WorkflowIcon from "lucide-react/icons/workflow";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { FilterMenu } from "../../components/page/filter-menu";
import { EntitySection } from "../../components/page/entity-section";
import { EmptyState } from "../../components/kit/empty-state";
import { SearchInput } from "../../components/kit/toolbar";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { Toolbar } from "../../components/page/toolbar";
import { Entity, EntityContent } from "../../components/kit/entity";
import { Badge } from "../../components/kit/badge";
import { FormPanel } from "../../components/form/form-parts";
import { PageHeader } from "../../components/shell/page-header";
import { confirmAction, runAction } from "../../components/lib/run-action";
import { useCan } from "../../components/lib/use-can";
import { deleteAutomationFn, enableAutomationFn, fetchAutomations } from "../../console/automations.fns";
import { fetchCampaignOptions } from "../../console/campaigns.fns";
import { fetchTemplates } from "../../console/templates.fns";
import { appName } from "../../shared/scope";
import { type AutomationView } from "../../shared/views";
import { oneOf, str } from "../../components/lib/route-search";
import { loaded, ScopedDenied } from "../../components/page/scoped-page";
import { scopedLoad } from "../../components/lib/scoped-load";
import { type RowAction, RowMenu } from "../../components/page/row-menu";

type AutomationsSearch = { appId?: string; q?: string; status?: "on" | "off" };

export const Route = createFileRoute("/_app/campaigns_/automations")({
  staticData: { title: "Automations", copy: "Emails that send themselves when something happens in an app.", scoped: "first" },
  validateSearch: (search: Record<string, unknown>): AutomationsSearch => ({
    appId: str(search.appId),
    q: str(search.q),
    status: oneOf(["on", "off"] as const, search.status),
  }),
  loaderDeps: ({ search }) => ({ appId: search.appId }),
  pendingComponent: () => <ListSkeleton columns={7} toolbar />,
  loader: ({ deps, context }) =>
    scopedLoad(
      deps.appId,
      context.shell,
      async (appId) => {
        const automations = await fetchAutomations({ data: { appId } });
        if (!automations || "missing" in automations) return automations;
        // Names are only labels in the table, so a failed read leaves the ids visible instead of hiding the page.
        const [options, templates] = await Promise.all([fetchCampaignOptions({ data: { appId } }), fetchTemplates({ data: { appId } })]);
        return { automations, segments: options?.segments ?? [], templates: templates?.rows ?? [] };
      },
      { automations: [], segments: [], templates: [] },
    ),
  component: AutomationsPage,
});


function AutomationsPage() {
  const page = Route.useLoaderData();
  const search = Route.useSearch();
  const router = useRouter();
  const canSend = useCan({ campaign: ["send"] });
  const navigate = useNavigate({ from: "/campaigns/automations" });
  const [deleting, setDeleting] = useState<AutomationView | null>(null);
  const [query, setQuery] = useUrlFilter("q");
  if (!loaded(page)) return <ScopedDenied page={page} />;
  const { apps, appId, automations, segments, templates } = page;
  const canCreate = canSend && Boolean(appId);
  const newButton = canCreate ? <Button render={<Link to="/campaigns/automations/new" search={{ appId: search.appId }} />}>New automation</Button> : null;
  const q = query.trim().toLowerCase();
  const rows = automations.filter((a) => (!q || a.name.toLowerCase().includes(q)) && (!search.status || a.enabled === (search.status === "on")));
  const facets = [
    {
      key: "status",
      label: "Status",
      options: [
        { value: "on", label: "On" },
        { value: "off", label: "Off" },
      ],
    },
  ];
  const showApp = !search.appId;
  const segmentName = (id: string) => segments.find((l) => l.id === id)?.name ?? "—";
  const templateName = (id: string) => templates.find((t) => t.id === id)?.name ?? "—";
  const delayText = (a: AutomationView) => (a.delayHours === 0 ? "Right away" : `After ${a.delayHours} ${a.delayHours === 1 ? "hour" : "hours"}`);
  const openRow = (a: AutomationView) => ({ to: "/campaigns/automations/$automationId" as const, params: { automationId: a.id }, search: { appId: a.appId } });
  const menu = (a: AutomationView): RowAction[] => [
    { label: "Edit", ...openRow(a), hidden: !canSend },
    { label: "Delete", onSelect: () => setDeleting(a), destructive: true, hidden: !canSend },
  ];
  const toggle = (a: AutomationView) => (
    <Switch
      value={a.enabled}
      isLabelHidden
      label={`Enabled for ${a.name}`}
      onChange={(on: boolean) =>
        runAction(
          () => enableAutomationFn({ data: { id: a.id, on } }),
          on ? "Automation turned on" : "Automation turned off",
          () => router.invalidate(),
        )
      }
    />
  );
  const empty =
    automations.length === 0 ? (
      <EmptyState
        icon={WorkflowIcon}
        title="No automations yet"
        description="Send a template when someone joins a segment."
        action={canCreate ? <Button variant="outline" render={<Link to="/campaigns/automations/new" search={{ appId: search.appId }} />}>New automation</Button> : undefined}
      />
    ) : (
      "No automations match."
    );
  return (
    <>
      <PageHeader actions={<>
        {newButton}
      </>} />
      <Toolbar
        search={<SearchInput value={query} onChange={setQuery} placeholder="Search automations" />}
        filters={<FilterMenu facets={facets} value={search} onChange={(next) => navigate({ search: (prev) => ({ ...prev, appId: str(next.appId), status: oneOf(["on", "off"] as const, next.status) }), replace: true })} />}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting?.name ?? "automation"}?`}
        description="Waiting messages are dropped. Mail already sent is unaffected."
        confirmLabel="Delete automation"
        onConfirm={() => confirmAction(() => deleteAutomationFn({ data: { id: deleting?.id ?? "" } }), "Automation deleted", () => router.invalidate())}
      />
      <FormPanel className="max-w-none">
        <EntitySection empty={empty}>
          {rows.map((a) => (
            <Entity
              key={a.id}
              link={<Link {...openRow(a)} aria-label={`Open ${a.name}`} />}
              right={
                <>
                  {canSend ? toggle(a) : <Badge variant={a.enabled ? "secondary" : "outline"}>{a.enabled ? "On" : "Off"}</Badge>}
                  <RowMenu actions={menu(a)} label={`${a.name} actions`} />
                </>
              }
            >
              <EntityContent
                fill
                title={a.name}
                description={
                  <>
                    <span className="flex flex-wrap gap-x-3">
                      {[showApp && appName(apps, a.appId, "—"), segmentName(a.segmentId), delayText(a), templateName(a.templateId)].map((fact, i) =>
                        fact ? (
                          <span key={i} className="max-w-full truncate">
                            {fact}
                          </span>
                        ) : null,
                      )}
                    </span>
                    <span className="block tabular-nums">{`${a.pending} waiting · ${a.sent} sent`}</span>
                  </>
                }
              />
            </Entity>
          ))}
        </EntitySection>
      </FormPanel>
    </>
  );
}
