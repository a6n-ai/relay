import { Button } from "../../components/kit/button";
import { CreateDialog } from "../../components/kit/create-dialog";
import { EmptyState } from "../../components/kit/empty-state";
import { MiddleTruncate } from "@foundry/ui/admin/middle-truncate";
import { SearchInput } from "../../components/kit/toolbar";
import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { UsersIcon } from "lucide-react";
import { useState } from "react";
import { ContactForm, contactName } from "../../components/contacts/contact-form";
import { str, trimmed } from "../../components/lib/route-search";
import { useCan } from "../../components/lib/use-can";
import { FilterMenu } from "../../components/page/filter-menu";
import { LoadMore } from "../../components/page/load-more";
import { PageDenied } from "../../components/page/page-denied";
import { ResourceTable } from "../../components/page/resource-table";
import { StatusBadge } from "../../components/page/status-badge";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { PageHeader } from "../../components/shell/page-header";
import { fetchContacts } from "../../console/contacts.fns";
import { CONTACT_STATUSES, type ContactStatus } from "../../shared/views";

type AudienceSearch = { q?: string; segmentId?: string; status?: ContactStatus; section?: string; tag?: string; cursor?: string };

const STATUS_LABEL: Record<ContactStatus, string> = { subscribed: "Subscribed", unsubscribed: "Unsubscribed", suppressed: "Suppressed" };
const asStatus = (v: unknown): ContactStatus | undefined => CONTACT_STATUSES.find((s) => s === v);

export const Route = createFileRoute("/_app/audience")({
  staticData: { title: "Contacts", copy: "Everyone you can reach, once each." },
  validateSearch: (raw: Record<string, unknown>): AudienceSearch => ({
    q: trimmed(raw.q),
    segmentId: str(raw.segmentId),
    status: asStatus(raw.status),
    section: str(raw.section),
    tag: str(raw.tag),
    cursor: str(raw.cursor),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => fetchContacts({ data: deps }),
  pendingComponent: loadingState(AudiencePage),
  component: AudiencePage,
});

function AudiencePage() {
  const page = whileLoading(Route.useLoaderData());
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/audience" });
  const canWrite = useCan({ segment: ["write"] });
  const [query, setQuery] = useUrlFilter("q", { resetCursor: true });
  const [adding, setAdding] = useState(false);
  if (page === null) return <PageDenied crumbs={[{ label: "Contacts" }]} />;

  const option = (value: string) => ({ value, label: value });
  const facets = [
    { key: "status", label: "Email status", options: CONTACT_STATUSES.map((value) => ({ value, label: STATUS_LABEL[value] })) },
    ...(page?.segments.length ? [{ key: "segmentId", label: "Segment", options: page.segments.map((l) => ({ value: l.id, label: l.name })) }] : []),
    ...(page?.labels.sections.length ? [{ key: "section", label: "Section", options: page.labels.sections.map(option) }] : []),
    ...(page?.labels.tags.length ? [{ key: "tag", label: "Tag", options: page.labels.tags.map(option) }] : []),
  ];
  const narrowed = Boolean(search.q || search.segmentId || search.status || search.section || search.tag);
  const { cursor: _cursor, ...filters } = search;

  return (
    <>
      <PageHeader actions={<>
        {canWrite ? <Button onClick={() => setAdding(true)}>Add contact</Button> : null}
      </>} />
      <Toolbar
        search={<SearchInput value={query} onChange={setQuery} placeholder="Search name, email or phone" />}
        filters={
          <FilterMenu
            facets={facets}
            value={search}
            onChange={(next) =>
              navigate({
                search: (prev) => ({
                  ...prev,
                  cursor: undefined,
                  status: asStatus(next.status),
                  segmentId: str(next.segmentId),
                  section: str(next.section),
                  tag: str(next.tag),
                }),
              })
            }
          />
        }
      />
      <CreateDialog title="Add contact" open={adding} onOpenChange={setAdding}>
        {(done) => (
          <ContactForm
            sections={page?.labels.sections ?? []}
            done={(contactId) => {
              done();
              void navigate({ to: "/audience/$contactId", params: { contactId } });
            }}
          />
        )}
      </CreateDialog>
      <ResourceTable
        columns={[
          { header: "Name", kind: "name", cell: contactName },
          { header: "Email", secondary: true, cell: (c) => (c.email ? <span className="flex max-w-56"><MiddleTruncate value={c.email} tail={12} /></span> : "—") },
          { header: "Phone", secondary: true, cell: (c) => c.phone ?? "—" },
          {
            header: "Segments",
            secondary: true,
            cell: (c) =>
              c.segments.length ? (
                <span className="flex max-w-44 gap-1">
                  <span className="truncate">{c.segments[0].name}</span>
                  {c.segments.length > 1 ? <span className="text-muted-foreground">+{c.segments.length - 1}</span> : null}
                </span>
              ) : (
                "—"
              ),
          },
          { header: "Email status", cell: (c) => (c.status ? <StatusBadge status={c.status} /> : "—") },
        ]}
        rows={page?.rows}
        rowKey={(c) => c.id}
        rowHref={(c) => ({ to: "/audience/$contactId", params: { contactId: c.id } })}
        rowLabel={contactName}
        empty={
          <EmptyState
            icon={UsersIcon}
            title={narrowed ? "No contacts match" : "No contacts yet"}
            description={narrowed ? "Try a different search or filter." : "Add people here, or import them into a segment."}
            action={!narrowed && canWrite ? <Button variant="outline" onClick={() => setAdding(true)}>Add contact</Button> : undefined}
          />
        }
      />
      <LoadMore
        empty={!page?.rows?.length}
        hasMore={!!page?.nextCursor}
        to="/audience"
        search={{ ...filters, cursor: page?.nextCursor }}
        resetTo={search.cursor ? "/audience" : undefined}
        resetSearch={filters}
      />
    </>
  );
}
