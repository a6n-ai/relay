import { showError, toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { type FormEvent, type RefObject, useRef, useState } from "react";
import { AccessSection } from "../../components/page/access-section";
import { PageDenied } from "../../components/page/page-denied";
import { Description, DescriptionList } from "@foundry/ui/admin/description";
import { TextWithCopyButton } from "@foundry/ui/admin/text-with-copy-button";
import { StatusBadge } from "../../components/page/status-badge";
import { useCan } from "../../components/lib/use-can";
import { NameField, TextField } from "../../components/form/text-field";
import { DangerCard } from "../../components/page/danger-card";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { SettingsForm } from "../../components/page/settings-card";
import { MoveAddressCard } from "../../components/domains/move-address-card";
import { PageHeader } from "../../components/shell/page-header";
import { fetchApps } from "../../console/apps.fns";
import { fetchAddresses, fetchDomainChoices, removeAddressFn, updateAddressFn } from "../../console/domains.fns";
import { addGrantFn, fetchAddressAccess, removeGrantFn } from "../../console/grants.fns";
import { FormPanel } from "../../components/form/form-parts";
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
  const navigate = useNavigate();
  const canWrite = useCan({ sending: ["write"] });
  const canManage = useCan({ mailbox: ["manage"] });
  const leaving = useRef(false);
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

  async function removeAddress() {
    await removeAddressFn({ data: { id: address.id } });
    leaving.current = true;
    toast.success("Address removed", { description: address.email });
    if (domain) await navigate({ to: "/domains/$domainId", params: { domainId: domain.id }, search: { tab: "addresses" } });
    else await navigate({ to: "/domains", search: { q: undefined, status: undefined } });
  }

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
          <AccessSection
            access={access}
            canManage={canManage}
            description="Owners and admins can read this address. Share it with a member or team."
            emptyDescription="Share this address with a member or team."
            removeNote={(label) => `${label} can no longer read mail sent to ${address.email}.`}
            onAdd={(grantee) => addGrantFn({ data: { addressId: address.id, ...grantee } })}
            onRemove={(id) => removeGrantFn({ data: { id } })}
          />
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
