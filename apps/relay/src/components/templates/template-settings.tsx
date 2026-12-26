import { Button } from "@foundry/ui/admin/button";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { Label } from "@foundry/ui/label";
import { Switch } from "@foundry/ui/switch";
import { type FormEvent, useState } from "react";
import { updateTemplateFn } from "../../console/templates.fns";
import { TEMPLATE_NAME_MAX } from "../../shared/limits";
import type { TemplateView } from "../../shared/views";
import { FormError } from "../form/form-parts";
import { Hint } from "../form/text";
import { NameField, TextField } from "../form/text-field";
import { useSubmit } from "../lib/use-submit";

export function TemplateSettings({ template, open, onClose }: { template: TemplateView; open: boolean; onClose: () => void }) {
  return (
    <ResponsiveDialog open={open} onOpenChange={(next) => !next && onClose()} title="Template settings">
      {open ? <SettingsForm template={template} onClose={onClose} /> : null}
    </ResponsiveDialog>
  );
}

function SettingsForm({ template, onClose }: { template: TemplateView; onClose: () => void }) {
  const [name, setName] = useState(template.name);
  const [event, setEvent] = useState(template.event ?? "");
  const [locale, setLocale] = useState(template.locale);
  const [enabled, setEnabled] = useState(template.enabled);
  const { pending, error, run } = useSubmit();

  async function save(e: FormEvent) {
    e.preventDefault();
    await run(
      () => updateTemplateFn({ data: { id: template.id, patch: { name, event: event.trim() || null, locale: locale.trim() || undefined, enabled } } }),
      "Could not save these settings.",
      { success: "Settings saved", after: onClose },
    );
  }

  return (
    <form onSubmit={save} className="grid gap-4">
      <NameField id="template-name-edit" maxLength={TEMPLATE_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} />
      <Label className="font-normal">
        <Switch checked={enabled} onCheckedChange={setEnabled} />
        Enabled
      </Label>
      <Hint size="xs">When off, your app cannot send with this template.</Hint>
      <TextField id="template-event" label="Event key" value={event} onChange={(e) => setEvent(e.target.value)} />
      <TextField id="template-locale" label="Locale" value={locale} onChange={(e) => setLocale(e.target.value)} />
      <Hint size="xs">Your app sends this template when it reports this event in this locale. Most templates need no event.</Hint>
      <FormError message={error} />
      <Button type="submit" className="justify-self-end" disabled={pending || !name.trim()}>
        Save settings
      </Button>
    </form>
  );
}
