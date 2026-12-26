import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Label } from "@foundry/ui/label";
import { type FormEvent, useState } from "react";
import { updateWebhookFn } from "../../console/webhooks.fns";
import { TextField } from "../form/text-field";
import { FormActions, FormBody, FormError } from "../form/form-parts";
import { Hint, SectionTitle } from "../form/text";
import { webhookUrlForInput, webhookUrlFromInput, WEBHOOK_URL_PREFIX } from "./webhook-url";
import { WEBHOOK_EVENT_LABELS, WEBHOOK_EVENT_LIST } from "./webhook-events";
import { type WebhookEvent } from "../../shared/mail";
import { URL_MAX, WEBHOOK_ATTEMPTS_MOST, webhookRetryDelaySeconds } from "../../shared/limits";
import { useSubmit } from "../lib/use-submit";

export function WebhookUrlField({ value, onChange, hint = "Must be public. Called when a letter arrives." }: { value: string; onChange: (url: string) => void; hint?: string }) {
  return (
    <TextField
      id="webhook-url" wide
      label="URL"
      hint={hint}
      required
      autoFocus
      maxLength={URL_MAX}
      prefix={WEBHOOK_URL_PREFIX}
      placeholder="example.com/webhooks/relay"
      value={webhookUrlForInput(value)}
      onChange={(e) => onChange(webhookUrlFromInput(e.target.value))}
    />
  );
}

export function WebhookEventsField({ value, onChange }: { value: WebhookEvent[]; onChange: (events: WebhookEvent[]) => void }) {
  // One event cannot be unticked, so it is stated instead of offered as a choice.
  if (WEBHOOK_EVENT_LIST.length < 2) return null;
  return (
    <fieldset className="grid gap-2">
      <SectionTitle as="legend">Events</SectionTitle>
      {WEBHOOK_EVENT_LIST.map((ev) => (
        <Label
          key={ev}
          className="items-start gap-3 rounded-(--ui-radius-control) border border-input p-3 font-normal has-data-checked:border-ring"
        >
          <Checkbox
            checked={value.includes(ev)}
            onCheckedChange={(on) => onChange(on ? [...value, ev] : value.filter((e) => e !== ev))}
          />
          {WEBHOOK_EVENT_LABELS[ev]}
        </Label>
      ))}
      {value.length === 0 ? <Hint size="xs">Pick at least one event.</Hint> : null}
    </fieldset>
  );
}

/** The typed number of attempts, or null when it is not one Relay accepts. */
export function attemptsFrom(value: string): number | null {
  const n = Number(value);
  return value.trim() !== "" && Number.isInteger(n) && n >= 1 && n <= WEBHOOK_ATTEMPTS_MOST ? n : null;
}

function lastAttempt(attempts: number): string {
  if (attempts === 1) return "One try, no retries.";
  let minutes = 0;
  for (let n = 1; n < attempts; n++) minutes += webhookRetryDelaySeconds(n) / 60;
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return `The wait doubles each time, up to an hour. The last try is ${[h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ")} after the first.`;
}

export function WebhookAttemptsField({ value, onChange }: { value: string; onChange: (attempts: string) => void }) {
  const attempts = attemptsFrom(value);
  return (
    <TextField
      id="webhook-attempts"
      label="Attempts"
      hint={attempts === null ? undefined : lastAttempt(attempts)}
      error={attempts === null ? `Enter a whole number from 1 to ${WEBHOOK_ATTEMPTS_MOST}.` : null}
      type="number"
      inputMode="numeric"
      min={1}
      max={WEBHOOK_ATTEMPTS_MOST}
      required
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function EditWebhookForm({
  appId,
  webhook,
  done,
}: {
  appId: string;
  webhook: { id: string; url: string; events: WebhookEvent[]; maxAttempts: number };
  done: () => void;
}) {
  const [url, setUrl] = useState(webhook.url);
  const [events, setEvents] = useState<WebhookEvent[]>(webhook.events);
  const [attempts, setAttempts] = useState(String(webhook.maxAttempts));
  const maxAttempts = attemptsFrom(attempts);
  const { pending, error, run } = useSubmit();
  const same = events.length === webhook.events.length && events.every((e) => webhook.events.includes(e));
  const dirty = url !== webhook.url || !same || maxAttempts !== webhook.maxAttempts;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!dirty || events.length === 0 || maxAttempts === null) return;
    await run(async () => {
      await updateWebhookFn({
        data: { appId, id: webhook.id, ...(url !== webhook.url ? { url } : {}), ...(same ? {} : { events }), ...(maxAttempts !== webhook.maxAttempts ? { maxAttempts } : {}) },
      });
    }, "Could not update the webhook.", { success: "Webhook updated", after: done });
  }

  return (
    <FormBody onSubmit={submit}>
      <WebhookUrlField value={url} onChange={setUrl} hint="Must be public. The signing secret stays the same." />
      <WebhookEventsField value={events} onChange={setEvents} />
      <WebhookAttemptsField value={attempts} onChange={setAttempts} />
      <FormError message={error} />
      <FormActions cancel submitLabel="Save webhook" pending={pending} pendingLabel="Saving…" disabled={!dirty || events.length === 0 || maxAttempts === null} disabledReason={events.length === 0 ? "Pick at least one event." : maxAttempts === null ? "Check the number of attempts." : "Change something to save."} />
    </FormBody>
  );
}
