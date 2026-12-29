import type { EmailValue, ShowTarget } from "@foundry/editor/client";
import { Badge } from "../kit/badge";
import { Button } from "../kit/button";
import { ResponsiveDialog } from "../kit/responsive-dialog";
import { toast } from "../kit/toast";
import { Popover } from "@astryxdesign/core/Popover";
import { Heading } from "@astryxdesign/core/Heading";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { checkTemplateFn, createTemplateFn, deleteTemplateFn, type openTemplateEditorFn, publishTemplateFn, restoreTemplateVersionFn, saveTemplateDraftFn, testSendTemplateFn, updateTemplateFn } from "../../console/templates.fns";
import { TEMPLATE_NAME_MAX } from "../../shared/limits";
import { PROBLEM_LABEL } from "../campaigns/campaign-problems";
import { errorText } from "../lib/error-text";
import { confirmAction } from "../lib/run-action";
import { ConfirmDialog } from "../page/confirm-dialog";
import { RowMenu } from "../page/row-menu";
import { UnsavedGuard } from "../page/unsaved-guard";
import { type Crumb, PageHeader } from "../shell/page-header";
import { RenameTitle } from "../shell/rename-title";
import { TemplateSettings } from "./template-settings";
import { TemplateVersions } from "./template-versions";
import { DraftAlert, DraftStatusText, EmailEditor } from "../email-editor/email-editor";
import { EmailReview, useEmailChecks } from "../email-editor/email-review";
import { isConflict, useDraft } from "../email-editor/use-draft";

export type OpenTemplate = NonNullable<Awaited<ReturnType<typeof openTemplateEditorFn>>>;
type Publish = Awaited<ReturnType<typeof publishTemplateFn>>;

const isBlank = ({ content }: EmailValue) => content.mode === "visual" && content.blocks.length === 0;

export function TemplateEditor({ opened, crumbs, canWrite, onReload }: { opened: OpenTemplate; crumbs: Crumb[]; canWrite: boolean; onReload: () => void }) {
  const { template } = opened;
  const router = useRouter();
  const navigate = useNavigate();
  const leaving = useRef(false);
  // A new, empty template has nothing live yet.
  const [unpublished, setUnpublished] = useState(opened.unpublished || isBlank(opened.value));
  const [publishing, setPublishing] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [show, setShow] = useState<ShowTarget | null>(null);
  const [ask, setAsk] = useState<Exclude<Publish, { status: "published" }> | null>(null);
  const [panel, setPanel] = useState<"settings" | "versions" | "delete" | null>(null);
  const draft = useDraft({
    value: opened.value,
    rev: opened.rev,
    keepFirst: !isBlank(opened.value),
    save: async (input) => {
      const saved = await saveTemplateDraftFn({ data: { id: template.id, ...input } });
      setUnpublished(true);
      return saved;
    },
  });

  const { checks, blocked, start: startChecks } = useEmailChecks(() => checkTemplateFn({ data: { id: template.id } }));

  async function openReview() {
    try {
      await draft.flush();
      startChecks();
      setReviewing(true);
    } catch (err) {
      if (!isConflict(err)) toast.error(errorText(err, "Could not save this template."));
    }
  }

  async function publish(confirmed: string[]) {
    await draft.flush();
    const result = await publishTemplateFn({ data: { id: template.id, rev: draft.rev(), confirmed } });
    setReviewing(false);
    if (result.status !== "published") return setAsk(result);
    draft.setRev(result.rev);
    setUnpublished(false);
    setAsk(null);
    toast.success("Template published");
  }

  async function startPublish() {
    setPublishing(true);
    try {
      await publish([]);
    } catch (err) {
      if (!isConflict(err)) toast.error(errorText(err, "Could not publish this template."));
    } finally {
      setPublishing(false);
    }
  }

  async function sendTest() {
    try {
      await draft.flush();
      const result = await testSendTemplateFn({ data: { id: template.id } });
      if (result.status === "suppressed") toast.error("Your address is suppressed");
      else if (result.status === "failed") toast.error("The test could not be sent");
      else toast.success("Test sent to your email");
    } catch (err) {
      if (!isConflict(err)) toast.error(errorText(err, "Could not send the test."));
    }
  }

  async function rename(name: string) {
    await updateTemplateFn({ data: { id: template.id, patch: { name } } });
    await router.invalidate();
  }

  async function saveCopy() {
    try {
      const copy = await createTemplateFn({ data: { appId: template.appId, input: { name: `${template.name} copy`.slice(0, TEMPLATE_NAME_MAX) } } });
      await saveTemplateDraftFn({ data: { id: copy.id, rev: 0, value: draft.value } });
      leaving.current = true;
      await navigate({ to: "/templates/$templateId", params: { templateId: copy.id }, search: { appId: template.appId } });
      toast.success("Saved as a copy");
    } catch (err) {
      toast.error(errorText(err, "Could not save a copy."));
    }
  }

  return (
    // The console frame adds an 8px margin and a 1px border above and below from the md width up.
    <div className="flex h-dvh min-h-0 flex-col md:h-[calc(100dvh-1.125rem)]">
      <PageHeader
        crumbs={crumbs}
        title={canWrite ? <RenameTitle name={template.name} maxLength={TEMPLATE_NAME_MAX} onRename={rename} /> : undefined}
        showTitle={false}
        actions={
          <>
            <Badge variant={unpublished ? "outline" : "secondary"}>{unpublished ? "Draft" : "Live"}</Badge>
            {canWrite ? (
              <>
                <DraftStatusText status={draft.status} />
                <RowMenu
                  label="Template options"
                  actions={[
                    { label: "Send test to me", onSelect: () => void sendTest() },
                    { label: "Settings", onSelect: () => setPanel("settings") },
                    { label: "Version history", onSelect: () => setPanel("versions") },
                    { label: "Save as a copy", onSelect: () => void saveCopy() },
                    { label: "Delete template", destructive: true, onSelect: () => setPanel("delete") },
                  ]}
                />
                <Popover
                  isOpen={reviewing}
                  onOpenChange={(open) => (open ? void openReview() : setReviewing(false))}
                  alignment="end"
                  width="min(24rem, calc(100vw - 2rem))"
                  label="Publish this template"
                  content={
                    <div className="grid max-h-[70dvh] gap-4 overflow-y-auto">
                      <Heading level={3}>Publish this template</Heading>
                      <EmailReview
                        checks={checks}
                        onShow={(target) => {
                          setReviewing(false);
                          setShow({ ...target });
                        }}
                      />
                      <Button className="justify-self-end self-end" disabled={publishing || blocked || checks.state === "loading"} onClick={() => void startPublish()}>
                        Publish template
                      </Button>
                    </div>
                  }
                >
                  {(trigger) => (
                    <Button {...trigger} disabled={draft.status === "conflict" || (draft.status === "saved" && (!unpublished || isBlank(draft.value)))}>
                      Publish template
                    </Button>
                  )}
                </Popover>
              </>
            ) : null}
          </>
        }
      />
      <DraftAlert what="template" status={draft.status} onReload={onReload} onCopy={() => void saveCopy()} onRetry={() => void draft.flush().catch(() => {})} />
      <UnsavedGuard when={canWrite && draft.status !== "saved"} bypass={leaving} />
      <div className="min-h-0 flex-1">
        <EmailEditor draft={draft} readOnly={!canWrite} appId={template.appId} exclude={template.id} from="Set when it is sent" show={show} />
      </div>

      <ConfirmDialog
        open={ask?.status === "confirm"}
        onOpenChange={(open) => !open && setAsk(null)}
        title="Publish this template?"
        description={`These automations use it: ${ask?.automations.map((a) => a.name).join(", ") ?? ""}. Emails still waiting to go out will use the new version.`}
        confirmLabel="Publish template"
        destructive={false}
        onConfirm={() => publish(ask?.automations.map((a) => a.id) ?? [])}
      />
      <ResponsiveDialog
        open={ask?.status === "not_ready"}
        onOpenChange={(open) => !open && setAsk(null)}
        title="This version can't be published yet"
        description="It would stop these automations from sending."
      >
        <ul className="grid gap-3 text-sm">
          {ask?.status === "not_ready"
            ? ask.automations.map((a) => (
                <li key={a.id}>
                  <strong className="font-medium">{a.name}</strong>
                  <ul className="text-muted-foreground list-disc pl-5">
                    {a.problems.map((p) => (
                      <li key={p}>{PROBLEM_LABEL[p]}</li>
                    ))}
                  </ul>
                </li>
              ))
            : null}
        </ul>
      </ResponsiveDialog>
      <TemplateSettings template={template} open={panel === "settings"} onClose={() => setPanel(null)} />
      <TemplateVersions
        templateId={template.id}
        open={panel === "versions"}
        onClose={() => setPanel(null)}
        restore={async (versionId) => {
          await draft.flush();
          draft.replace(await restoreTemplateVersionFn({ data: { id: template.id, rev: draft.rev(), versionId } }));
          setUnpublished(true);
        }}
      />
      <ConfirmDialog
        open={panel === "delete"}
        onOpenChange={(open) => !open && setPanel(null)}
        title={`Delete ${template.name}?`}
        description="The template, its draft and its version history are removed. This can't be undone."
        confirmLabel="Delete template"
        onConfirm={() =>
          confirmAction(() => deleteTemplateFn({ data: { id: template.id } }), "Template deleted", async () => {
            leaving.current = true;
            await navigate({ to: "/templates", search: { appId: template.appId } });
            await router.invalidate();
          })
        }
      />
    </div>
  );
}
