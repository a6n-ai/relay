import { loadingState, whileLoading } from "@foundry/navigation/loading";
import { ResourceTable } from "../../components/page/resource-table";
import { Badge } from "../../components/kit/badge";
import { Button } from "../../components/kit/button";
import { CreateDialog } from "../../components/kit/create-dialog";
import { EmptyState } from "../../components/kit/empty-state";
import { SearchInput } from "../../components/kit/toolbar";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import Tags from "lucide-react/icons/tags";
import { useState } from "react";
import { TopicForm, topicDefaultLabel } from "../../components/campaigns/topic-form";
import { str } from "../../components/lib/route-search";
import { canReadApps } from "../../components/lib/scoped-load";
import { confirmAction } from "../../components/lib/run-action";
import { useCan } from "../../components/lib/use-can";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { denied, ScopedDenied } from "../../components/page/scoped-page";
import { Toolbar } from "../../components/page/toolbar";
import { useUrlFilter } from "../../components/page/use-url-filter";
import { PageHeader } from "../../components/shell/page-header";
import { deleteTopicFn, fetchTopics } from "../../console/topics.fns";
import { appName, liveApps } from "../../shared/scope";

const DESCRIPTION = "The kinds of email people can turn on or off, such as a weekly menu or offers.";

export const Route = createFileRoute("/_app/topics")({
  staticData: { title: "Topics", copy: DESCRIPTION, scoped: "all" },
  validateSearch: (search: Record<string, unknown>): { appId?: string; q?: string } => ({ appId: str(search.appId), q: str(search.q) }),
  loaderDeps: ({ search }) => ({ appId: search.appId }),
  loader: async ({ deps, context }) => {
    if (!canReadApps(context.shell)) return null;
    const apps = context.shell.apps;
    const scoped = deps.appId ? apps.filter((a) => a.id === deps.appId) : liveApps(apps);
    if (deps.appId && scoped.length === 0) return { missing: true as const };
    const results = await Promise.all(scoped.map((a) => fetchTopics({ data: { appId: a.id } })));
    return results.some((r) => !r) ? null : { topics: results.flatMap((r) => r ?? []) };
  },
  pendingComponent: loadingState(TopicsPage),
  component: TopicsPage,
});

function TopicsPage() {
  const page = whileLoading(Route.useLoaderData());
  const { appId } = Route.useSearch();
  const { apps } = Route.useRouteContext().shell;
  const router = useRouter();
  const canWrite = useCan({ campaign: ["write"] }) && liveApps(apps).length > 0;
  const [createOpen, setCreateOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [query, setQuery] = useUrlFilter("q");
  if (denied(page)) return <ScopedDenied page={page} />;
  const topics = page?.topics ?? [];
  const q = query.trim().toLowerCase();
  const shown = topics.filter((t) => !q || `${t.name} ${t.description ?? ""}`.toLowerCase().includes(q));
  const editing = topics.find((t) => t.id === editId);
  const deleting = topics.find((t) => t.id === deleteId);

  return (
    <>
      <PageHeader actions={<>
        {canWrite ? (
          <CreateDialog trigger="New topic" title="New topic" open={createOpen} onOpenChange={setCreateOpen}>
            {(done) => <TopicForm apps={apps} scopedAppId={appId} done={done} />}
          </CreateDialog>
        ) : null}
      </>} />
      <Toolbar search={<SearchInput value={query} onChange={setQuery} placeholder="Search topics" />} />
      <ResourceTable
        columns={[
          { header: "Topic", kind: "name", cell: (t) => t.name },
          { header: "Description", secondary: true, cell: (t) => t.description || "—" },
          ...(!appId && apps.length > 1 ? [{ header: "App", cell: (t: (typeof topics)[number]) => appName(apps, t.appId, "—") }] : []),
          { header: "New contacts", secondary: true, cell: (t) => topicDefaultLabel(t.defaultOn) },
          { header: "Shown to people", secondary: true, cell: (t) => <Badge variant={t.isPublic ? "secondary" : "outline"}>{t.isPublic ? "Public" : "Private"}</Badge> },
        ]}
        rows={page ? shown : undefined}
        rowKey={(t) => t.id}
        rowLabel={(t) => t.name}
        menu={(t) => [
          { label: "Edit topic", hidden: !canWrite, onSelect: () => setEditId(t.id) },
          { label: "Delete topic", destructive: true, hidden: !canWrite, onSelect: () => setDeleteId(t.id) },
        ]}
        empty={
          topics.length > 0 ? (
            <EmptyState icon={Tags} title="No topics match" description="Try a different name." />
          ) : (
            <EmptyState
              icon={Tags}
              title="No topics yet"
              description="Without topics, unsubscribing stops every marketing email. With them, people can stop just one kind."
              action={canWrite ? <Button variant="outline" onClick={() => setCreateOpen(true)}>New topic</Button> : undefined}
            />
          )
        }
      />
      <CreateDialog title="Edit topic" open={editing !== undefined} onOpenChange={(o) => (o ? undefined : setEditId(null))}>
        {(done) => (editing ? <TopicForm key={editing.id} apps={apps} topic={editing} done={done} /> : null)}
      </CreateDialog>
      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(o) => (o ? undefined : setDeleteId(null))}
        title={deleting ? `Delete ${deleting.name}?` : "Delete this topic?"}
        description="Everyone's choice about this topic is deleted too, and can't be brought back."
        confirmLabel="Delete topic"
        onConfirm={async () => {
          if (deleteId) await confirmAction(() => deleteTopicFn({ data: { id: deleteId } }), "Topic deleted", () => router.invalidate());
        }}
      />
    </>
  );
}
