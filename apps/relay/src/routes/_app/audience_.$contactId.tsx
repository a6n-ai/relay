import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { CreateDialog } from "@foundry/ui/admin/create-dialog";
import { Description, DescriptionList } from "@foundry/ui/admin/description";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { Entity, EntityContent } from "@foundry/ui/admin/entity";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { ListIcon } from "lucide-react";
import { useState } from "react";
import { AddToSegmentForm } from "../../components/contacts/add-to-segment-form";
import { ContactForm, contactName } from "../../components/contacts/contact-form";
import { ContactHistory } from "../../components/contacts/contact-history";
import { FormPanel } from "../../components/form/form-parts";
import { formatDate } from "../../components/lib/format-date";
import { confirmAction } from "../../components/lib/run-action";
import { useCan } from "../../components/lib/use-can";
import { CONSENT_LABEL } from "../../components/segments/consent-labels";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { DangerCard } from "../../components/page/danger-card";
import { EntitySection } from "../../components/page/entity-section";
import { PageDenied } from "../../components/page/page-denied";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { RowMenu } from "../../components/page/row-menu";
import { StatusBadge } from "../../components/page/status-badge";
import { Toolbar } from "../../components/page/toolbar";
import { type Crumb, PageHeader } from "../../components/shell/page-header";
import { deleteContactFn, fetchContact } from "../../console/contacts.fns";
import { removeMemberFn } from "../../console/segments.fns";
import { DELETE_CONTACT } from "../../shared/permissions";
import { appName } from "../../shared/scope";

const ROOT: Crumb = { label: "Contacts", to: "/audience" };

export const Route = createFileRoute("/_app/audience_/$contactId")({
  loader: ({ params }) => fetchContact({ data: { id: params.contactId } }),
  pendingComponent: () => <ListSkeleton crumbs={[ROOT, { label: "Contact" }]} columns={3} />,
  component: ContactPage,
});

function ContactPage() {
  const contact = Route.useLoaderData();
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const navigate = useNavigate();
  const canWrite = useCan({ segment: ["write"] });
  const canDelete = useCan(DELETE_CONTACT);
  const [editing, setEditing] = useState(false);
  const [joining, setJoining] = useState(false);
  const [removing, setRemoving] = useState<{ memberId: string; segmentId: string; name: string } | null>(null);
  if (!contact) return <PageDenied crumbs={[ROOT, { label: "Contact" }]} />;
  if ("missing" in contact) return <PageDenied crumbs={[ROOT, { label: "Contact" }]} reason="not-found" label="Contact not found" />;
  const name = contactName(contact);
  const refresh = () => void router.invalidate();
  const addToSegment = (
    <Button variant="outline" onClick={() => setJoining(true)}>
      Add to segment
    </Button>
  );

  return (
    <>
      <PageHeader crumbs={[ROOT, { label: name }]} />
      <DescriptionList columns={2} className="px-4 pb-2">
        <Description title="Email" content={contact.email} />
        <Description title="Phone" content={contact.phone} />
        <Description
          title="Email status"
          content={
            contact.status ? (
              <span className="flex flex-wrap gap-1">
                <StatusBadge status={contact.status} />
                {contact.optedOut.map((domain) => (
                  <Badge key={domain} variant="outline">
                    Opted out: {domain}
                  </Badge>
                ))}
              </span>
            ) : null
          }
        />
        <Description title="Added" content={formatDate(contact.createdAt)} />
        <Description title="Section" content={contact.section} />
        <Description title="Tags" content={contact.tags.join(", ") || null} />
      </DescriptionList>
      {canWrite ? (
        <Toolbar>
          <Button onClick={() => setEditing(true)}>Edit contact</Button>
        </Toolbar>
      ) : null}
      <FormPanel className="max-w-none">
        <EntitySection
          title="Segments"
          description="Where this person said yes, and to what."
          action={canWrite && contact.memberships.length > 0 && contact.otherSegments.length > 0 ? addToSegment : undefined}
          empty={
            <EmptyState
              icon={ListIcon}
              title="Not in a segment"
              description="Campaigns reach people through segments."
              action={canWrite && contact.otherSegments.length > 0 ? addToSegment : undefined}
            />
          }
        >
          {contact.memberships.map((m) => (
            <Entity
              key={m.memberId}
              right={
                <RowMenu
                  label={`${m.name} actions`}
                  actions={[
                    { label: "Open segment", onSelect: () => void navigate({ to: "/segments/$segmentId", params: { segmentId: m.segmentId }, search: { appId: m.appId } }) },
                    { label: "Remove from segment", destructive: true, hidden: !canWrite, onSelect: () => setRemoving(m) },
                  ]}
                />
              }
            >
              <EntityContent
                fill
                title={m.name}
                description={[appName(shell.apps, m.appId, ""), CONSENT_LABEL[m.consentSource], m.consentAt && `Email ${formatDate(m.consentAt)}`, m.whatsappConsentAt && `WhatsApp ${formatDate(m.whatsappConsentAt)}`].filter(Boolean).join(" · ")}
              />
            </Entity>
          ))}
        </EntitySection>
        {contact.topics.length > 0 ? (
          <EntitySection title="Topic choices" description="Only this person can change these, on their email preferences page." empty={null}>
            {contact.topics.map((t) => (
              <Entity key={`${t.appId}:${t.name}`} right={<Badge variant="outline">{t.subscribed ? "Wants it" : "Turned off"}</Badge>}>
                <EntityContent fill title={t.name} description={appName(shell.apps, t.appId, "")} />
              </Entity>
            ))}
          </EntitySection>
        ) : null}
        <ContactHistory mail={contact.mail} chats={contact.chats} />
        {canDelete ? (
          <DangerCard
            title="Delete contact"
            description="Deletes their details, emails and WhatsApp chats for everyone, and takes them off every segment. Mail in personal mailboxes stays. If they unsubscribed or sent STOP, that still holds."
            buttonLabel="Delete contact"
            confirmTitle={`Delete ${name}?`}
            confirmDescription="This cannot be undone. If they write again, they come back as a new contact."
            onConfirm={() => confirmAction(() => deleteContactFn({ data: { id: contact.id } }), "Contact deleted", () => navigate({ to: "/audience" }))}
          />
        ) : null}
      </FormPanel>
      <CreateDialog title="Edit contact" open={editing} onOpenChange={setEditing}>
        {(done) => (
          <ContactForm
            key={contact.id}
            contact={contact}
            sections={contact.labels.sections}
            done={() => {
              done();
              refresh();
            }}
          />
        )}
      </CreateDialog>
      <CreateDialog title="Add to segment" open={joining} onOpenChange={setJoining}>
        {(done) => (
          <AddToSegmentForm
            contact={contact}
            appLabel={(appId) => appName(shell.apps, appId, "")}
            done={() => {
              done();
              refresh();
            }}
          />
        )}
      </CreateDialog>
      <ConfirmDialog
        title={removing ? `Remove ${name} from ${removing.name}?` : "Remove from this segment?"}
        description="Campaigns to this segment stop reaching them. The contact stays."
        confirmLabel="Remove from segment"
        open={removing !== null}
        onOpenChange={(o) => (o ? undefined : setRemoving(null))}
        onConfirm={async () => {
          if (removing)
            await confirmAction(() => removeMemberFn({ data: { segmentId: removing.segmentId, memberId: removing.memberId } }), "Removed from segment", () => router.invalidate());
        }}
      />
    </>
  );
}
