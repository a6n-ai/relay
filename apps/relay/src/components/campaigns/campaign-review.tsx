import type { ShowTarget } from "@foundry/editor/client";
import { Button } from "@foundry/ui/admin/button";
import { Note, NoteContent } from "@foundry/ui/admin/note";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { toast } from "@foundry/ui/admin/toast";
import { withFooter } from "@relay/email/footer";
import { useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { previewAudienceFn, setPostalAddressFn } from "../../console/campaigns.fns";
import { campaignProblems } from "../../shared/campaign-problems";
import type { CampaignView } from "../../shared/views";
import { EmailReview, type useEmailChecks } from "../email-editor/email-review";
import { FormError } from "../form/form-parts";
import { TextField } from "../form/text-field";
import { errorText } from "../lib/error-text";
import { useCan } from "../lib/use-can";
import { useLoad } from "../lib/use-load";
import type { CampaignOptions } from "./campaign-editor";
import { PROBLEM_LABEL } from "./campaign-problems";
import { ScheduleForm } from "./schedule-form";

type Audience = Awaited<ReturnType<typeof previewAudienceFn>>;
type Props = { campaign: CampaignView; options: CampaignOptions; hookReady: boolean; email: ReturnType<typeof useEmailChecks>; onShow: (target: ShowTarget) => void; onDone: () => void };

/** Opened only after the draft is saved and the page reloaded, so everything here judges what will be sent. */
export function CampaignReview({ open, onClose, ...props }: Props & { open: boolean; onClose: () => void }) {
  return (
    <ResponsiveDialog open={open} onOpenChange={(next) => !next && onClose()} title="Review campaign">
      {open ? <Review {...props} /> : null}
    </ResponsiveDialog>
  );
}

function Review({ campaign, options, hookReady, email, onShow, onDone }: Props) {
  const canSend = useCan({ campaign: ["send"] });
  const [loaded, setLoaded] = useState<{ audience: Audience } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useLoad(
    async () => ({ audience: await previewAudienceFn({ data: { id: campaign.id } }) }),
    [campaign.id],
    { onData: setLoaded, onError: setError, fallback: "Could not check this campaign." },
  );
  // Judged as it will be sent: scheduling adds the footer it lacks.
  const problems = campaignProblems({ ...campaign, ...withFooter(campaign), hookReady }, options.postalAddress);
  const audience = loaded?.audience;

  return (
    <div className="grid gap-4">
      {problems.length > 0 ? (
        <Note variant="warning" className="items-start">
          <NoteContent className="grid gap-2">
            <p className="font-medium">Before it can be sent</p>
            <ul className="grid list-disc gap-1 pl-5">
              {problems.map((p) => (
                // Scheduling puts the address in the email, so only the address itself can be missing here.
                <li key={p}>{p === "postal_address_missing" ? "Add your postal address" : PROBLEM_LABEL[p]}</li>
              ))}
            </ul>
          </NoteContent>
        </Note>
      ) : null}
      {problems.includes("postal_address_missing") ? <PostalAddress saved={options.postalAddress} /> : null}
      <EmailReview checks={email.checks} onShow={onShow} />
      {audience ? (
        <p className="text-muted-foreground text-sm tabular-nums">
          {audience.sendable} will receive this ({audience.suppressed} suppressed, {audience.lapsed} without current consent).
        </p>
      ) : null}
      {loaded === null && !error ? <p role="status" className="text-muted-foreground text-sm">Counting who will receive it…</p> : null}
      <FormError message={error} />
      {canSend && problems.length === 0 && loaded && email.checks.state !== "loading" && !email.blocked ? <ScheduleForm campaignId={campaign.id} done={onDone} /> : null}
    </div>
  );
}

function PostalAddress({ saved }: { saved: string | null }) {
  const router = useRouter();
  const canSettings = useCan({ settings: ["write"] });
  const [address, setAddress] = useState(saved ?? "");
  if (!canSettings) return null;
  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      await setPostalAddressFn({ data: { address } });
      toast.success("Postal address saved");
      await router.invalidate();
    } catch (err) {
      toast.error(errorText(err, "Could not save the postal address."));
    }
  }
  return (
    <form onSubmit={save} className="grid gap-2">
      <TextField id="campaign-postal" wide label="Postal address" value={address} onChange={(e) => setAddress(e.target.value)} />
      <Button type="submit" variant="secondary" className="justify-self-end" disabled={!address.trim()}>
        Save address
      </Button>
    </form>
  );
}
