import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { CreateDialog } from "@foundry/ui/admin/create-dialog";
import { Description, DescriptionList } from "@foundry/ui/admin/description";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { Entity, EntityContent } from "@foundry/ui/admin/entity";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { ListIcon } from "lucide-react";
import { useState } from "react";
import { ContactForm, contactName } from "../../components/contacts/contact-form";
import { FormPanel } from "../../components/form/form-parts";
import { formatDate } from "../../components/lib/format-date";
import { confirmAction } from "../../components/lib/run-action";
import { useCan } from "../../components/lib/use-can";
import { CONSENT_LABEL } from "../../components/lists/consent-labels";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { EntitySection } from "../../components/page/entity-section";
import { PageDenied } from "../../components/page/page-denied";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { RowMenu } from "../../components/page/row-menu";
import { StatusBadge } from "../../components/page/status-badge";
import { Toolbar } from "../../components/page/toolbar";
import { type Crumb, PageHeader } from "../../components/shell/page-header";
import { fetchContact } from "../../console/contacts.fns";
import { removeMemberFn } from "../../console/lists.fns";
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
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState<{ memberId: string; listId: string; name: string } | null>(null);
  if (!contact) return <PageDenied crumbs={[ROOT, { label: "Contact" }]} />;
  if ("missing" in contact) return <PageDenied crumbs={[ROOT, { label: "Contact" }]} reason="not-found" label="Contact not found" />;
  const name = contactName(contact);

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
          description="Campaigns reach this person through these lists."
          empty={<EmptyState icon={ListIcon} title="Not in a list" description="Open a list to add this person to it." />}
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
                description={[appName(shell.apps, m.appId, ""), CONSENT_LABEL[m.consentSource], formatDate(m.consentAt)].filter(Boolean).join(" · ")}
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
      </FormPanel>
      <CreateDialog title="Edit contact" open={editing} onOpenChange={setEditing}>
        {(done) => (
          <ContactForm
            key={contact.id}
            contact={contact}
            sections={contact.labels.sections}
            done={() => {
              done();
              void router.invalidate();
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
