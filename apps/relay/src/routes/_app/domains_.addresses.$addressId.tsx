import { Button } from "@foundry/ui/admin/button";
import { showError, toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { UsersIcon } from "lucide-react";
import { type FormEvent, type RefObject, useRef, useState } from "react";
import { confirmAction } from "../../components/lib/run-action";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { CreateDialog } from "@foundry/ui/admin/create-dialog";
import { PageDenied } from "../../components/page/page-denied";
import { Description, DescriptionList } from "@foundry/ui/admin/description";
import { Entity, EntityContent } from "@foundry/ui/admin/entity";
import { TextWithCopyButton } from "@foundry/ui/admin/text-with-copy-button";
import { EntitySection } from "../../components/page/entity-section";
import { RowMenu } from "../../components/page/row-menu";
import { StatusBadge } from "../../components/page/status-badge";
import { useCan } from "../../components/lib/use-can";
import { ChoiceField } from "../../components/form/choice-field";
import { EmptyChoice } from "../../components/form/empty-choice";
import { useFieldErrors } from "../../components/form/field";
import { NameField, TextField } from "../../components/form/text-field";
import { DangerCard } from "../../components/page/danger-card";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { SettingsForm } from "../../components/page/settings-card";
import { MoveAddressCard } from "../../components/domains/move-address-card";
import { PageHeader } from "../../components/shell/page-header";
import { fetchApps } from "../../console/apps.fns";
import { fetchAddresses, fetchDomainChoices, removeAddressFn, updateAddressFn } from "../../console/domains.fns";
import { addGrantFn, fetchAddressAccess, removeGrantFn } from "../../console/grants.fns";
import { FormBody, FormActions, FormPanel } from "../../components/form/form-parts";
import { KIND_LABEL, KINDS } from "../../components/lib/address-kinds";
import { EMAIL_MAX } from "../../shared/limits";
import { emailSchema } from "../../shared/schemas";
import { useSubmit } from "../../components/lib/use-submit";
import type { Crumb } from "../../components/shell/page-header";

export const Route = createFileRoute("/_app/domains_/addresses/$addressId")({
  loader: async ({ params }) => {
    const [domains, addresses, apps] = await Promise.all([fetchDomainChoices(), fetchAddresses(), fetchApps()]);
    if (!domains || !addresses) return null;
    const address = addresses.find((a) => a.id === params.addressId);
    if (!address) return { address: null, access: null, apps: [], domain: null };
    const access = address.kind === "sender" ? null : await fetchAddressAccess({ data: { addressId: address.id } });
    const domain = domains.find((d) => d.domain === address.email.split("@")[1]) ?? null;
    return { address, access, apps: apps ?? [], domain };
  },
  pendingComponent: () => <ListSkeleton description="Settings for this address." crumbs={[{ label: "Domains", to: "/domains" }, { label: "Address" }]} columns={2} />,
  component: AddressPage,
});

type Address = NonNullable<NonNullable<ReturnType<typeof Route.useLoaderData>>["address"]>;

function AddressPage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const navigate = useNavigate();
  const canWrite = useCan({ sending: ["write"] });
  const canManage = useCan({ mailbox: ["manage"] });
  const [adding, setAdding] = useState(false);
  const leaving = useRef(false);
  const [removing, setRemoving] = useState<{ id: string; label: string } | null>(null);
  const crumbs: Crumb[] = [{ label: "Domains", to: "/domains" }, { label: "Address" }];
  if (!data || (!canWrite && !canManage)) {
    return <PageDenied crumbs={crumbs} />;
  }
  if (!data.address) {
    return <PageDenied crumbs={crumbs} reason="not-found" />;
  }
  const { address, access, apps, domain } = data;
  const ofDomain: Crumb[] = domain
    ? [
        { label: domain.domain, to: "/domains/$domainId", params: { domainId: domain.id } },
        { label: "Addresses", to: "/domains/$domainId", params: { domainId: domain.id }, search: { tab: "addresses" } },
      ]
    : [];
  const appLabel = apps.find((a) => a.id === address.appId)?.name ?? address.appName;
  const kindHint = KINDS.find((k) => k.value === address.kind)?.hint ?? "";

  async function removeAccess(grantId: string) {
    await confirmAction(() => removeGrantFn({ data: { id: grantId } }), "Access removed", () => router.invalidate());
  }

  async function removeAddress() {
    await removeAddressFn({ data: { id: address.id } });
    leaving.current = true;
    toast.success("Address removed", { description: address.email });
    if (domain) await navigate({ to: "/domains/$domainId", params: { domainId: domain.id }, search: { tab: "addresses" } });
    else await navigate({ to: "/domains", search: { q: undefined, status: undefined } });
  }

  const granted = new Set((access?.grants ?? []).map((g) => `${g.kind}:${g.targetId}`));
  const options = [
    ...(access?.teams ?? []).map((t) => ({ value: `team:${t.id}`, label: t.label, badge: "Team" })),
    ...(access?.members ?? []).map((m) => ({ value: `member:${m.id}`, label: m.label })),
  ].filter((o) => !granted.has(o.value));

  return (
    <>
      <PageHeader crumbs={[{ label: "Domains", to: "/domains" }, ...ofDomain, { label: address.email }]} description="Settings for this address." />
      <FormPanel>
        <DescriptionList columns={2}>
          <Description title="Address" content={<TextWithCopyButton textToCopy={address.email} textLabel="address" className="font-mono" />} />
          <Description title="Domain status" content={domain ? <StatusBadge status={domain.status} /> : null} />
          <Description title="App" content={<Fact value={appLabel} note={address.kind === "personal" ? "A personal mailbox stays in its app." : undefined} />} />
          <Description title="Mail kind" content={<Fact value={KIND_LABEL[address.kind] ?? address.kind} note={`${kindHint} Remove the address and add it again to change it.`.trim()} />} />
        </DescriptionList>
        <AddressDetailsCard key={address.id} address={address} canWrite={canWrite} bypass={leaving} />
        <MoveAddressCard key={address.appId} address={address} apps={apps} canWrite={canWrite} />
        {access ? (
          <EntitySection
            title="Access"
            description="Owners and admins can read this address. Share it with a member or team."
            action={canManage ? <Button variant="outline" onClick={() => setAdding(true)}>Add access</Button> : null}
            empty={<EmptyState icon={UsersIcon} title="No one has been given access" description="Share this address with a member or team." />}
          >
            {access.grants.map((g) => (
              <Entity
                key={g.id}
                right={canManage ? <RowMenu label={`${g.label} actions`} actions={[{ label: "Remove access", destructive: true, onSelect: () => setRemoving({ id: g.id, label: g.label }) }]} /> : undefined}
              >
                <EntityContent fill title={g.label} description={g.kind === "team" ? "Team" : "Member"} />
              </Entity>
            ))}
          </EntitySection>
        ) : null}
        {canWrite ? (
          <DangerCard
            title="Remove this address"
            description="Mail to it stops arriving, people lose access to it, and apps can no longer send from it."
            buttonLabel="Remove address"
            confirmTitle={`Remove ${address.email}?`}
            typed={address.email}
            onConfirm={removeAddress}
          />
        ) : null}
      </FormPanel>
      <CreateDialog title="Add access" open={adding} onOpenChange={setAdding}>
        {(done) => <NewGrantForm addressId={address.id} options={options} done={done} />}
      </CreateDialog>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove access for ${removing?.label ?? "this person or team"}?`}
        description={`${removing?.label ?? "They"} can no longer read mail sent to ${address.email}.`}
        confirmLabel="Remove access"
        onConfirm={async () => {
          if (removing) await removeAccess(removing.id);
        }}
      />
    </>
  );
}

function AddressDetailsCard({ address, canWrite, bypass }: { address: Address; canWrite: boolean; bypass: RefObject<boolean> }) {
  const [name, setName] = useState(address.displayName ?? "");
  const [replyTo, setReplyTo] = useState(address.replyTo ?? "");
  const [replyError, setReplyError] = useState<string | null>(null);
  const { pending, run } = useSubmit();
  const dirty = name.trim() !== (address.displayName ?? "") || replyTo.trim() !== (address.replyTo ?? "");

  async function save(event: FormEvent) {
    event.preventDefault();
    const reply = replyTo.trim();
    if (reply && !emailSchema.safeParse(reply).success) {
      setReplyError("Enter a valid email address or leave it blank.");
      showError("Enter a valid email address or leave it blank.");
      return;
    }
    await run(async () => {
      await updateAddressFn({ data: { id: address.id, displayName: name.trim() || null, replyTo: reply || null } });
    }, "Could not update the address.", { success: "Address updated", description: address.email });
  }

  return (
    <SettingsForm
      title="General"
      hint="Name and reply-to are optional."
      dirty={dirty}
      pending={pending}
      saveLabel="Save address"
      canWrite={canWrite}
      bypass={bypass}
      onSubmit={save}
    >
      <NameField required={false} id="edit-address-name" hint="Shown to recipients as the sender name." value={name} disabled={!canWrite} onChange={(e) => setName(e.target.value)} />
      <TextField
        id="edit-address-reply-to"
        label="Reply-To"
        type="email"
        maxLength={EMAIL_MAX}
        value={replyTo}
        error={replyError}
        disabled={!canWrite}
        onClearError={() => setReplyError(null)}
        onChange={(e) => setReplyTo(e.target.value)}
      />
    </SettingsForm>
  );
}

function Fact({ value, note }: { value: string; note?: string }) {
  return (
    <>
      {value}
      {note ? <span className="block text-muted-foreground">{note}</span> : null}
    </>
  );
}

function NewGrantForm({
  addressId,
  options,
  done,
}: {
  addressId: string;
  options: { value: string; label: string; badge?: string }[];
  done: () => void;
}) {
  const [choice, setChoice] = useState(options.length === 1 ? options[0]!.value : "");
  const fe = useFieldErrors<"who">();
  const { pending, run } = useSubmit();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!choice) {
      fe.set({ who: "Choose a person or team." });
      return;
    }
    const [kind, targetId] = choice.split(":");
    await run(async () => {
      await addGrantFn({ data: { addressId, ...(kind === "team" ? { teamId: targetId } : { memberId: targetId }) } });
    }, "Could not add access.", { success: "Access added", after: done });
  }

  if (options.length === 0) {
    return (
      <EmptyChoice
        id="grant-who"
        label="Member or team"
        message="Everyone in this workspace already has access."
        link={{ to: "/settings/members", search: { new: 1 } }}
        linkLabel="Invite a member"
        onNavigate={done}
      />
    );
  }

  return (
    <FormBody onSubmit={submit}>
      <ChoiceField id="grant-who" label="Member or team" value={choice} onChange={setChoice} options={options} people autoFocus error={fe.errors.who} onClearError={() => fe.clear("who")} />
      <FormActions cancel submitLabel="Add access" pending={pending} pendingLabel="Adding access…" />
    </FormBody>
  );
}
