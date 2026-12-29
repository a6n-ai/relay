import { Description, DescriptionList } from "../../components/kit/description";
import { CreateDialog } from "../../components/kit/create-dialog";
import { EmptyState } from "../../components/kit/empty-state";
import { Entity, EntityContent } from "../../components/kit/entity";
import { TextWithCopyButton } from "../../components/kit/copy-text";
import { Badge } from "../../components/kit/badge";
import { appName } from "../../shared/scope";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { KeyRoundIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { ConnectSection } from "../../components/apps/connect-section";
import { loadApp } from "../../components/apps/load-app";
import { FormActions, FormBody, FormPanel } from "../../components/form/form-parts";
import { RenameForm } from "../../components/form/rename-form";
import { NameField } from "../../components/form/text-field";
import { formatDate, formatWhen } from "../../components/lib/format-date";
import { confirmAction } from "../../components/lib/run-action";
import { useCan } from "../../components/lib/use-can";
import { useSubmit } from "../../components/lib/use-submit";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { EntitySection } from "../../components/page/entity-section";
import { PersonalMailboxes } from "../../components/mailboxes/personal-mailboxes";
import { PageDenied } from "../../components/page/page-denied";
import { FormSkeleton } from "../../components/page/page-skeleton";
import { CellWhen } from "../../components/page/resource-table";
import { RowMenu } from "../../components/page/row-menu";
import { SecretOnce } from "../../components/page/secret-once";
import { PageHeader } from "../../components/shell/page-header";
import { createKeyFn, deleteKeyFn, renameKeyFn, revokeKeyFn } from "../../console/apps.fns";
import { KEY_NAME_MAX } from "../../shared/limits";

export const Route = createFileRoute("/_app/apps_/$appId")({
  pendingComponent: AppPending,
  loader: ({ params }) => loadApp(params.appId),
  component: AppPage,
});

const when = (at: number) => <CellWhen when={formatDate(at)} text={formatWhen(at)} />;

// The app's own name and tab while it loads, so the heading does not change under the reader.
function AppPending() {
  const { appId } = Route.useParams();
  const { shell } = Route.useRouteContext();
  return <FormSkeleton description="Details and API keys for this app." crumbs={[{ label: "Apps", to: "/apps" }, { label: appName(shell.apps, appId, "App") }]} fields={4} />;
}

function AppPage() {
  const data = Route.useLoaderData();
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const canWrite = useCan({ tenant: ["write"] });
  const [keyOpen, setKeyOpen] = useState(false);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  if (!data) {
    return <PageDenied crumbs={[{ label: "Apps", to: "/apps" }, { label: "App" }]} />;
  }
  const { app, keys, hook, standing, mailboxes } = data;
  const editable = canWrite && !app.archivedAt;
  const revoking = keys.find((k) => k.id === revokeId);
  const renaming = keys.find((k) => k.id === renameId);
  const deleting = keys.find((k) => k.id === deleteId);

  async function revoke(id: string) {
    await confirmAction(() => revokeKeyFn({ data: { id } }), "Key revoked", () => router.invalidate());
  }

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Apps", to: "/apps" }, { label: app.name }]}
        description="Details and API keys for this app."
        badge={app.archivedAt ? <Badge variant="outline">Archived</Badge> : undefined}
        actions={
          editable ? (
            <CreateDialog trigger="Create key" title="New API key" open={keyOpen} onOpenChange={setKeyOpen}>
              {(done, lock) => <NewKeyForm appId={app.id} first={keys.length === 0} done={done} lock={lock} />}
            </CreateDialog>
          ) : undefined
        }
      />
      <FormPanel className="gap-8">
        <DescriptionList columns={2}>
          <Description title="Short name" content={<TextWithCopyButton textToCopy={app.slug} textLabel="short name" className="font-mono" />} />
          <Description title="App ID" content={<TextWithCopyButton textToCopy={app.id} textLabel="app ID" className="font-mono" />} />
          <Description title="Status" content={<Badge variant={app.archivedAt ? "outline" : "secondary"}>{app.archivedAt ? "Archived" : "Active"}</Badge>} />
          <Description title="Addresses" content={standing ? standing.addresses.length : null} />
        </DescriptionList>
        <EntitySection
          title="API keys"
          description="Keys let this app send through Relay."
          empty={<EmptyState icon={KeyRoundIcon} title="No keys yet" description="Create a key to start sending from this app." />}
        >
          {keys.map((k) => (
            <Entity
              key={k.id}
              right={
                <>
                  <Badge variant={k.enabled ? "secondary" : "outline"}>{k.enabled ? "Active" : "Revoked"}</Badge>
                  {editable ? (
                    <RowMenu
                      label={`${k.name ?? "Unnamed key"} actions`}
                      actions={[
                        { label: "Rename key", onSelect: () => setRenameId(k.id) },
                        { label: "Revoke key", destructive: true, hidden: !k.enabled, onSelect: () => setRevokeId(k.id) },
                        { label: "Delete key", destructive: true, onSelect: () => setDeleteId(k.id) },
                      ]}
                    />
                  ) : null}
                </>
              }
            >
              <EntityContent
                fill
                title={k.name ?? "Unnamed"}
                description={
                  <span className="flex flex-wrap gap-x-3">
                    {k.start ? <span className="font-mono">{k.start}…</span> : null}
                    <span>Created {when(k.createdAt)}</span>
                    <span>{k.lastRequest ? <>Last used {when(k.lastRequest)}</> : "Never used"}</span>
                  </span>
                }
              />
            </Entity>
          ))}
        </EntitySection>
        <ConnectSection
          appId={app.id}
          hook={hook}
          lastRequest={keys.reduce<number | null>((last, k) => (k.lastRequest && k.lastRequest > (last ?? 0) ? k.lastRequest : last), null)}
          sameAccount={shell.platformAdmin || hook?.kind === "binding"}
        />
        <PersonalMailboxes mailboxes={mailboxes} title="Personal mailboxes" description="Members who were given a mailbox on this app. Rename, close or remove them here." />
      </FormPanel>
      <CreateDialog
        title="Rename key"
        open={renaming !== undefined}
        onOpenChange={(o) => {
          if (!o) setRenameId(null);
        }}
      >
        {(done) => (renaming ? <RenameForm key={renaming.id} id="key-rename" noun="Key" maxLength={KEY_NAME_MAX} initial={renaming.name ?? ""} hint="Only the name changes. The key itself keeps working." save={(name) => renameKeyFn({ data: { id: renaming.id, name } })} done={done} /> : null)}
      </CreateDialog>
      <ConfirmDialog
        open={revokeId !== null}
        onOpenChange={(o) => {
          if (!o) setRevokeId(null);
        }}
        title={revoking ? `Revoke ${revoking.name ?? "this key"}${revoking.start ? ` (${revoking.start}…)` : ""}?` : "Revoke this key?"}
        description="Requests that use this key stop working right away."
        confirmLabel="Revoke key"
        onConfirm={async () => {
          if (revokeId) await revoke(revokeId);
        }}
      />
      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(o) => {
          if (!o) setDeleteId(null);
        }}
        title={deleting ? `Delete ${deleting.name ?? "this key"}${deleting.start ? ` (${deleting.start}…)` : ""}?` : "Delete this key?"}
        description={deleting?.enabled ? "Requests that use this key stop working right away. You can't restore it or use it again. Messages it sent stay." : "The key leaves this list for good. You can't restore it or use it again. Messages it sent stay."}
        confirmLabel="Delete key"
        onConfirm={async () => {
          if (!deleteId) return;
          await confirmAction(() => deleteKeyFn({ data: { id: deleteId } }), "Key deleted", () => router.invalidate());
        }}
      />
    </>
  );
}

function NewKeyForm({ appId, first, done, lock }: { appId: string; first: boolean; done: () => void; lock: (locked: boolean) => void }) {
  const [name, setName] = useState(first ? "Production" : "");
  const [created, setCreated] = useState<string | null>(null);
  const { pending, run } = useSubmit();

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      const key = await createKeyFn({ data: { appId, name } });
      setCreated(key.secret);
      lock(true);
    }, "Could not create the key.", { success: "Key created" });
  }

  if (created) return <SecretOnce secret={created} label="Your new API key" onDone={done} />;

  return (
    <FormBody onSubmit={submit}>
      <NameField
        id="key-name"
        maxLength={KEY_NAME_MAX}
        hint="Production, Staging or the service that uses it."
        autoFocus
        placeholder="Production"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <FormActions cancel submitLabel="Create key" pending={pending} pendingLabel="Creating…" disabled={!name.trim()} disabledReason="Enter a name first." />
    </FormBody>
  );
}
