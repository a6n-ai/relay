import { Button } from "@foundry/ui/admin/button";
import { Switch } from "@foundry/ui/switch";
import { showError, toast } from "@foundry/ui/admin/toast";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@foundry/ui/sheet";
import { createFileRoute, Link, notFound, useNavigate, useRouter } from "@tanstack/react-router";
import { BuildingIcon } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { useLoad } from "../../components/lib/use-load";
import { isNotFound } from "../../components/lib/scoped-load";
import { shellCache } from "../../components/lib/shell-cache";
import { TextField } from "../../components/form/text-field";
import { ChoiceField } from "../../components/form/choice-field";
import { type Facet } from "@foundry/ui/admin/filters";
import { FilterMenu } from "../../components/page/filter-menu";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { SettingsCard, SettingsForm } from "../../components/page/settings-card";
import { changedLimits, type Limits, saveLimits, wholeNumber } from "../../components/platform/limits";
import { SearchInput } from "@foundry/ui/admin/toolbar";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { ResourceTable } from "../../components/page/resource-table";
import { confirmAction, runAction } from "../../components/lib/run-action";
import { PageHeader } from "../../components/shell/page-header";
import { fetchDeadLetters, fetchWorkspaceHealth, fetchWorkspaces, joinWorkspaceFn, rebuildMailListFn, setHealthOverrideFn, setSendingPausedFn, setSeparateReputationFn, setWorkspaceDailyQuotaFn, setWorkspaceInviteCapFn, setWorkspacePersonalReadFn, setWorkspaceQuotaFn, setWorkspaceRegionFn, setWorkspaceStatusFn } from "../../console/admin.fns";
import { formatStorage } from "../../shared/bytes";
import { SES_REGIONS } from "../../shared/regions";
import { formatDate, formatWhen } from "../../components/lib/format-date";
import { healthPercent } from "../../components/sending-health";
import { Hint } from "../../components/form/text";
import { StatusBadge } from "../../components/page/status-badge";
import { isSuspended, MAX_INVITES_PER_DAY, WORKSPACE_STATUSES, type WorkspaceStatus, MAX_MONTHLY_QUOTA } from "../../shared/limits";
import { oneOf, str } from "../../components/lib/route-search";

type AdminSearch = { ws?: string; q?: string; status?: WorkspaceStatus };

const STATUS_FACET: Facet = {
  key: "status",
  label: "Status",
  options: WORKSPACE_STATUSES.map((value) => ({ value, label: value === "active" ? "Active" : "Suspended" })),
};


export const Route = createFileRoute("/_app/admin")({
  staticData: { title: "Admin", copy: "Every workspace on this Relay.", allowsNoWorkspace: "platform" },
  validateSearch: (search: Record<string, unknown>): AdminSearch => ({
    ws: str(search.ws),
    q: str(search.q),
    status: oneOf(WORKSPACE_STATUSES, search.status),
  }),
  loader: async () => {
    try {
      const [workspaces, deadLetters] = await Promise.all([fetchWorkspaces(), fetchDeadLetters()]);
      return { workspaces, deadLetters };
    } catch (err) {
      if (isNotFound(err)) throw notFound();
      throw err;
    }
  },
  pendingComponent: loadingState(AdminPage),
  component: AdminPage,
});

type Workspace = Awaited<ReturnType<typeof fetchWorkspaces>>[number];

const TASK_LABELS: Record<string, string> = {
  "relay-send": "Sending an email",
  "relay-ses-events": "Delivery report",
  "relay-inbound-mail": "Incoming email",
  "relay-webhooks": "Webhook",
};

// Hidden while nothing has failed. The list holds the latest 50; the sweep deletes rows after 30 days.
function FailedTasks({ rows }: { rows: Awaited<ReturnType<typeof fetchDeadLetters>> }) {
  if (rows.length === 0) return null;
  return (
    <SettingsCard title="Failed background tasks" description="Work that Relay stopped retrying. Unsent email and webhooks are picked up again for a while; delivery reports are not, and incoming email stays in storage without showing in Mail.">
      <ResourceTable
        rows={rows}
        rowKey={(r) => r.id}
        empty={null}
        columns={[
          // Workspace sits under the task so the date fits on a phone.
          {
            header: "Task",
            cell: (r) => (
              <div>
                <div>{TASK_LABELS[r.queue] ?? r.queue}</div>
                <Hint as="div" size="xs">{r.workspace ?? "—"}</Hint>
              </div>
            ),
          },
          { header: "Reference", secondary: true, cell: (r) => r.reference ?? "—" },
          { header: "Failed on", cell: (r) => formatDate(r.createdAt) },
        ]}
      />
    </SettingsCard>
  );
}

function StatusCell({ w }: { w: Workspace }) {
  return isSuspended(w.status) ? (
    <div>
      <StatusBadge status="suspended" />
      {w.suspendedAt && w.inboundUntil && (
        <div className="mt-1 text-xs text-muted-foreground">
          Suspended {formatDate(w.suspendedAt)} · inbound until {formatDate(w.inboundUntil)}
        </div>
      )}
    </div>
  ) : (
    <StatusBadge status={w.sendingPaused ? "paused" : "active"} />
  );
}

const SAVE_LIMIT: Record<keyof Limits, (workspaceId: string, after: Limits) => Promise<unknown>> = {
  region: (workspaceId, { region }) => setWorkspaceRegionFn({ data: { workspaceId, region } }),
  quota: (workspaceId, { quota }) => setWorkspaceQuotaFn({ data: { workspaceId, quota } }),
  dailyQuota: (workspaceId, { dailyQuota }) => setWorkspaceDailyQuotaFn({ data: { workspaceId, quota: dailyQuota } }),
  inviteCap: (workspaceId, { inviteCap }) => setWorkspaceInviteCapFn({ data: { workspaceId, cap: inviteCap } }),
};

function LimitsCard({ w, refresh }: { w: Workspace; refresh: () => Promise<void> }) {
  const before: Limits = { region: w.sesRegion ?? "", quota: w.quota, dailyQuota: w.dailyQuota, inviteCap: w.invitesPerDay };
  const [region, setRegion] = useState(before.region);
  const [quota, setQuota] = useState(String(before.quota));
  const [dailyQuota, setDailyQuota] = useState(String(before.dailyQuota));
  const [cap, setCap] = useState(String(before.inviteCap));
  const [invalid, setInvalid] = useState<{ quota?: boolean; dailyQuota?: boolean; cap?: boolean }>({});
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const nextQuota = wholeNumber(quota, 0, MAX_MONTHLY_QUOTA);
    const nextDaily = wholeNumber(dailyQuota, 0, MAX_MONTHLY_QUOTA);
    const nextCap = wholeNumber(cap, 1, MAX_INVITES_PER_DAY);
    setInvalid({ quota: nextQuota === null, dailyQuota: nextDaily === null, cap: nextCap === null });
    if (nextQuota === null || nextDaily === null || nextCap === null) return;
    const after = { region, quota: nextQuota, dailyQuota: nextDaily, inviteCap: nextCap };
    setQuota(String(nextQuota));
    setDailyQuota(String(nextDaily));
    setCap(String(nextCap));
    setPending(true);
    const failed = await saveLimits(changedLimits(before, after), (key) => SAVE_LIMIT[key](w.id, after));
    await refresh();
    setPending(false);
    if (failed.length > 0) showError(`Could not save ${failed.join(" ")}`);
    else toast.success("Limits saved");
  }

  return (
    <SettingsForm
      title="Limits"
      description="Where this workspace sends from and how much it can send."
      dirty={region !== before.region || quota !== String(before.quota) || dailyQuota !== String(before.dailyQuota) || cap !== String(before.inviteCap)}
      pending={pending}
      saveLabel="Save limits"
      onSubmit={submit}
    >
      <ChoiceField
        id={`region-${w.id}`}
        label="Region"
        value={region}
        onChange={setRegion}
        options={SES_REGIONS.map((r) => ({ value: r.id, label: r.label }))}
      />
      <TextField
        id={`quota-${w.id}`}
        label="Monthly quota"
        hint="0 is unlimited."
        type="number"
        min={0}
        max={MAX_MONTHLY_QUOTA}
        step={1}
        suffix="messages / month"
        value={quota}
        error={invalid.quota ? `Quota must be a whole number from 0 to ${MAX_MONTHLY_QUOTA.toLocaleString("en-US")}` : null}
        onClearError={() => setInvalid((v) => ({ ...v, quota: false }))}
        onChange={(e) => setQuota(e.target.value)}
      />
      <TextField
        id={`daily-${w.id}`}
        label="Daily limit"
        hint="0 is unlimited. A campaign that reaches it pauses and carries on the next day (UTC)."
        type="number"
        min={0}
        max={MAX_MONTHLY_QUOTA}
        step={1}
        suffix="messages / day"
        value={dailyQuota}
        error={invalid.dailyQuota ? `Daily limit must be a whole number from 0 to ${MAX_MONTHLY_QUOTA.toLocaleString("en-US")}` : null}
        onClearError={() => setInvalid((v) => ({ ...v, dailyQuota: false }))}
        onChange={(e) => setDailyQuota(e.target.value)}
      />
      <TextField
        id={`invites-${w.id}`}
        label="Invites per day"
        type="number"
        min={1}
        max={MAX_INVITES_PER_DAY}
        step={1}
        suffix="invites / day"
        value={cap}
        error={invalid.cap ? `Invites per day must be a whole number from 1 to ${MAX_INVITES_PER_DAY}` : null}
        onClearError={() => setInvalid((v) => ({ ...v, cap: false }))}
        onChange={(e) => setCap(e.target.value)}
      />
    </SettingsForm>
  );
}

type Confirm = (action: () => Promise<unknown>, success: string) => Promise<void>;

function SendingHealthCard({ w, confirm }: { w: Workspace; confirm: Confirm }) {
  const [health, setHealth] = useState<Awaited<ReturnType<typeof fetchWorkspaceHealth>> | null>(null);
  const [version, setVersion] = useState(0);
  const { failed, retry } = useLoad(() => fetchWorkspaceHealth({ data: { workspaceId: w.id } }), [w.id, version], { onData: setHealth, fallback: "Could not load sending health." });
  const held = health?.level === "hold" && health.overrideUntil === null;
  const lifted = health?.overrideUntil != null;
  const state = held
    ? `Campaigns are on hold: over the complaint or bounce limit.${health.reviewAt ? ` Review requested ${formatWhen(health.reviewAt)}.` : ""}`
    : lifted
      ? `Hold lifted until ${formatDate(health.overrideUntil!)}.`
      : health?.level === "warning"
        ? "Warned: close to the complaint or bounce limit."
        : "Within the limits.";
  return (
    <SettingsCard
      title="Sending health"
      description={
        health
          ? health.rates
            ? `Highest rates in the last 7 days: ${healthPercent(health.rates.complaint)} complaints, ${healthPercent(health.rates.bounce)} bounces.`
            : "Fewer than 200 messages in the last 7 days, too few to judge."
          : (failed ? "Could not load sending health." : "Loading.")
      }
      footer={state}
      action={
        failed ? (
          <Button variant="outline" onClick={retry}>
            Retry
          </Button>
        ) : held || lifted ? (
          <ConfirmDialog
            trigger={lifted ? "Restore hold" : "Lift hold for 24 hours"}
            title={lifted ? "Restore the hold?" : `Lift the hold for ${w.name}?`}
            description={lifted ? "Campaigns are held again while the rates stay over the limit." : "Campaigns can send for 24 hours. Check who is on its lists first: complaints put every workspace's sending at risk."}
            confirmLabel={lifted ? "Restore hold" : "Lift hold"}
            destructive={!lifted}
            onConfirm={() => confirm(() => setHealthOverrideFn({ data: { workspaceId: w.id, on: !lifted } }).then(() => setVersion((v) => v + 1)), lifted ? "Hold restored" : "Hold lifted for 24 hours")}
          />
        ) : undefined
      }
    />
  );
}

// A workspace with its own reputation cannot hurt the others by sending badly. New workspaces start with one.
function ReputationCard({ w, confirm }: { w: Workspace; confirm: Confirm }) {
  const on = !w.separateReputation;
  const label = on ? "Separate reputation" : "Share reputation";
  return (
    <SettingsCard
      title="Sending reputation"
      description={on ? "Shared with other workspaces in the same region, so their mistakes can affect it." : "Its own. Other workspaces can't hurt it, and it can't hurt them."}
      action={
        <ConfirmDialog
          trigger={label}
          title={on ? `Give ${w.name} its own reputation?` : `Share one reputation for ${w.name}?`}
          description={on ? "Relay sends test emails first and changes nothing if one fails." : "Its email goes out on the shared reputation again."}
          confirmLabel={label}
          destructive={false}
          onConfirm={() => confirm(() => setSeparateReputationFn({ data: { workspaceId: w.id, on } }), on ? "Reputation separated" : "Reputation shared")}
        />
      }
    />
  );
}

function PauseCard({ w, confirm }: { w: Workspace; confirm: Confirm }) {
  const pause = !w.sendingPaused;
  const label = pause ? "Pause sending" : "Resume sending";
  return (
    <SettingsCard
      title="Sending"
      description={pause ? "Pausing stops all of its email. People keep the console, and mail still arrives." : "All email from this workspace is paused."}
      action={
        <ConfirmDialog
          trigger={label}
          title={pause ? `Pause all email from ${w.name}?` : `Resume email from ${w.name}?`}
          description={pause ? "Sign-in codes and receipts stop too. Email already waiting to go out fails and is not sent later." : "It can send again. Paused campaigns stay paused until someone resumes them."}
          confirmLabel={label}
          destructive={pause}
          onConfirm={() => confirm(() => setSendingPausedFn({ data: { workspaceId: w.id, paused: pause } }), pause ? "Sending paused" : "Sending resumed")}
        />
      }
    />
  );
}

// Super admins open a workspace as a member its people can see, so joining is a step of its own.
function AccessCard({ w, confirm }: { w: Workspace; confirm: Confirm }) {
  const { shell } = Route.useRouteContext();
  const joined = shell.workspaces.some((m) => m.id === w.id);
  async function join() {
    await joinWorkspaceFn({ data: { workspaceId: w.id } });
    // The workspace menu is read from the cached shell, which does not have this workspace yet.
    shellCache.clear();
  }
  return (
    <SettingsCard
      title="Your access"
      description={joined ? "You are a member. Open it from the workspace menu." : "Join to open this workspace and set it up."}
      action={
        joined ? undefined : (
          <ConfirmDialog
            trigger="Join workspace"
            title={`Join ${w.name}?`}
            description="You become an admin and can see its mail, lists and settings. Its members see you in the member list."
            confirmLabel="Join workspace"
            onConfirm={() => confirm(join, `Joined ${w.name}`)}
          />
        )
      }
    />
  );
}

type Run = (action: () => Promise<unknown>, success: string) => void;

function ManageSheet({ w, run, confirm, refresh }: { w: Workspace; run: Run; confirm: (action: () => Promise<unknown>, success: string) => Promise<void>; refresh: () => Promise<void> }) {
  const suspend = !isSuspended(w.status);
  return (
    <div className="grid min-h-0 flex-1 auto-rows-max gap-4 overflow-y-auto px-4 pb-4">
      <StatusCell w={w} />
      <AccessCard w={w} confirm={confirm} />
      <LimitsCard w={w} refresh={refresh} />
      <SendingHealthCard w={w} confirm={confirm} />
      <ReputationCard w={w} confirm={confirm} />
      <PauseCard w={w} confirm={confirm} />
      <SettingsCard title="Personal mailboxes">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={`personal-${w.id}`} className="text-sm">Owners and admins can read personal mailboxes</label>
          <Switch
            id={`personal-${w.id}`}
            checked={w.adminsReadPersonal}
            onCheckedChange={(allowed) => run(() => setWorkspacePersonalReadFn({ data: { workspaceId: w.id, allowed } }), "Setting saved")}
          />
        </div>
      </SettingsCard>
      <SettingsCard
        title="Mail list"
        description="Rebuilds the list of conversations from stored mail. Run it once after an update that changes how the list is stored."
        action={<Button variant="outline" onClick={() => run(() => rebuildMailListFn({ data: { workspaceId: w.id } }), "Mail list rebuilt")}>Rebuild mail list</Button>}
      />
      <SettingsCard
        title="Suspension"
        description={
          suspend
            ? "Suspended workspaces can't send or change settings. They still receive mail."
            : "The workspace can send and change settings again."
        }
        action={
          <ConfirmDialog
            trigger={suspend ? "Suspend workspace" : "Resume workspace"}
            title={suspend ? `Suspend ${w.name}?` : `Resume ${w.name}?`}
            description={suspend ? "Members lose sending and settings until you resume it." : "Members can send and change settings again."}
            confirmLabel={suspend ? "Suspend workspace" : "Resume workspace"}
            destructive={suspend}
            onConfirm={() =>
              confirm(
                () => setWorkspaceStatusFn({ data: { workspaceId: w.id, status: suspend ? "suspended" : "active" } }),
                suspend ? "Workspace suspended" : "Workspace resumed",
              )
            }
          />
        }
      />
    </div>
  );
}

function AdminPage(): ReactNode {
  const { workspaces, deadLetters = [] } = whileLoading(Route.useLoaderData()) ?? {};
  const search = Route.useSearch();
  const { ws, status } = search;
  const navigate = useNavigate({ from: "/admin" });
  const router = useRouter();
  const [query, setQuery] = useUrlFilter("q");
  const run = (action: () => Promise<unknown>, success: string) => runAction(action, success, () => router.invalidate());
  const confirm = (action: () => Promise<unknown>, success: string) => confirmAction(action, success, () => router.invalidate());
  const q = query.trim().toLowerCase();
  const byStatus = status ? workspaces?.filter((w) => w.status === status) : workspaces;
  const rows = q ? byStatus?.filter((w) => w.name.toLowerCase().includes(q) || w.slug.toLowerCase().includes(q)) : byStatus;
  const selected = ws ? workspaces?.find((w) => w.id === ws) : undefined;

  return (
    <>
      <PageHeader
        actions={
          <Button variant="outline" render={<Link to="/admin/requests" />}>
            Access requests
          </Button>
        }
      />
      {/* Same side inset as the toolbar and table below. */}
      <div className="px-4 empty:hidden">
        <FailedTasks rows={deadLetters} />
      </div>
      <Toolbar
        search={<SearchInput value={query} onChange={setQuery} placeholder="Search workspaces" />}
        filters={
          <FilterMenu
            facets={[STATUS_FACET]}
            value={search}
            onChange={(next) => void navigate({ search: next as AdminSearch })}
          />
        }
      />
      <ResourceTable
        rows={rows}
        rowKey={(w) => w.id}
        rowHref={(w) => ({ to: "/admin", search: (prev) => ({ ...prev, ws: w.id }) })}
        rowLabel={(w) => w.name}
        empty={
          <EmptyState
            icon={BuildingIcon}
            title={workspaces?.length === 0 ? "No workspaces yet" : "No matching workspaces"}
            description={workspaces?.length === 0 ? undefined : "Try a different name or slug."}
          />
        }
        columns={[
          {
            header: "Workspace",
            cell: (w) => (
              <div>
                <div>{w.name}</div>
                <Hint as="div" size="xs">{w.slug}</Hint>
              </div>
            ),
          },
          { header: "Status", cell: (w) => <StatusCell w={w} /> },
          { header: "Members", numeric: true, cell: (w) => w.members },
          { header: "Sent this month", secondary: true, numeric: true, cell: (w) => w.sentThisMonth },
          { header: "Stored", secondary: true, numeric: true, cell: (w) => formatStorage(w.storedBytes) },
          { header: "Stored, last month average", secondary: true, numeric: true, cell: (w) => formatStorage(w.storedLastMonth) },
          { header: "Region", secondary: true, cell: (w) => w.sesRegion ?? "—" },
          { header: "Quota", secondary: true, numeric: true, cell: (w) => (w.quota === 0 ? "Unlimited" : w.quota) },
          { header: "Invites/day", secondary: true, numeric: true, cell: (w) => w.invitesPerDay },
        ]}
      />
      <Sheet
        open={Boolean(selected)}
        modal={false}
        // Popups opened in the panel follow it to the body. Inside the panel, Safari centres them on its width and drops their button text.
        container={typeof document === "undefined" ? undefined : document.body}
        onOpenChange={(open) => {
          if (!open) void navigate({ search: (prev) => ({ ...prev, ws: undefined }) });
        }}
      >
        <SheetContent className="data-[side=right]:sm:max-w-lg">
          {selected ? (
            <>
              <SheetHeader>
                <SheetTitle>Manage {selected.name}</SheetTitle>
                <SheetDescription>{selected.slug}</SheetDescription>
              </SheetHeader>
              <ManageSheet key={selected.id} w={selected} run={run} confirm={confirm} refresh={() => router.invalidate()} />
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </>
  );
}
