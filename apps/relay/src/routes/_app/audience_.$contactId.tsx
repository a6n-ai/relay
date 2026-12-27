import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { CreateDialog } from "@foundry/ui/admin/create-dialog";
import { Description, DescriptionList } from "@foundry/ui/admin/description";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { Entity, EntityContent } from "@foundry/ui/admin/entity";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { ListIcon } from "lucide-react";
import { useState } from "react";
import { AddToListForm } from "../../components/contacts/add-to-list-form";
import { ContactForm, contactName } from "../../components/contacts/contact-form";
import { ContactHistory } from "../../components/contacts/contact-history";
import { FormPanel } from "../../components/form/form-parts";
import { formatDate } from "../../components/lib/format-date";
import { confirmAction } from "../../components/lib/run-action";
import { useCan } from "../../components/lib/use-can";
import { CONSENT_LABEL } from "../../components/lists/consent-labels";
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
import { removeMemberFn } from "../../console/lists.fns";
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
  const canWrite = useCan({ list: ["write"] });
  const canDelete = useCan(DELETE_CONTACT);
  const [editing, setEditing] = useState(false);
  const [joining, setJoining] = useState(false);
  const [removing, setRemoving] = useState<{ memberId: string; listId: string; name: string } | null>(null);
  if (!contact) return <PageDenied crumbs={[ROOT, { label: "Contact" }]} />;
  if ("missing" in contact) return <PageDenied crumbs={[ROOT, { label: "Contact" }]} reason="not-found" label="Contact not found" />;
  const name = contactName(contact);
  const refresh = () => void router.invalidate();
  const addToList = (
    <Button variant="outline" onClick={() => setJoining(true)}>
      Add to list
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
          title="Lists"
          description="Where this person said yes, and to what."
          action={canWrite && contact.memberships.length > 0 && contact.otherLists.length > 0 ? addToList : undefined}
          empty={
            <EmptyState
              icon={ListIcon}
              title="Not in a list"
              description="Campaigns reach people through lists."
              action={canWrite && contact.otherLists.length > 0 ? addToList : undefined}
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
                    { label: "Open list", onSelect: () => void navigate({ to: "/lists/$listId", params: { listId: m.listId }, search: { appId: m.appId } }) },
                    { label: "Remove from list", destructive: true, hidden: !canWrite, onSelect: () => setRemoving(m) },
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
            description="Deletes their details, emails and WhatsApp chats for everyone, and takes them off every list. Mail in personal mailboxes stays. If they unsubscribed or sent STOP, that still holds."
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
      <CreateDialog title="Add to list" open={joining} onOpenChange={setJoining}>
        {(done) => (
          <AddToListForm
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
        title={removing ? `Remove ${name} from ${removing.name}?` : "Remove from this list?"}
        description="Campaigns to this list stop reaching them. The contact stays."
        confirmLabel="Remove from list"
        open={removing !== null}
        onOpenChange={(o) => (o ? undefined : setRemoving(null))}
        onConfirm={async () => {
          if (removing)
            await confirmAction(() => removeMemberFn({ data: { listId: removing.listId, memberId: removing.memberId } }), "Removed from list", () => router.invalidate());
        }}
      />
    </>
  );
}
