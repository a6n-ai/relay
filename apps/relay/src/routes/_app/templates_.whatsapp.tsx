import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { Button } from "../../components/kit/button";
import { EmptyState } from "../../components/kit/empty-state";
import { SearchInput } from "../../components/kit/toolbar";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../../components/kit/dialog";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import FileText from "lucide-react/icons/file-text";
import { useState } from "react";
import { Hint } from "../../components/form/text";
import { str } from "../../components/lib/route-search";
import { confirmAction, runAction } from "../../components/lib/run-action";
import { useCan } from "../../components/lib/use-can";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { PageDenied } from "../../components/page/page-denied";
import { ResourceTable } from "../../components/page/resource-table";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { PageHeader } from "../../components/shell/page-header";
import { TemplatePreview, TemplateStatus } from "../../components/whatsapp/template-preview";
import { deleteWhatsAppTemplateFn, fetchWhatsAppTemplates, refreshWhatsAppTemplatesFn } from "../../console/whatsapp.fns";
import { languageName, templateNote, templateParts } from "../../shared/whatsapp-template";

type Template = NonNullable<Awaited<ReturnType<typeof fetchWhatsAppTemplates>>>["templates"][number];

const CATEGORY: Record<string, string> = { UTILITY: "Update", AUTHENTICATION: "Login code", MARKETING: "Marketing" };

export const Route = createFileRoute("/_app/templates_/whatsapp")({
  staticData: { title: "WhatsApp templates", copy: "Messages you can send first. Meta approves each one." },
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({ q: str(search.q) }),
  loader: () => fetchWhatsAppTemplates({ data: {} }),
  pendingComponent: loadingState(TemplatesPage),
  component: TemplatesPage,
});

function TemplatesPage() {
  const page = whileLoading(Route.useLoaderData());
  const canManage = useCan({ whatsapp: ["manage"] });
  const router = useRouter();
  const [query, setQuery] = useUrlFilter("q");
  const [viewing, setViewing] = useState<Template | null>(null);
  const [deleting, setDeleting] = useState<Template | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  if (page === null) return <PageDenied />;

  const q = query.trim().toLowerCase();
  const shown = page?.templates.filter((t) => !q || t.name.includes(q));
  const connected = !page || page.accounts.length > 0;
  const several = (page?.accounts.length ?? 0) > 1;
  const phones = (accountId: string) => page?.accounts.find((a) => a.id === accountId)?.phones.join(", ") ?? "—";
  const create = canManage && connected;
  async function refresh() {
    setRefreshing(true);
    await runAction(() => refreshWhatsAppTemplatesFn(), "Templates are up to date", () => router.invalidate());
    setRefreshing(false);
  }
  return (
    <>
      <PageHeader actions={<>
        {create ? (
          <>
            <Button variant="outline" disabled={refreshing} onClick={() => void refresh()}>
              {refreshing ? "Refreshing…" : "Refresh templates"}
            </Button>
            <Button render={<Link to="/templates/whatsapp/new" />}>New template</Button>
          </>
        ) : null}
      </>} />
      <Toolbar search={<SearchInput value={query} onChange={setQuery} placeholder="Search templates" />} />
      <ResourceTable
        columns={[
          { header: "Name", kind: "name", cell: (t) => t.name },
          { header: "Kind", secondary: true, cell: (t) => CATEGORY[t.category] ?? "Other" },
          { header: "Language", secondary: true, cell: (t) => languageName(t.language) },
          ...(several ? [{ header: "Numbers", secondary: true, cell: (t: Template) => phones(t.accountId) }] : []),
          {
            header: "Status",
            cell: (t) => (
              <div className="grid justify-items-start gap-1 whitespace-normal">
                <TemplateStatus status={t.status} />
                {templateNote(t) ? <Hint size="xs">{templateNote(t)}</Hint> : null}
              </div>
            ),
          },
        ]}
        rows={shown}
        rowKey={(t) => t.id}
        rowLabel={(t) => t.name}
        menu={(t) => [
          { label: "View template", onSelect: () => setViewing(t) },
          { label: "Delete template", destructive: true, hidden: !canManage, onSelect: () => setDeleting(t) },
        ]}
        empty={
          <EmptyState
            icon={FileText}
            title={q ? "No templates match" : connected ? "No templates yet" : "No WhatsApp number yet"}
            description={q ? undefined : connected ? "A template is the only way to write to a customer first." : "Templates belong to a WhatsApp number that you can open."}
          />
        }
      />
      {viewing ? <ViewDialog template={viewing} onClose={() => setViewing(null)} /> : null}
      {deleting ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => (open ? undefined : setDeleting(null))}
          title={`Delete ${deleting.name}?`}
          description={`This deletes the ${languageName(deleting.language)} version at Meta. Apps that send it will get an error, and Meta blocks the name for 30 days if it was approved.`}
          confirmLabel="Delete template"
          onConfirm={() =>
            confirmAction(() => deleteWhatsAppTemplateFn({ data: { accountId: deleting.accountId, id: deleting.id } }), "Template deleted", () => router.invalidate())
          }
        />
      ) : null}
    </>
  );
}

function ViewDialog({ template: t, onClose }: { template: Template; onClose: () => void }) {
  const parts = templateParts(t.components);
  const note = templateNote(t);
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t.name}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <TemplateStatus status={t.status} />
          <Hint>{languageName(t.language)}</Hint>
        </div>
        {note ? <Hint>{note}</Hint> : null}
        <TemplatePreview
          look={{
            header: parts.header?.kind === "text" ? parts.header.text : parts.header ? { kind: parts.header.kind } : null,
            body: parts.body || (t.category === "AUTHENTICATION" ? "{{1}} is your verification code." : "This message cannot be shown."),
            footer: parts.footer,
            buttons: parts.buttons.map((b) => b.text || "Copy code"),
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
