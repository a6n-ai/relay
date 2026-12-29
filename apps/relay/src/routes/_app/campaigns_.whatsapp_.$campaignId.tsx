import { Button } from "../../components/kit/button";
import { Description, DescriptionList } from "../../components/kit/description";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { SectionTitle } from "../../components/form/text";
import { confirmAction, runAction } from "../../components/lib/run-action";
import { shellCache } from "../../components/lib/shell-cache";
import { useCan } from "../../components/lib/use-can";
import { useLive } from "../../components/lib/use-live";
import { ConfirmDialog } from "../../components/page/confirm-dialog";
import { PageDenied } from "../../components/page/page-denied";
import { DetailSkeleton } from "../../components/page/page-skeleton";
import { StatusBadge } from "../../components/page/status-badge";
import { type Crumb, PageHeader } from "../../components/shell/page-header";
import { CampaignNumbers } from "../../components/whatsapp/campaign-numbers";
import { cancelWhatsAppCampaignFn, fetchWhatsAppCampaign, pauseWhatsAppCampaignFn, resumeWhatsAppCampaignFn } from "../../console/whatsapp.fns";
import { copyOf } from "../../shared/errors";

const crumb: Crumb = { label: "Campaigns", to: "/campaigns" };

export const Route = createFileRoute("/_app/campaigns_/whatsapp_/$campaignId")({
  loader: ({ params }) => fetchWhatsAppCampaign({ data: { id: params.campaignId } }),
  pendingComponent: DetailSkeleton,
  component: WhatsAppCampaignPage,
});

function WhatsAppCampaignPage() {
  const page = Route.useLoaderData();
  const router = useRouter();
  const canSend = useCan({ campaign: ["send"] });
  useLive("whatsapp", () => {
    shellCache.keepOnce();
    return router.invalidate();
  });
  if (!page) return <PageDenied crumbs={[crumb]} />;
  if ("missing" in page) return <PageDenied crumbs={[crumb]} reason="not-found" label="Campaign" />;
  const { campaign } = page;
  const { id, name, status, failures } = campaign;
  const act = (action: () => Promise<unknown>, success: string) => runAction(action, success, () => router.invalidate());
  const canAct = canSend && (status === "scheduled" || status === "sending" || status === "paused");
  return (
    <>
      <PageHeader description="A WhatsApp message to a segment, and how it went."
        crumbs={[crumb, { label: name }]}
        badge={<StatusBadge status={status} />}
        actions={
          canAct ? (
            <>
              {status === "paused" ? (
                <Button variant="outline" onClick={() => void act(() => resumeWhatsAppCampaignFn({ data: { id } }), "Campaign resumed")}>
                  Resume campaign
                </Button>
              ) : (
                <Button variant="outline" onClick={() => void act(() => pauseWhatsAppCampaignFn({ data: { id } }), "Campaign paused")}>
                  Pause campaign
                </Button>
              )}
              <ConfirmDialog
                trigger="Cancel campaign"
                title={`Cancel ${name}?`}
                dismissLabel="Keep campaign"
                description="Messages not yet sent will not be sent. Messages already sent stay with your customers."
                confirmLabel="Cancel campaign"
                onConfirm={() => confirmAction(() => cancelWhatsAppCampaignFn({ data: { id } }), "Campaign cancelled", () => router.invalidate())}
              />
            </>
          ) : undefined
        }
      />
      <div className="grid gap-6 px-4 pb-4">
        <CampaignNumbers campaign={campaign} />
        {failures.length > 0 ? (
          <section aria-label="Why messages failed" className="grid gap-2">
            <SectionTitle>Why messages failed</SectionTitle>
            <DescriptionList>
              {failures.map((f) => (
                <Description key={f.error ?? ""} title={`${f.people} ${f.people === 1 ? "person" : "people"}`} content={(f.error && copyOf(f.error)) || f.error || "Meta gave no reason."} />
              ))}
            </DescriptionList>
          </section>
        ) : null}
        <DescriptionList>
          <Description title="Sent from" content={campaign.phone} />
          <Description title="Segments" content={campaign.segmentNames.join(", ") || "Deleted since"} />
          <Description title="Template" content={campaign.templateName} />
          <Description title="Message" content={<span className="whitespace-pre-wrap wrap-anywhere">{campaign.preview}</span>} />
        </DescriptionList>
      </div>
    </>
  );
}
