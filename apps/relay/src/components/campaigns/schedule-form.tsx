import { TextField } from "../form/text-field";
import { showError, toast } from "@foundry/ui/admin/toast";
import { type FormEvent, useState } from "react";
import { scheduleCampaignFn } from "../../console/campaigns.fns";
import { ChoiceControl } from "../form/choice-field";
import { Field } from "../form/field";
import { FormBody, FormActions } from "../form/form-parts";
import { useSubmit } from "../lib/use-submit";

// The datetime-local value is read as the browser's local time, so Date gives the UTC instant the server stores.
export function ScheduleForm({
  campaignId,
  done,
}: {
  campaignId: string;
  done: () => void;
}) {
  const [mode, setMode] = useState<"now" | "at">("now");
  const [when, setWhen] = useState("");
  const [whenError, setWhenError] = useState<string | null>(null);
  const { pending, run } = useSubmit();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  async function submit(event: FormEvent) {
    event.preventDefault();
    const at = mode === "now" ? Date.now() : new Date(when).getTime();
    if (!Number.isFinite(at)) {
      setWhenError("Pick a date and time.");
      showError("Pick a date and time.");
      return;
    }
    if (mode === "at" && at <= Date.now()) {
      setWhenError("Pick a time in the future.");
      showError("Pick a time in the future.");
      return;
    }
    await run(async () => {
      await scheduleCampaignFn({ data: { id: campaignId, at } });
      toast.success(mode === "now" ? "Campaign sending" : "Campaign scheduled");
      done();
    }, mode === "now" ? "Could not send this campaign." : "Could not schedule this campaign.");
  }
  return (
    <FormBody onSubmit={submit}>
      <Field id="schedule-mode" label="When to send" hideLabel>
      <ChoiceControl
        id="schedule-mode"
        labelledBy="schedule-mode-label"
        autoFocus
        mode="select"
        value={mode}
        onChange={(v) => {
          setMode(v as "now" | "at");
          setWhenError(null);
        }}
        options={[
          { value: "now", label: "Now" },
          { value: "at", label: "Later" },
        ]}
      />
      </Field>
      {mode === "at" ? (
        <TextField
          id="schedule-time"
          label="Send time"
          hint={`Times are in your time zone: ${zone}.`}
          type="datetime-local"
          value={when}
          error={whenError}
          onClearError={() => setWhenError(null)}
          required
          onChange={(e) => setWhen(e.target.value)}
        />
      ) : null}
      <FormActions
        pending={pending}
        pendingLabel={mode === "now" ? "Sending…" : "Scheduling…"}
        submitLabel={mode === "now" ? "Send campaign" : "Schedule campaign"}
        disabled={mode === "at" && !when}
        disabledReason="Pick a date and time first."
      />
    </FormBody>
  );
}
