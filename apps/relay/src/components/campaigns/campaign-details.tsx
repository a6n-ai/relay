import { Checkbox } from "@foundry/ui/admin/checkbox";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { Label } from "@foundry/ui/label";
import { type FormEvent, useState } from "react";
import { updateCampaignFn } from "../../console/campaigns.fns";
import type { CampaignView } from "../../shared/views";
import { ChoiceField } from "../form/choice-field";
import { FixedField } from "../form/fixed-field";
import { FormActions } from "../form/form-parts";
import { SenderField } from "../form/sender-field";
import { Hint } from "../form/text";
import { NameField, TextField } from "../form/text-field";
import { useSubmit } from "../lib/use-submit";
import type { CampaignOptions } from "./campaign-editor";
import { TopicField } from "./topic-form";

type Props = { campaign: CampaignView; options: CampaignOptions; hookReady: boolean; appName: string };

/** The name, who it is from and who gets it. The email itself is saved by the editor. */
export function CampaignDetails({ open, onClose, ...props }: Props & { open: boolean; onClose: () => void }) {
  return (
    <ResponsiveDialog open={open} onOpenChange={(next) => !next && onClose()} title="Campaign details">
      {open ? <DetailsForm {...props} onClose={onClose} /> : null}
    </ResponsiveDialog>
  );
}

function DetailsForm({ campaign, options, hookReady, appName, onClose }: Props & { onClose: () => void }) {
  const [name, setName] = useState(campaign.name);
  const [from, setFrom] = useState(campaign.fromEmail ?? "");
  const [segmentIds, setSegmentIds] = useState(campaign.segmentIds);
  const [audienceKind, setAudienceKind] = useState(campaign.audienceKind);
  const [audienceQuery, setAudienceQuery] = useState(campaign.audienceQuery ?? "");
  const [topicId, setTopicId] = useState(campaign.topicId);
  const { pending, run } = useSubmit();

  async function save(event: FormEvent) {
    event.preventDefault();
    const patch = { name: name.trim(), fromEmail: from || null, topicId, segmentIds, audienceKind, audienceQuery: audienceQuery.trim() || null };
    await run(() => updateCampaignFn({ data: { id: campaign.id, patch } }), "Could not save these details.", { success: "Details saved", after: onClose });
  }

  return (
    <form onSubmit={save} className="grid gap-4">
      <NameField id="campaign-name" value={name} onChange={(e) => setName(e.target.value)} />
      <FixedField label="App" value={appName} hint="To use another app, create a new campaign there." />
      <SenderField id="campaign-from" appId={campaign.appId} senders={options.senders.map((s) => ({ value: s, label: s }))} value={from} onChange={setFrom} />
      <TopicField id="campaign-topic" topics={options.topics} value={topicId} onChange={setTopicId} />
      <ChoiceField
        id="campaign-audience"
        label="Audience"
        value={audienceKind}
        onChange={(v) => setAudienceKind(v as "segments" | "hook")}
        options={[
          { value: "segments", label: "Segments", description: "Send to the contacts on the segments you pick." },
          {
            value: "hook",
            label: "Customer source",
            description: hookReady ? "Ask the app who should receive it." : "Connect an app audience in the app's settings first.",
            disabled: !hookReady,
          },
        ]}
      />
      {audienceKind === "hook" ? (
        <TextField id="campaign-audience-query" label="Audience filter" hint="Counted when it sends" value={audienceQuery} onChange={(e) => setAudienceQuery(e.target.value)} />
      ) : (
        <fieldset className="grid max-h-60 min-w-0 gap-2 overflow-y-auto">
          <legend className="sr-only">Segments</legend>
          {options.segments.length === 0 ? <Hint>No segments in this app yet.</Hint> : null}
          {options.segments.map((l) => (
            <Label key={l.id} className="min-w-0 font-normal">
              <Checkbox checked={segmentIds.includes(l.id)} onCheckedChange={(on) => setSegmentIds((ids) => (on === true ? [...ids, l.id] : ids.filter((x) => x !== l.id)))} />
              <span className="min-w-0 wrap-anywhere">{l.name}</span>
            </Label>
          ))}
        </fieldset>
      )}
      <FormActions pending={pending} pendingLabel="Saving…" submitLabel="Save details" disabled={!name.trim()} disabledReason="Add a name first." />
    </form>
  );
}
