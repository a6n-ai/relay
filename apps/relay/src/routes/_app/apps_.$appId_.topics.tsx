import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { CreateDialog } from "@foundry/ui/admin/create-dialog";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { Entity, EntityContent } from "@foundry/ui/admin/entity";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import Tags from "lucide-react/icons/tags";
import { useState } from "react";
import { TopicForm, topicDefaultLabel } from "../../components/campaigns/topic-form";
import { FormPanel } from "../../components/form/form-parts";
import { confirmAction } from "../../components/lib/run-action";
import { useCan } from "../../components/lib/use-can";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { EntitySection } from "../../components/page/entity-section";
import { PageDenied } from "../../components/page/page-denied";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { RowMenu } from "../../components/page/row-menu";
import { Toolbar } from "../../components/page/toolbar";
import { type Crumb, PageHeader } from "../../components/shell/page-header";
import { deleteTopicFn, fetchTopics } from "../../console/topics.fns";
import { appName } from "../../shared/scope";

const DESCRIPTION = "The kinds of email people can turn on or off, such as a weekly menu or offers.";

export const Route = createFileRoute("/_app/apps_/$appId_/topics")({
  loader: ({ params }) => fetchTopics({ data: { appId: params.appId } }),
  pendingComponent: () => <ListSkeleton description={DESCRIPTION} crumbs={[{ label: "Apps", to: "/apps" }, { label: "Topics" }]} columns={3} />,
  component: TopicsPage,
});

function TopicsPage() {
  const topics = Route.useLoaderData();
  const { appId } = Route.useParams();
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const canWrite = useCan({ campaign: ["write"] });
  const [createOpen, setCreateOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const crumbs: Crumb[] = [
    { label: "Apps", to: "/apps" },
    { label: appName(shell.apps, appId, "App"), to: "/apps/$appId", params: { appId } },
    { label: "Topics" },
  ];
  if (!topics) return <PageDenied crumbs={crumbs} description={DESCRIPTION} />;
  const editing = topics.find((t) => t.id === editId);
  const deleting = topics.find((t) => t.id === deleteId);

  return (
    <>
      <PageHeader crumbs={crumbs} description={DESCRIPTION} />
      {canWrite ? (
        <Toolbar>
          <CreateDialog trigger="New topic" title="New topic" open={createOpen} onOpenChange={setCreateOpen}>
            {(done) => <TopicForm appId={appId} done={done} />}
          </CreateDialog>
        </Toolbar>
      ) : null}
      <FormPanel className="max-w-none">
        <EntitySection
          empty={
            <EmptyState
              icon={Tags}
              title="No topics yet"
              description="Without topics, unsubscribing stops every marketing email. With them, people can stop just one kind."
              action={canWrite ? <Button variant="outline" onClick={() => setCreateOpen(true)}>New topic</Button> : undefined}
            />
          }
        >
          {topics.map((t) => (
            <Entity
              key={t.id}
              right={
                <>
                  {t.isPublic ? null : <Badge variant="outline">Private</Badge>}
                  <RowMenu
                    label={`${t.name} actions`}
                    actions={[
                      { label: "Edit topic", hidden: !canWrite, onSelect: () => setEditId(t.id) },
                      { label: "Delete topic", destructive: true, hidden: !canWrite, onSelect: () => setDeleteId(t.id) },
                    ]}
                  />
                </>
              }
            >
              <EntityContent fill title={t.name} description={[t.description, topicDefaultLabel(t.defaultOn)].filter(Boolean).join(" · ")} />
            </Entity>
          ))}
        </EntitySection>
      </FormPanel>
      <CreateDialog title="Edit topic" open={editing !== undefined} onOpenChange={(o) => (o ? undefined : setEditId(null))}>
        {(done) => (editing ? <TopicForm key={editing.id} appId={appId} topic={editing} done={done} /> : null)}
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
