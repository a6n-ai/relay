import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { Button } from "@foundry/ui/admin/button";
import { showError, toast } from "@foundry/ui/admin/toast";
import { Switch } from "@foundry/ui/switch";
import { createFileRoute, notFound, useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { ChoiceField } from "../../components/form/choice-field";
import { FormPanel } from "../../components/form/form-parts";
import { TextField } from "../../components/form/text-field";
import { formatDate, formatWhen } from "../../components/lib/format-date";
import { confirmAction, runAction } from "../../components/lib/run-action";
import { isNotFound } from "../../components/lib/scoped-load";
import { shellCache } from "../../components/lib/shell-cache";
import { useLoad } from "../../components/lib/use-load";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { SettingsCard, SettingsForm } from "../../components/page/settings-card";
import { changedLimits, type Limits, saveLimits, wholeNumber } from "../../components/platform/limits";
import { type PlatformWorkspace, WorkspaceStatusCell } from "../../components/platform/workspace-status";
import { healthPercent } from "../../components/sending-health";
import { type Crumb, PageHeader } from "../../components/shell/page-header";
import { fetchWorkspaceHealth, fetchWorkspaces, joinWorkspaceFn, rebuildMailListFn, setHealthOverrideFn, setSendingPausedFn, setWorkspaceDailyQuotaFn, setWorkspaceInviteCapFn, setWorkspacePersonalReadFn, setWorkspaceQuotaFn, setWorkspaceRegionFn, setWorkspaceStatusFn } from "../../console/admin.fns";
import { isSuspended, MAX_INVITES_PER_DAY, MAX_MONTHLY_QUOTA } from "../../shared/limits";
import { SES_REGIONS } from "../../shared/regions";

const adminCrumb: Crumb = { label: "Admin", to: "/admin" };

export const Route = createFileRoute("/_app/admin_/$workspaceId")({
  staticData: { title: "Workspace", allowsNoWorkspace: "platform" },
  loader: async ({ params }) => {
    try {
      const found = (await fetchWorkspaces()).find((w) => w.id === params.workspaceId);
      if (!found) throw notFound();
      return found;
    } catch (err) {
      if (isNotFound(err)) throw notFound();
      throw err;
    }
  },
  pendingComponent: loadingState(WorkspaceAdminPage),
  component: WorkspaceAdminPage,
});

const SAVE_LIMIT: Record<keyof Limits, (workspaceId: string, after: Limits) => Promise<unknown>> = {
  region: (workspaceId, { region }) => setWorkspaceRegionFn({ data: { workspaceId, region } }),
  quota: (workspaceId, { quota }) => setWorkspaceQuotaFn({ data: { workspaceId, quota } }),
  dailyQuota: (workspaceId, { dailyQuota }) => setWorkspaceDailyQuotaFn({ data: { workspaceId, quota: dailyQuota } }),
  inviteCap: (workspaceId, { inviteCap }) => setWorkspaceInviteCapFn({ data: { workspaceId, cap: inviteCap } }),
};

function LimitsCard({ w, refresh }: { w: PlatformWorkspace; refresh: () => Promise<void> }) {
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

function SendingHealthCard({ w, confirm }: { w: PlatformWorkspace; confirm: Confirm }) {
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
            description={lifted ? "Campaigns are held again while the rates stay over the limit." : "Campaigns can send for 24 hours. Check who is on its segments first: complaints put every workspace's sending at risk."}
            confirmLabel={lifted ? "Restore hold" : "Lift hold"}
            destructive={!lifted}
            onConfirm={() => confirm(() => setHealthOverrideFn({ data: { workspaceId: w.id, on: !lifted } }).then(() => setVersion((v) => v + 1)), lifted ? "Hold restored" : "Hold lifted for 24 hours")}
          />
        ) : undefined
      }
    />
  );
}

function PauseCard({ w, confirm }: { w: PlatformWorkspace; confirm: Confirm }) {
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
function AccessCard({ w, confirm }: { w: PlatformWorkspace; confirm: Confirm }) {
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
            description="You become an admin and can see its mail, segments and settings. Its members see you in the member list."
            confirmLabel="Join workspace"
            onConfirm={() => confirm(join, `Joined ${w.name}`)}
          />
        )
      }
    />
  );
}

function WorkspaceAdminPage() {
  const w = whileLoading(Route.useLoaderData());
  const router = useRouter();
  if (!w) return null;
  const refresh = () => router.invalidate();
  const run = (action: () => Promise<unknown>, success: string) => runAction(action, success, refresh);
  const confirm: Confirm = (action, success) => confirmAction(action, success, refresh);
  const suspend = !isSuspended(w.status);
  return (
    <>
      <PageHeader crumbs={[adminCrumb, { label: w.name }]} description={w.slug} badge={<WorkspaceStatusCell w={w} />} />
      <FormPanel>
        <AccessCard w={w} confirm={confirm} />
        <LimitsCard key={w.id} w={w} refresh={refresh} />
        <SendingHealthCard w={w} confirm={confirm} />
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
      </FormPanel>
    </>
  );
}
