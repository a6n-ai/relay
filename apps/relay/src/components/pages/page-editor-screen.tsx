import type { ShowTarget } from "@foundry/editor/client";
import { Button } from "@foundry/ui/admin/button";
import { toast } from "@foundry/ui/admin/toast";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@foundry/ui/popover";
import { useState } from "react";
import { checkPageFn, type openPageFn, publishPageFn, resetPageFn, savePageFn } from "../../console/pages.fns";
import { PAGE_LABEL, type PageStatus } from "../../shared/pages";
import { DraftAlert, DraftStatusText, PageEditor } from "../email-editor/email-editor";
import { EmailReview, useEmailChecks } from "../email-editor/email-review";
import { isConflict, useDraft } from "../email-editor/use-draft";
import { errorText } from "../lib/error-text";
import { confirmAction } from "../lib/run-action";
import { ConfirmDialog } from "../page/confirm-dialog";
import { RowMenu } from "../page/row-menu";
import { UnsavedGuard } from "../page/unsaved-guard";
import { type Crumb, PageHeader } from "../shell/page-header";
import { PageStatusBadge } from "./page-list";

export type OpenedPage = NonNullable<Awaited<ReturnType<typeof openPageFn>>>;
type Props = { appId: string; opened: OpenedPage; crumbs: Crumb[]; canWrite: boolean; onReload: () => void };

export function PageEditorScreen({ appId, opened, crumbs, canWrite, onReload }: Props) {
  const { kind } = opened;
  const [status, setStatus] = useState<PageStatus>(opened.status);
  const [reviewing, setReviewing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [show, setShow] = useState<ShowTarget | null>(null);
  const draft = useDraft({
    // The editor's value is shaped like an email; a page uses only its content.
    value: { subject: "", previewText: "", content: opened.content },
    rev: opened.rev,
    keepFirst: false,
    save: async ({ rev, value }) => {
      const saved = await savePageFn({ data: { appId, kind, rev, content: value.content } });
      setStatus("draft");
      return saved;
    },
  });
  const { checks, blocked, start: startChecks } = useEmailChecks(() => checkPageFn({ data: { appId, kind } }));

  async function openReview() {
    try {
      await draft.flush();
      startChecks();
      setReviewing(true);
    } catch (err) {
      if (!isConflict(err)) toast.error(errorText(err, "Could not save this page."));
    }
  }

  async function publish() {
    setPublishing(true);
    try {
      await draft.flush();
      await publishPageFn({ data: { appId, kind, rev: draft.rev() } });
      setReviewing(false);
      setStatus("live");
      toast.success("Page published");
    } catch (err) {
      if (!isConflict(err) || draft.status !== "conflict") toast.error(errorText(err, "Could not publish this page."));
    } finally {
      setPublishing(false);
    }
  }

  return (
    // The console frame adds an 8px margin and a 1px border above and below from the md width up.
    <div className="flex h-dvh min-h-0 flex-col md:h-[calc(100dvh-1.125rem)]">
      <PageHeader
        crumbs={crumbs}
        showTitle={false}
        actions={
          <>
            <PageStatusBadge status={status} />
            {canWrite ? (
              <>
                <DraftStatusText status={draft.status} />
                {status === "default" ? null : (
                  <RowMenu label="Page options" actions={[{ label: "Use default page", destructive: true, onSelect: () => setResetting(true) }]} />
                )}
                <Popover open={reviewing} onOpenChange={(open) => (open ? void openReview() : setReviewing(false))}>
                  <PopoverTrigger render={<Button disabled={draft.status === "conflict" || (draft.status === "saved" && status !== "draft")} />}>
                    Publish page
                  </PopoverTrigger>
                  <PopoverContent align="end" className="max-h-[70dvh] w-96 max-w-[calc(100vw-2rem)] gap-4 overflow-y-auto">
                    <PopoverTitle>Publish this page</PopoverTitle>
                    <EmailReview
                      checks={checks}
                      onShow={(target) => {
                        setReviewing(false);
                        setShow({ ...target });
                      }}
                    />
                    <Button className="justify-self-end self-end" disabled={publishing || blocked || checks.state === "loading"} onClick={() => void publish()}>
                      Publish page
                    </Button>
                  </PopoverContent>
                </Popover>
              </>
            ) : null}
          </>
        }
      />
      <DraftAlert what="page" status={draft.status} onReload={onReload} onRetry={() => void draft.flush().catch(() => {})} />
      <UnsavedGuard when={canWrite && draft.status !== "saved"} />
      <div className="min-h-0 flex-1">
        <PageEditor draft={draft} readOnly={!canWrite} show={show} />
      </div>
      <ConfirmDialog
        open={resetting}
        onOpenChange={setResetting}
        title={`Use the default ${PAGE_LABEL[kind].toLowerCase()}?`}
        description="Your version is removed and people see the default page. This can't be undone."
        confirmLabel="Use default page"
        onConfirm={() =>
          confirmAction(
            async () => {
              await draft.flush();
              await resetPageFn({ data: { appId, kind, rev: draft.rev() } });
            },
            "Default page restored",
            async () => onReload(),
          )
        }
      />
    </div>
  );
}
