import { Switch } from "@astryxdesign/core/Switch";
import { Badge } from "../../components/kit/badge";
import { Button } from "../../components/kit/button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Entity, EntityContent, EntityList } from "../../components/kit/entity";
import { MiddleTruncate } from "@foundry/ui/admin/middle-truncate";
import { Note } from "../../components/kit/note";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { AppLifecycleCard } from "../../components/apps/app-lifecycle-card";
import { loadApp } from "../../components/apps/load-app";
import { ChoiceField, type ChoiceOption } from "../../components/form/choice-field";
import { FixedField } from "../../components/form/fixed-field";
import { FormPanel } from "../../components/form/form-parts";
import { NameField, TextField } from "../../components/form/text-field";
import { Hint } from "../../components/form/text";
import { hostOf } from "../../components/lib/path";
import { confirmAction } from "../../components/lib/run-action";
import { useCan } from "../../components/lib/use-can";
import { useSubmit } from "../../components/lib/use-submit";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { PageDenied } from "../../components/page/page-denied";
import { FormSkeleton } from "../../components/page/page-skeleton";
import { RowMenu } from "../../components/page/row-menu";
import { SecretOnce } from "../../components/page/secret-once";
import { SettingsForm } from "../../components/page/settings-card";
import { PageList } from "../../components/pages/page-list";
import { type Crumb, PageHeader } from "../../components/shell/page-header";
import { fetchPages } from "../../console/pages.fns";
import {
  deleteAudienceHookFn,
  type fetchAppDetail,
  fetchAudienceHook,
  saveEmbedOrigins,
  setAppDefaultSendersFn,
  setAudienceHookFn,
  updateAppFn,
} from "../../console/apps.fns";
import { setAudienceBindingFn } from "../../console/admin.fns";
import { AUDIENCE_BINDING_NAMES, AUDIENCE_BINDINGS } from "../../shared/audience";
import { MAX_ORIGINS, parseOrigin } from "../../shared/embed";
import { URL_MAX } from "../../shared/limits";
import { appName } from "../../shared/scope";

const DESCRIPTION = "Name, websites, senders and audience for this app.";

// The sidebar lists these, one group at a time, so no page is a long run of cards.
const TABS = [
  { value: "general", label: "Settings", description: "Name and websites for this app." },
  { value: "senders", label: "Senders", description: "Who this app sends mail as." },
  { value: "audience", label: "Customer source", description: "Where campaigns find the people to reach." },
  { value: "pages", label: "Unsubscribe page", description: "What people see when they unsubscribe." },
  { value: "advanced", label: "Advanced", description: "Remove this app." },
] as const;
type Tab = (typeof TABS)[number]["value"];

export const Route = createFileRoute("/_app/apps_/$appId_/settings")({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } => ({ tab: TABS.find((t) => t.value === s.tab)?.value }),
  loader: async ({ params }) => {
    // Null pages: this person cannot see campaigns, so the tab is left out.
    const [detail, pages] = await Promise.all([loadApp(params.appId), fetchPages({ data: { appId: params.appId } })]);
    return detail && { ...detail, pages };
  },
  pendingComponent: SettingsPending,
  component: AppSettingsPage,
});

// The app's own name and tab while it loads, so the heading does not change under the reader.
function SettingsPending() {
  const { appId } = Route.useParams();
  const { shell } = Route.useRouteContext();
  const { tab = "general" } = Route.useSearch();
  const current = TABS.find((t) => t.value === tab) ?? TABS[0];
  return <FormSkeleton description={current.description} crumbs={[{ label: "Apps", to: "/apps" }, { label: appName(shell.apps, appId, "App"), to: "/apps/$appId", params: { appId } }, { label: current.label }]} fields={3} />;
}

function AppSettingsPage() {
  const data = Route.useLoaderData();
  const { appId } = Route.useParams();
  const { shell } = Route.useRouteContext();
  const { tab = "general" } = Route.useSearch();
  const canWrite = useCan({ tenant: ["write"] });
  const canWritePages = useCan({ campaign: ["write"] });
  const current = TABS.find((t) => t.value === tab) ?? TABS[0];
  const crumbs: Crumb[] = [
    { label: "Apps", to: "/apps" },
    { label: data?.app.name ?? appName(shell.apps, appId, "App"), to: "/apps/$appId", params: { appId } },
    { label: current.label },
  ];
  if (!data) return <PageDenied crumbs={crumbs} description={DESCRIPTION} />;
  const { app, hook, senders, origins, standing, pages } = data;
  const editable = canWrite && !app.archivedAt;

  return (
    <>
      <PageHeader crumbs={crumbs} description={current.description} badge={app.archivedAt ? <Badge variant="outline">Archived</Badge> : undefined} />
      <FormPanel>
        {app.archivedAt ? <Note>This app is archived, so its settings can't change.</Note> : null}
        {tab === "general" ? (
          <>
            <AppDetailsPanel appId={app.id} name={app.name} slug={app.slug} canWrite={editable} />
            <AllowedWebsitesPanel appId={app.id} origins={origins} canWrite={editable} />
          </>
        ) : null}
        {tab === "senders" ? <DefaultSendersPanel appId={app.id} senders={senders} canWrite={editable} /> : null}
        {tab === "audience" ? (
          <AudiencePanel
            appId={app.id}
            appLabel={`${app.name} ${app.slug}`}
            hook={hook}
            canWrite={editable}
            bindWorkspaceId={shell.platformAdmin && !app.archivedAt ? (shell.active?.id ?? null) : null}
          />
        ) : null}
        {tab === "pages" && pages ? <PageList appId={app.id} pages={pages} canWrite={canWritePages} /> : null}
        {tab === "advanced" && standing ? <AppLifecycleCard appId={app.id} appName={app.name} standing={standing} canWrite={canWrite} /> : null}
      </FormPanel>
    </>
  );
}

function AppDetailsPanel({ appId, name, slug, canWrite }: { appId: string; name: string; slug: string; canWrite: boolean }) {
  const [value, setValue] = useState(name);
  const { pending, run } = useSubmit();
  const dirty = value.trim() !== name;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!dirty || !value.trim()) return;
    await run(async () => {
      await updateAppFn({ data: { id: appId, name: value.trim() } });
    }, "Could not rename the app.", { success: "App renamed" });
  }

  return (
    <SettingsForm
      title="Details"
      dirty={dirty}
      pending={pending}
      saveLabel="Save app"
      canWrite={canWrite}
      invalidReason={!value.trim() ? "Enter a name first." : undefined}
      onSubmit={save}
    >
      <NameField id="app-name" value={value} disabled={!canWrite} onChange={(e) => setValue(e.target.value)} />
      <FixedField label="Short name" value={slug} hint="Create a new app to use a different short name." />
    </SettingsForm>
  );
}

const ORIGIN_HELP = "Use a full https address like https://staff.example.com";

function AllowedWebsitesPanel({ appId, origins, canWrite }: { appId: string; origins: string[]; canWrite: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const { pending, run } = useSubmit();
  const typed = value.trim();
  const parsed = parseOrigin(typed);
  const full = origins.length >= MAX_ORIGINS;
  const problem = !typed ? undefined : !parsed ? ORIGIN_HELP : origins.includes(parsed) ? "That website is already on the list." : undefined;

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!parsed || problem) return;
    await run(
      async () => {
        await saveEmbedOrigins({ data: { appId, origins: [...origins, parsed] } });
      },
      "Could not add the website.",
      { success: "Website added", after: () => setValue("") },
    );
  }

  return (
    <>
      <SettingsForm
        title="Allowed websites"
        description="Websites that may show Relay screens inside your own app."
        hint={full ? `You can add up to ${MAX_ORIGINS} websites.` : undefined}
        dirty={typed !== ""}
        pending={pending}
        saveLabel="Add website"
        canWrite={canWrite && !full}
        invalidReason={!typed ? "Enter a website first." : problem}
        onSubmit={add}
      >
        {origins.length ? (
          <EntityList>
            {origins.map((o) => (
              <Entity key={o} right={canWrite ? <RowMenu label={`${o} actions`} actions={[{ label: "Remove website", destructive: true, onSelect: () => setRemoving(o) }]} /> : undefined}>
                <EntityContent fill title={<MiddleTruncate value={o} tail={12} className="font-mono" />} />
              </Entity>
            ))}
          </EntityList>
        ) : (
          <Hint>No websites yet. Screens from Relay can't be shown inside your app until you add one.</Hint>
        )}
        {canWrite && !full ? (
          <TextField
            id="allowed-website" wide
            label="Website"
            type="url"
            inputMode="url"
            placeholder="https://staff.example.com"
            hint="The address of the site, with https and no page after it."
            error={typed && problem ? problem : null}
            value={value}
            maxLength={URL_MAX}
            onChange={(e) => setValue(e.target.value)}
          />
        ) : null}
      </SettingsForm>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => {
          if (!o) setRemoving(null);
        }}
        title={`Remove ${removing ? hostOf(removing) : "this website"}?`}
        description="Relay screens stop showing inside that website right away."
        confirmLabel="Remove website"
        onConfirm={async () => {
          if (removing) await confirmAction(() => saveEmbedOrigins({ data: { appId, origins: origins.filter((o) => o !== removing) } }), "Website removed", () => router.invalidate());
        }}
      />
    </>
  );
}

type DefaultSenders = NonNullable<Awaited<ReturnType<typeof fetchAppDetail>>>["senders"];

const NONE = "none";


function DefaultSendersPanel({ appId, senders, canWrite }: { appId: string; senders: DefaultSenders; canWrite: boolean }) {
  const known = new Set(senders.options.map((o) => o.id));
  // A default whose address can no longer send is shown as None; saving then clears it.
  const only = senders.options.length === 1 ? senders.options[0].id : NONE;
  const savedTransactional = senders.transactionalId && known.has(senders.transactionalId) ? senders.transactionalId : NONE;
  const savedMarketing = senders.marketingId && known.has(senders.marketingId) ? senders.marketingId : NONE;
  const [transactional, setTransactional] = useState(savedTransactional === NONE ? only : savedTransactional);
  const [marketing, setMarketing] = useState(savedMarketing === NONE ? only : savedMarketing);
  const { pending, run } = useSubmit();
  const dirty = transactional !== savedTransactional || marketing !== savedMarketing;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!dirty) return;
    await run(async () => {
      await setAppDefaultSendersFn({
        data: { appId, transactionalId: transactional === NONE ? null : transactional, marketingId: marketing === NONE ? null : marketing },
      });
    }, "Could not save the default senders.", { success: "Default senders saved" });
  }

  const choices: ChoiceOption[] = [{ value: NONE, label: "None" }, ...senders.options.map((o) => ({ value: o.id, label: o.email }))];

  return (
    <SettingsForm
      title="Default senders"
      description="Used when an app sends mail without choosing who it is from. Tracked mail uses the transactional sender."
      dirty={dirty}
      pending={pending}
      saveLabel="Save senders"
      canWrite={canWrite && senders.options.length > 0}
      onSubmit={save}
    >
      {senders.options.length === 0 ? (
        <div className="grid gap-2">
          <Hint>Add a sender address first.</Hint>
          <div>
            <Button variant="outline" render={<Link to="/domains/addresses/new" search={{ appId }} />}>
              Add address
            </Button>
          </div>
        </div>
      ) : (
        <>
          {only !== NONE && savedTransactional === NONE && savedMarketing === NONE ? (
            <Hint size="xs">This app has one sender address, so it is selected for both. Save to keep it.</Hint>
          ) : null}
          <fieldset disabled={!canWrite} className="grid gap-3">
            <ChoiceField id="default-transactional" label="Transactional" hint="Receipts, password resets and other one-to-one mail." value={transactional} onChange={setTransactional} options={choices} />
            <ChoiceField id="default-marketing" label="Marketing" hint="Campaigns and other mail sent to many people." value={marketing} onChange={setMarketing} options={choices} />
          </fieldset>
        </>
      )}
    </SettingsForm>
  );
}

type AudienceHook = Awaited<ReturnType<typeof fetchAudienceHook>>;

function AudiencePanel({
  appId,
  appLabel,
  hook,
  canWrite,
  bindWorkspaceId,
}: {
  appId: string;
  appLabel: string;
  hook: AudienceHook;
  canWrite: boolean;
  bindWorkspaceId: string | null;
}) {
  const router = useRouter();
  const [url, setUrl] = useState(hook?.url ?? "");
  const [enabled, setEnabled] = useState(hook?.enabled ?? true);
  const [secret, setSecret] = useState<string | null>(null);
  const { pending, run } = useSubmit();
  const trimmed = url.trim();
  const urlInvalid = trimmed !== "" && !/^https:\/\/\S+$/i.test(trimmed);
  const dirty = url !== (hook?.url ?? "") || enabled !== (hook?.enabled ?? true);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!dirty || !trimmed || urlInvalid) return;
    await run(async () => {
      const result = await setAudienceHookFn({ data: { appId, url: trimmed, enabled } });
      setSecret(result.secret);
    }, "Could not save the customer source.", { success: "Customer source saved" });
  }

  async function remove() {
    await confirmAction(() => deleteAudienceHookFn({ data: { appId } }), "Customer source removed", () => router.invalidate());
  }

  // The server only generates a secret on first save, so a rotation sends a fresh one and shows it here.
  // url and enabled are required by the save, so they come from a fresh read, not the loader data.
  async function rotate() {
    await confirmAction(
      async () => {
        const current = await fetchAudienceHook({ data: { appId } });
        if (!current?.url) throw new Error("audience not saved");
        const fresh = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
        await setAudienceHookFn({ data: { appId, url: current.url, secret: fresh, enabled: current.enabled } });
        setSecret(fresh);
      },
      "Secret rotated",
      () => router.invalidate(),
    );
  }

  async function connectBinding(binding: (typeof AUDIENCE_BINDINGS)[number]) {
    if (!bindWorkspaceId) return;
    await confirmAction(() => setAudienceBindingFn({ data: { workspaceId: bindWorkspaceId, appId, binding } }), "Customer source connected", () => router.invalidate());
  }

  // Only the platform admin can connect a binding, and only the customer app this app belongs to is offered; an app that matches none is offered all.
  const fits = AUDIENCE_BINDINGS.filter((b) => appLabel.toLowerCase().includes(AUDIENCE_BINDING_NAMES[b].toLowerCase()));
  const offered = fits.length ? fits : AUDIENCE_BINDINGS;
  const editable = canWrite && hook && hook.kind !== "binding";
  // Nothing to offer must be undefined, or the card draws an empty footer for a reader.
  const extraActions =
    hook?.kind !== "binding" && (editable || bindWorkspaceId) ? (
      <>
        {editable ? (
          <ConfirmDialog
            trigger="Remove audience"
            title={`Remove the customer source${hook?.url ? ` for ${hostOf(hook.url)}` : ""}?`}
            description="Campaigns that use it can't reach their audience until you connect one again."
            confirmLabel="Remove audience"
            onConfirm={remove}
          />
        ) : null}
        {editable && hook?.kind === "https" ? (
          <ConfirmDialog
            trigger="Rotate secret"
            title={`Rotate the secret for ${hostOf(hook.url ?? "")}?`}
            description="The current secret stops working right away. The new secret is shown once, so update your server with it."
            confirmLabel="Rotate secret"
            onConfirm={rotate}
          />
        ) : null}
        {bindWorkspaceId
          ? offered.map((binding) => (
              <ConfirmDialog
                key={binding}
                trigger={`Connect ${AUDIENCE_BINDING_NAMES[binding]}`}
                title="Connect this audience?"
                description="Campaigns in this app will reach the connected app's customers. This replaces any Audience URL."
                confirmLabel="Connect audience"
                destructive={false}
                onConfirm={() => connectBinding(binding)}
              />
            ))
          : null}
      </>
    ) : undefined;

  return (
    <SettingsForm
      title="Customer source"
      description="Relay calls this URL for the people a campaign reaches. Campaigns pick it under Audience."
      dirty={dirty}
      pending={pending}
      saveLabel="Save audience"
      canWrite={canWrite && hook?.kind !== "binding"}
      invalidReason={!trimmed ? "Enter the audience URL first." : urlInvalid ? "Use a public https:// URL." : undefined}
      onSubmit={save}
      extraActions={extraActions}
    >
      {hook?.kind === "binding" ? (
        <p className="text-sm">Connected by Relay</p>
      ) : (
        <>
          <TextInput
            label="Audience URL"
            id="audience-url"
            type="url"
            isRequired
            placeholder="https://example.com/relay/audience"
            status={urlInvalid ? { type: "error" } : undefined}
            value={url}
            isDisabled={!canWrite}
            onChange={(next) => setUrl(next)}
          />
          <Switch label="Enabled" value={enabled} onChange={setEnabled} isDisabled={!canWrite} />
          {secret ? <SecretOnce secret={secret} label="Your customer source secret" onDone={() => setSecret(null)} /> : null}
        </>
      )}
    </SettingsForm>
  );
}
