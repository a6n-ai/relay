import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@foundry/ui/dialog";
import { type FormEvent, useId, useState } from "react";
import { updateCampaignFn } from "../../console/campaigns.fns";
import { LABEL_MAX } from "../../shared/limits";
import { FormActions, FormBody, FormError } from "../form/form-parts";
import { TextField } from "../form/text-field";
import { useSubmit } from "../lib/use-submit";

export const splitTags = (text: string): string[] => [...new Set(text.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))];

// Opened from a row menu, so the parent owns open state. Works on a sent campaign too.
export function EditLabelsDialog({
  campaign,
  sections,
  onOpenChange,
}: {
  campaign: { id: string; name: string; section: string | null; tags: string[] };
  sections: string[];
  onOpenChange: (open: boolean) => void;
}) {
  const [section, setSection] = useState(campaign.section ?? "");
  const [tags, setTags] = useState(campaign.tags.join(", "));
  const { pending, error, run } = useSubmit();
  const listId = useId();
  const dirty = section.trim() !== (campaign.section ?? "") || splitTags(tags).join(",") !== campaign.tags.join(",");

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(
      () => updateCampaignFn({ data: { id: campaign.id, patch: { section: section.trim() || null, tags: splitTags(tags) } } }),
      "Could not save labels.",
      { success: "Labels saved", description: campaign.name, after: () => onOpenChange(false) },
    );
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Labels for {campaign.name}</DialogTitle>
        </DialogHeader>
        <FormBody onSubmit={submit}>
          <TextField
            id="labels-section"
            label="Section"
            hint="Type a new name to create a section."
            list={listId}
            maxLength={LABEL_MAX}
            autoFocus
            value={section}
            onChange={(e) => setSection(e.target.value)}
          />
          <datalist id={listId}>
            {sections.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <TextField id="labels-tags" label="Tags" hint="Separate tags with commas." wide value={tags} onChange={(e) => setTags(e.target.value)} />
          <FormError message={error} />
          <FormActions cancel submitLabel="Save labels" pending={pending} pendingLabel="Saving…" disabled={!dirty} disabledReason="Change the section or tags to save" />
        </FormBody>
      </DialogContent>
    </Dialog>
  );
}
