import type { TopicView } from "../../shared/topics";
import type { ShowTarget } from "@foundry/editor/client";
import { Button } from "@foundry/ui/admin/button";
import { toast } from "@foundry/ui/admin/toast";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { type ReactNode, useRef, useState } from "react";
import { checkCampaignFn, createCampaignFn, deleteCampaignFn, type openCampaignEditorFn, saveCampaignDraftFn, testSendCampaignFn, undoCampaignConversionFn } from "../../console/campaigns.fns";
import { NAME_MAX } from "../../shared/limits";
import type { CampaignView, SegmentView } from "../../shared/views";
import { DraftAlert, DraftStatusText, EmailEditor } from "../email-editor/email-editor";
import { useEmailChecks } from "../email-editor/email-review";
import { isConflict, useDraft } from "../email-editor/use-draft";
import { errorText } from "../lib/error-text";
import { confirmAction } from "../lib/run-action";
import { useCan } from "../lib/use-can";
import { ConfirmDialog } from "../page/confirm-dialog";
import { RowMenu } from "../page/row-menu";
import { UnsavedGuard } from "../page/unsaved-guard";
import { type Crumb, PageHeader } from "../shell/page-header";
import { CampaignDetails } from "./campaign-details";
import { CampaignReview } from "./campaign-review";

export type CampaignOptions = { senders: string[]; segments: SegmentView[]; topics: TopicView[]; postalAddress: string | null };
export type OpenCampaign = NonNullable<Awaited<ReturnType<typeof openCampaignEditorFn>>>;

function audienceText(campaign: CampaignView, segments: SegmentView[]): string {
  if (campaign.audienceKind === "hook") return "Customer source";
  const names = segments.filter((l) => campaign.segmentIds.includes(l.id)).map((l) => l.name);
  return names.join(", ") || "No segment chosen";
}

export function CampaignEditor({
  opened,
  options,
  hookReady,
  appName,
  crumbs,
  badge,
  onReload,
}: {
  opened: OpenCampaign;
  options: CampaignOptions;
  hookReady: boolean;
  appName: string;
  crumbs: Crumb[];
  badge: ReactNode;
  onReload: () => void;
}) {
  const { campaign } = opened;
  const router = useRouter();
  const navigate = useNavigate();
  const canWrite = useCan({ campaign: ["write"] });
  const canSend = useCan({ campaign: ["send"] });
  const leaving = useRef(false);
  const [canUndo, setCanUndo] = useState(opened.canUndo);
  const [opening, setOpening] = useState(false);
  const [panel, setPanel] = useState<"details" | "review" | "delete" | null>(null);
  const draft = useDraft({
    value: opened.value,
    rev: opened.rev,
    keepFirst: false,
    save: async (input) => {
      const saved = await saveCampaignDraftFn({ data: { id: campaign.id, ...input } });
      if (input.keep === "conversion" || (opened.imported && input.rev === opened.rev)) setCanUndo(true);
      return saved;
    },
  });

  const [show, setShow] = useState<ShowTarget | null>(null);
  const email = useEmailChecks(() => checkCampaignFn({ data: { id: campaign.id } }));

  // The review and the test read the saved campaign, so waiting changes are saved first. A conflict already shows its own message.
  async function afterSaving(action: () => Promise<void>, fallback: string) {
    try {
      await draft.flush();
      await action();
    } catch (err) {
      if (!isConflict(err)) toast.error(errorText(err, fallback));
    }
  }

  async function review() {
    setOpening(true);
    await afterSaving(async () => {
      await router.invalidate();
      email.start();
      setPanel("review");
    }, "Could not open the review.");
    setOpening(false);
  }

  const sendTest = () =>
    afterSaving(async () => {
      const result = await testSendCampaignFn({ data: { id: campaign.id } });
      if (result.status === "suppressed") toast.error("Your address is suppressed");
      else if (result.status === "failed") toast.error("The test could not be sent");
      else toast.success("Test sent to your email");
    }, "Could not send the test.");

  const undo = () =>
    afterSaving(async () => {
      draft.replace(await undoCampaignConversionFn({ data: { id: campaign.id, rev: draft.rev() } }));
      setCanUndo(false);
      toast.success("Earlier email restored");
    }, "Could not undo the switch.");

  async function saveCopy() {
    try {
      const copy = await createCampaignFn({ data: { appId: campaign.appId, name: `${campaign.name} copy`.slice(0, NAME_MAX) } });
      await saveCampaignDraftFn({ data: { id: copy.id, rev: 0, value: draft.value } });
      leaving.current = true;
      await navigate({ to: "/campaigns/$campaignId", params: { campaignId: copy.id }, search: { appId: campaign.appId } });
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
        showTitle={false}
        actions={
          <>
            {badge}
            {canWrite ? (
              <>
                <DraftStatusText status={draft.status} />
                <RowMenu
                  label="Campaign options"
                  actions={[
                    { label: "Send test to me", onSelect: () => void sendTest() },
                    { label: "Undo last editor switch", hidden: !canUndo, onSelect: () => void undo() },
                    { label: "Save as a copy", onSelect: () => void saveCopy() },
                    { label: "Delete campaign", destructive: true, onSelect: () => setPanel("delete") },
                  ]}
                />
              </>
            ) : null}
            {canWrite || canSend ? (
              <Button disabled={opening || draft.status === "conflict"} onClick={() => void review()}>
                Review campaign
              </Button>
            ) : null}
          </>
        }
      />
      <DraftAlert what="campaign" status={draft.status} onReload={onReload} onCopy={() => void saveCopy()} onRetry={() => void draft.flush().catch(() => {})} />
      <UnsavedGuard when={canWrite && draft.status !== "saved"} bypass={leaving} />
      <div className="flex items-center gap-4 border-b px-4 py-2 text-sm">
        <dl className="mr-auto flex min-w-0 flex-wrap gap-x-6 gap-y-1">
          <div className="flex min-w-0 gap-2">
            <dt className="text-muted-foreground">To</dt>
            <dd className="truncate">{audienceText(campaign, options.segments)}</dd>
          </div>
        </dl>
        {canWrite ? (
          <Button variant="secondary" onClick={() => setPanel("details")}>
            Edit details
          </Button>
        ) : null}
      </div>
      <div className="min-h-0 flex-1">
        <EmailEditor draft={draft} readOnly={!canWrite} appId={campaign.appId} from={campaign.fromEmail ?? "Not set"} show={show} />
      </div>

      <CampaignDetails campaign={campaign} options={options} hookReady={hookReady} appName={appName} open={panel === "details"} onClose={() => setPanel(null)} />
      <CampaignReview campaign={campaign} options={options} hookReady={hookReady} email={email} open={panel === "review"} onClose={() => setPanel(null)} onDone={() => void router.invalidate()}
        onShow={(target) => {
          setPanel(null);
          setShow({ ...target });
        }}
      />
      <ConfirmDialog
        open={panel === "delete"}
        onOpenChange={(open) => !open && setPanel(null)}
        title={`Delete ${campaign.name}?`}
        description="The draft and its content are removed. This can't be undone."
        confirmLabel="Delete campaign"
        onConfirm={() =>
          confirmAction(() => deleteCampaignFn({ data: { id: campaign.id } }), "Campaign deleted", async () => {
            leaving.current = true;
            await navigate({ to: "/campaigns", search: { appId: campaign.appId } });
          })
        }
      />
    </div>
  );
}
