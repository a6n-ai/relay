import { Badge } from "../../components/kit/badge";
import { useIsMobile } from "@foundry/ui/use-mobile";
import { confirmAction } from "../../components/lib/run-action";
import { NameField, TextField } from "../../components/form/text-field";
import { Button } from "../../components/kit/button";
import { createFileRoute, Link, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { UsersIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Description, DescriptionList } from "../../components/kit/description";
import { MiddleTruncate } from "@foundry/ui/admin/middle-truncate";
import { ConsentFields } from "../../components/segments/consent-fields";
import { CONSENT_LABEL, consentHint } from "../../components/segments/consent-labels";
import { FixedField } from "../../components/form/fixed-field";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { CreateDialog } from "../../components/kit/create-dialog";
import { PageDenied } from "../../components/page/page-denied";
import { CellWhen, ResourceTable } from "../../components/page/resource-table";
import { StatusBadge } from "../../components/page/status-badge";
import { useCan } from "../../components/lib/use-can";
import { LoadMore } from "../../components/page/load-more";
import { EmptyState } from "../../components/kit/empty-state";
import { RowMenu } from "../../components/page/row-menu";
import { SearchInput } from "../../components/kit/toolbar";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { PageHeader } from "../../components/shell/page-header";
import { formatDate, formatWhen } from "../../components/lib/format-date";
import {
  addMemberFn,
  deleteSegmentFn,
  fetchSegmentMembers,
  fetchSegments,
  fetchSegmentApp,
  removeMemberFn,
  updateSegmentFn,
} from "../../console/segments.fns";
import { FormBody, FormActions } from "../../components/form/form-parts";
import { type ConsentSource } from "../../shared/views";
import { str } from "../../components/lib/route-search";
import { appName } from "../../shared/scope";
import { useSubmit } from "../../components/lib/use-submit";
import { emailSchema, typedPhoneSchema } from "../../shared/schemas";
import { AgreedField } from "../../components/contacts/agreed-field";
import { contactName, PHONE_ERROR, PHONE_HINT } from "../../components/contacts/contact-form";
import type { Crumb } from "../../components/shell/page-header";
import { showError } from "../../components/kit/toast";

type ListSearch = { appId?: string; cursor?: string; q?: string };

export const Route = createFileRoute("/_app/segments_/$segmentId")({
  validateSearch: (search: Record<string, unknown>): ListSearch => ({
    appId: str(search.appId),
    cursor: str(search.cursor),
    q: str(search.q),
  }),
  loaderDeps: ({ search }) => ({ appId: search.appId, cursor: search.cursor }),
  loader: async ({ deps, params }) => {
    if (!deps.appId) {
      const appId = await fetchSegmentApp({ data: { segmentId: params.segmentId } });
      if (typeof appId === "string") throw redirect({ to: "/segments/$segmentId", params, search: { appId } });
    }
    const segments = deps.appId ? await fetchSegments({ data: { appId: deps.appId } }) : [];
    const members = await fetchSegmentMembers({ data: { segmentId: params.segmentId, cursor: deps.cursor } });
    if (!segments || !members) return null;
    if ("missing" in members) return { missing: true as const };
    return { segment: "missing" in segments ? undefined : segments.find((l) => l.id === params.segmentId), members };
  },
  pendingComponent: () => <ListSkeleton crumbs={[{ label: "Segments", to: "/segments" }, { label: "Segment" }]} columns={5} toolbar />,
  component: SegmentDetailPage,
});

function SegmentDetailPage() {
  const page = Route.useLoaderData();
  const search = Route.useSearch();
  const { segmentId } = Route.useParams();
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const navigate = useNavigate();
  const canWrite = useCan({ segment: ["write"] });
  const canImport = useCan({ segment: ["import"] });
  const isMobile = useIsMobile();
  const [query, setQuery] = useUrlFilter("q");
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const segmentsCrumb: Crumb = { label: "Segments", to: "/segments", search: { appId: search.appId } };
  if (!page) {
    return <PageDenied crumbs={[segmentsCrumb, { label: "Segment" }]} />;
  }
  if ("missing" in page || !page.segment) {
    return <PageDenied crumbs={[segmentsCrumb, { label: "Segment" }]} reason="not-found" label="Segment not found" />;
  }
  const { segment, members } = page;
  const appLabel = appName(shell.apps, search.appId, "This segment's app");
  async function remove(memberId: string) {
    await confirmAction(() => removeMemberFn({ data: { segmentId, memberId } }), "Contact removed", () => router.invalidate());
  }
  async function deleteSegment() {
    await confirmAction(() => deleteSegmentFn({ data: { id: segmentId } }), "Segment deleted", () => navigate({ to: "/segments", search: { appId: segment.appId } }));
  }
  const q = query.trim().toLowerCase();
  const shown = q
    ? members.rows.filter((m) => `${m.email ?? ""} ${m.phone ?? ""} ${m.firstName ?? ""} ${m.lastName ?? ""}`.toLowerCase().includes(q))
    : members.rows;
  const empty = (
    <EmptyState
      icon={UsersIcon}
      title={q ? "No contacts match" : "No contacts yet"}
      description={q ? "Try a different email or name." : "Add contacts one at a time or import a CSV."}
      action={
        !q && (canWrite || canImport) ? (
          <div className="flex gap-2">
            {canImport ? (
              <Button variant="outline" render={<Link to="/segments/$segmentId/import" params={{ segmentId }} search={{ appId: search.appId }} />}>
                Import contacts
              </Button>
            ) : null}
            {canWrite ? (
              <Button variant="outline" onClick={() => setAdding(true)}>
                Add contact
              </Button>
            ) : null}
          </div>
        ) : undefined
      }
    />
  );
  return (
    <>
      <PageHeader description="The people in this segment." crumbs={[segmentsCrumb, { label: segment.name }]} actions={<>
        {/* The kit's action row does not wrap, so a phone needs this one to. */}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canImport ? (
            <Button variant="outline" className="max-md:hidden" render={<a href={`/segments/${segmentId}/export`} download />}>
              Export CSV
            </Button>
          ) : null}
          {canImport ? (
            <Button variant="outline" className="max-md:hidden" render={<Link to="/segments/$segmentId/import" params={{ segmentId }} search={{ appId: search.appId }} />}>
              Import contacts
            </Button>
          ) : null}
          {canWrite ? (
            <Button onClick={() => setAdding(true)}>
              Add contact
            </Button>
          ) : null}
          {canWrite || (canImport && isMobile) ? (
            <RowMenu
              label="Segment actions"
              actions={[
                // On a phone the two file buttons move in here, so the toolbar stays on two rows.
                { label: "Export CSV", hidden: !(canImport && isMobile), onSelect: () => window.location.assign(`/segments/${segmentId}/export`) },
                { label: "Import contacts", hidden: !(canImport && isMobile), onSelect: () => void navigate({ to: "/segments/$segmentId/import", params: { segmentId }, search: { appId: search.appId } }) },
                { label: "Edit segment", hidden: !canWrite, onSelect: () => setEditing(true) },
                { label: "Delete", hidden: !canWrite, destructive: true, onSelect: () => setDeleting(true) },
              ]}
            />
          ) : null}
        </div>
      </>} />
      <DescriptionList columns={2} className="px-4 pb-2">
        <Description title="Contacts" content={`${segment.members} · ${segment.emailMembers} agreed to email · ${segment.whatsappMembers} to WhatsApp`} />
        <Description title="Consent" content={CONSENT_LABEL[segment.consentSource]} />
        <Description title="App" content={appLabel} />
        <Description title="Note" content={segment.consentNote} />
      </DescriptionList>
      <Toolbar search={<SearchInput value={query} onChange={setQuery} placeholder="Search contacts" />} />
      {canWrite ? (
        <CreateDialog title="Add contact" open={adding} onOpenChange={setAdding}>
          {(done) => <AddContactForm segmentId={segmentId} consent={segment.consentSource} done={done} />}
        </CreateDialog>
      ) : null}
      <CreateDialog title="Edit segment" open={editing} onOpenChange={setEditing}>
        {(done) => <EditSegmentForm segment={segment} appName={appLabel} done={done} />}
      </CreateDialog>
      <ConfirmDialog
        title={`Delete ${segment.name}?`}
        description={`${segment.members} ${segment.members === 1 ? "contact" : "contacts"} will be removed from it. Campaigns that use this segment will no longer send to it.`}
        confirmLabel="Delete segment"
        open={deleting}
        onOpenChange={setDeleting}
        onConfirm={deleteSegment}
      />
      <ConfirmDialog
        title={removing ? `Remove ${removing.name}?` : "Remove this contact?"}
        description="They leave this segment. Mail to them is not affected."
        confirmLabel="Remove contact"
        open={removing !== null}
        onOpenChange={(o) => {
          if (!o) setRemoving(null);
        }}
        onConfirm={async () => {
          if (removing) await remove(removing.id);
        }}
      />
      <ResourceTable
        columns={[
          {
            header: "Contact",
            cell: (m) => (
              <span className="flex w-36 sm:w-auto sm:max-w-64">
                {m.email ? <MiddleTruncate value={m.email} tail={8} /> : m.phone}
              </span>
            ),
          },
          { header: "Name", secondary: true, cell: (m) => [m.firstName, m.lastName].filter(Boolean).join(" ") || "—" },
          { header: "WhatsApp", secondary: true, cell: (m) => (m.whatsappConsentAt ? "Agreed" : "—") },
          { header: "Added", sort: (m) => Number(new Date(m.createdAt)), secondary: true, cell: (m) => <CellWhen when={formatDate(m.createdAt)} text={formatWhen(m.createdAt)} /> },
          {
            header: "Email status",
            cell: (m) =>
              m.state && (m.consentAt || m.state === "suppressed") ? (
                <div className="flex flex-wrap gap-1">
                  <StatusBadge status={m.state} />
                  {m.optedOut.map((domain) => (
                    <Badge key={domain} variant="outline">
                      Opted out: {domain}
                    </Badge>
                  ))}
                </div>
              ) : (
                "—"
              ),
          },
        ]}
        rows={shown}
        rowKey={(m) => m.id}
        rowLabel={contactName}
        rowHref={(m) => ({ to: "/audience/$contactId", params: { contactId: m.contactId } })}
        menu={
          canWrite
            ? (m) => [
                { label: "Remove contact", destructive: true, onSelect: () => setRemoving({ id: m.id, name: contactName(m) }) },
              ]
            : undefined
        }
        empty={empty}
      />
      <LoadMore
        empty={!shown?.length}
        hasMore={!!members.nextCursor}
        to="/segments/$segmentId"
        params={{ segmentId }}
        search={{ appId: search.appId, q: search.q, cursor: members.nextCursor }}
        resetTo={search.cursor ? "/segments/$segmentId" : undefined}
        resetSearch={{ appId: search.appId, q: search.q }}
      />
    </>
  );
}

function EditSegmentForm({
  segment,
  appName,
  done,
}: {
  segment: { id: string; name: string; consentSource: ConsentSource; consentNote: string | null };
  appName: string;
  done: () => void;
}) {
  const [name, setName] = useState(segment.name);
  const [consent, setConsent] = useState(segment.consentSource);
  const [note, setNote] = useState(segment.consentNote ?? "");
  const { pending, run } = useSubmit();
  const dirty = name !== segment.name || consent !== segment.consentSource || note.trim() !== (segment.consentNote ?? "");
  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      // An empty note clears it: the server keeps the old note only when consentNote is omitted.
      await updateSegmentFn({ data: { id: segment.id, patch: { name, consentSource: consent, consentNote: note.trim() } } });
    }, "Could not update this segment.", { success: "Segment updated", after: done });
  }
  return (
    <FormBody onSubmit={submit}>
      <FixedField label="App" value={appName} hint="Create a new segment in the other app instead." />
      <NameField id="segment-rename" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
      <ConsentFields idPrefix="segment-edit" consent={consent} onConsent={setConsent} note={note} onNote={setNote} />
      <FormActions
        cancel
        submitLabel="Save segment"
        pending={pending}
        pendingLabel="Saving…"
        disabled={!dirty || !name.trim()}
        disabledReason={name.trim() ? "Change something to save." : "Enter a name first."}
      />
    </FormBody>
  );
}

function AddContactForm({ segmentId, consent, done }: { segmentId: string; consent: ConsentSource; done: () => void }) {
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [named, setNamed] = useState(false);
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const hasPhone = phone.trim() !== "";
  const blocker = !email.trim() && !hasPhone ? "Enter an email or a phone number first." : !email.trim() && !whatsapp ? "Tick that they agreed to WhatsApp messages." : null;
  const { pending, run } = useSubmit();
  async function submit(event: FormEvent) {
    event.preventDefault();
    const badEmail = email.trim() !== "" && !emailSchema.safeParse(email).success;
    const badPhone = hasPhone && !typedPhoneSchema.safeParse(phone).success;
    setEmailError(badEmail ? "Enter a valid email address." : null);
    setPhoneError(badPhone ? PHONE_ERROR : null);
    if (badEmail || badPhone) {
      showError(badEmail ? "Enter a valid email address." : PHONE_ERROR);
      return;
    }
    await run(async () => {
      await addMemberFn({
        data: {
          segmentId,
          member: { email: email.trim() || undefined, phone: phone.trim() || undefined, firstName: firstName.trim() || undefined, lastName: lastName.trim() || undefined },
          whatsappAgreed: hasPhone && whatsapp,
        },
      });
    }, "Could not add this contact.", { success: "Contact added", after: done });
  }
  return (
    <FormBody onSubmit={submit}>
      <TextField
        id="contact-email"
        label="Email"
        hint={consentHint(consent)}
        type="email"
        autoFocus
        value={email}
        error={emailError}
        onClearError={() => setEmailError(null)}
        onChange={(e) => setEmail(e.target.value)}
      />
      <TextField
        id="contact-phone"
        label="Phone"
        hint={PHONE_HINT}
        type="tel"
        value={phone}
        error={phoneError}
        onClearError={() => setPhoneError(null)}
        onChange={(e) => setPhone(e.target.value)}
      />
      {hasPhone ? <AgreedField checked={whatsapp} onChange={setWhatsapp} label="They agreed to WhatsApp messages" /> : null}
      {named ? (
        <div className="grid grid-cols-2 gap-3">
          <TextField id="contact-first" label="First name (optional)" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          <TextField id="contact-last" label="Last name (optional)" value={lastName} onChange={(e) => setLastName(e.target.value)} />
        </div>
      ) : (
        <div>
          <Button type="button" variant="link" className="px-0" onClick={() => setNamed(true)}>
            Add a name
          </Button>
        </div>
      )}
      <FormActions cancel submitLabel="Add contact" pending={pending} pendingLabel="Adding…" disabled={blocker !== null} disabledReason={blocker ?? undefined} />
    </FormBody>
  );
}
