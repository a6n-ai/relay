import { Button } from "@foundry/ui/admin/button";
import { NameField, TextField } from "../form/text-field";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Label } from "@foundry/ui/label";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter, useNavigate } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useRef, useState } from "react";
import {
  deleteCampaignFn,
  previewAudienceFn,
  setPostalAddressFn,
  testSendCampaignFn,
  updateCampaignFn,
} from "../../console/campaigns.fns";
import { withFooter } from "@relay/email/footer";
import { campaignProblems } from "../../shared/campaign-problems";
import { baselineFrom, isDirty } from "./campaign-dirty";
import { DangerCard } from "../page/danger-card";
import { PROBLEM_LABEL } from "./campaign-problems";
import { ChoiceField } from "../form/choice-field";
import { SenderField } from "../form/sender-field";
import { ContentFields } from "./content-fields";
import { LetterPreview } from "./letter-preview";
import { Note, NoteContent } from "@foundry/ui/admin/note";
import { type Crumb, PageHeader } from "../shell/page-header";
import { errorText } from "../lib/error-text";
import { ScheduleDialog } from "./schedule-dialog";
import { SettingsCard } from "../page/settings-card";
import { UnsavedGuard } from "../page/unsaved-guard";
import { useCan } from "../lib/use-can";
import { FormError, FormActions, FormBody, FormPanel } from "../form/form-parts";
import { Hint } from "../form/text";
import { FixedField } from "../form/fixed-field";
import { type CampaignView, type ListView } from "../../shared/views";
import { useLoad } from "../lib/use-load";
import { confirmAction } from "../lib/run-action";

type CampaignOptions = { senders: string[]; lists: ListView[]; postalAddress: string | null };

export function CampaignEditor({
  campaign,
  options,
  hookReady,
  appName,
  crumbs,
  badge,
}: {
  campaign: CampaignView;
  options: CampaignOptions;
  hookReady: boolean;
  appName: string;
  crumbs: Crumb[];
  badge: ReactNode;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const canWrite = useCan({ campaign: ["write"] });
  const canSend = useCan({ campaign: ["send"] });
  const canSettings = useCan({ settings: ["write"] });
  const [name, setName] = useState(campaign.name);
  const [from, setFrom] = useState(campaign.fromEmail ?? "");
  const [subject, setSubject] = useState(campaign.subject);
  const [html, setHtml] = useState(campaign.html);
  const [text, setText] = useState(campaign.text);
  const [listIds, setListIds] = useState(campaign.listIds);
  const [audienceKind, setAudienceKind] = useState(campaign.audienceKind);
  const [audienceQuery, setAudienceQuery] = useState(campaign.audienceQuery ?? "");
  const [audience, setAudience] = useState<{ sendable: number; suppressed: number; lapsed: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [address, setAddress] = useState(options.postalAddress ?? "");
  const savedFrom = campaign.fromEmail ?? "";
  const dirty =
    name.trim() !== campaign.name ||
    isDirty(
    {
      from: baselineFrom(campaign.fromEmail, options.senders),
      subject: campaign.subject,
      html: campaign.html,
      text: campaign.text,
      audienceKind: campaign.audienceKind,
      audienceQuery: campaign.audienceQuery,
      listIds: campaign.listIds,
    },
    { from, subject, html, text, audienceKind, listIds, audienceQuery: audienceQuery.trim() || null },
  );
  // A synthesized single-sender baseline keeps the editor clean on load, but the row still needs that From saved.
  const unsaved = dirty || from !== savedFrom;
  const leaving = useRef(false);

  const savedLists = campaign.listIds.join(",");
  useLoad(() => previewAudienceFn({ data: { id: campaign.id } }), [campaign.id, savedLists], {
    onData: (a) => setAudience(a ?? null),
    onError: (copy) => {
      setAudience(null);
      setError(copy);
    },
    fallback: "Could not count the audience.",
  });

  const problems = campaignProblems(
    {
      fromEmail: campaign.fromEmail,
      subject: campaign.subject,
      // Judged as it will be sent: scheduling adds the footer it lacks.
      ...withFooter(campaign),
      listIds: campaign.listIds,
      audienceKind: campaign.audienceKind,
      hookReady,
    },
    options.postalAddress,
  );

  async function persist(): Promise<string | null> {
    setPending(true);
    setError(null);
    try {
      await updateCampaignFn({
        data: {
          id: campaign.id,
          patch: {
            name: name.trim(),
            fromEmail: from || null,
            subject,
            html,
            text,
            listIds,
            audienceKind,
            audienceQuery: audienceQuery.trim() || null,
          },
        },
      });
      toast.success("Campaign saved");
      await router.invalidate();
      return null;
    } catch (err) {
      const message = errorText(err, "Could not save this campaign.");
      setError(message);
      return message;
    } finally {
      setPending(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    await persist();
  }

  // Preview, test send and schedule read the saved row, so they save unsaved edits first.
  const saveFirst = (): Promise<string | null> => (unsaved ? persist() : Promise.resolve(null));

  async function sendTest() {
    if (await saveFirst()) return;
    try {
      const result = await testSendCampaignFn({ data: { id: campaign.id } });
      if (result.status === "suppressed") toast.error("Your address is suppressed");
      else if (result.status === "failed") toast.error("The test could not be sent");
      else toast.success("Test sent to your email");
    } catch (err) {
      toast.error(errorText(err, "Could not send the test."));
    }
  }

  async function remove() {
    await confirmAction(() => deleteCampaignFn({ data: { id: campaign.id } }), "Campaign deleted", () => {
      leaving.current = true;
      return navigate({ to: "/campaigns", search: { appId: campaign.appId } });
    });
  }

  async function savePostalAddress(event: FormEvent) {
    event.preventDefault();
    try {
      await setPostalAddressFn({ data: { address } });
      toast.success("Postal address saved");
      await router.invalidate();
    } catch (err) {
      toast.error(errorText(err, "Could not save the postal address."));
    }
  }

  const schedule = canSend ? (
    problems.length === 0 ? (
      <ScheduleDialog campaignId={campaign.id} recipients={audience?.sendable ?? null} beforeSubmit={saveFirst} onDone={() => router.invalidate()} />
    ) : (
      <Button disabled>Send campaign</Button>
    )
  ) : null;

  return (
    <>
      <PageHeader
        crumbs={crumbs}
        badge={badge}
        actions={
          canWrite || schedule ? (
            <>
              {canWrite ? (
                <Button type="submit" form="campaign-form" variant="outline" disabled={pending || !unsaved || !name.trim()}>
                  Save campaign
                </Button>
              ) : null}
              {canWrite ? (
                <Button variant="outline" onClick={sendTest}>
                  Send test to me
                </Button>
              ) : null}
              {schedule}
            </>
          ) : undefined
        }
      />
      <UnsavedGuard when={dirty} bypass={leaving} />

      <div className="grid grid-cols-1 gap-4 px-4 pb-4 lg:grid-cols-2 lg:items-start">
        <form id="campaign-form" onSubmit={save} className="grid min-w-0 gap-4">
          <SettingsCard title="Content">
            <FormBody as="div">
              <NameField id="campaign-name" value={name} disabled={!canWrite} onChange={(e) => setName(e.target.value)} />
              <FixedField label="App" value={appName} hint="To use another app, create a new campaign there." />
              {canWrite ? (
                <SenderField
                  id="campaign-from"
                  appId={campaign.appId}
                  senders={options.senders.map((s) => ({ value: s, label: s }))}
                  value={from}
                  onChange={setFrom}
                />
              ) : (
                <FixedField label="Send from" value={from || "Not set"} hint="You do not have permission to change this." />
              )}
              <ContentFields
                value={{ subject, html, text }}
                onChange={(next) => {
                  setSubject(next.subject);
                  setHtml(next.html);
                  setText(next.text);
                }}
                dataFields={campaign.audienceKind === "hook"}
                disabled={!canWrite}
              />
              <FormError message={error} />
            </FormBody>
          </SettingsCard>

          <SettingsCard title="Audience">
            <fieldset className="grid min-w-0 grid-cols-1 gap-2">
              <ChoiceField
                id="campaign-audience"
                label="Audience"
                hideLabel
                value={audienceKind}
                onChange={(v) => canWrite && setAudienceKind(v as "lists" | "hook")}
                options={[
                  { value: "lists", label: "Lists", description: "Send to the contacts on the lists you pick.", disabled: !canWrite },
                  {
                    value: "hook",
                    label: "App audience",
                    description: hookReady ? "Ask the app who should receive it." : "Connect an app audience in the app's Settings tab to use this.",
                    disabled: !canWrite || !hookReady,
                  },
                ]}
              />
              {audienceKind === "hook" ? (
                <>
                  <TextField
                    id="campaign-audience-query"
                    label="Audience filter"
                    hint="Counted when it sends"
                    value={audienceQuery}
                    disabled={!canWrite}
                    onChange={(e) => setAudienceQuery(e.target.value)}
                  />
                </>
              ) : (
                <>
                  {options.lists.length === 0 ? <Hint>No lists in this app yet.</Hint> : null}
                  {options.lists.map((l) => (
                    <Label key={l.id} className="min-w-0 font-normal">
                      <Checkbox
                        checked={listIds.includes(l.id)}
                        disabled={!canWrite}
                        onCheckedChange={(on) =>
                          setListIds((ids) => (on === true ? [...ids, l.id] : ids.filter((x) => x !== l.id)))
                        }
                      />
                      <span className="min-w-0 wrap-anywhere">{l.name}</span>
                    </Label>
                  ))}
                  {audience ? (
                    <p className="text-sm text-muted-foreground tabular-nums">
                      {audience.sendable} will receive this ({audience.suppressed} suppressed, {audience.lapsed} without current consent)
                    </p>
                  ) : null}
                </>
              )}
            </fieldset>
          </SettingsCard>
        </form>

        <aside aria-label="Preview and checks" className="grid min-w-0 gap-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto">
          <Note variant={problems.length === 0 ? "success" : "warning"} className="items-start">
            <NoteContent className="grid gap-2">
              {problems.length === 0 ? (
                <p>Ready to send.</p>
              ) : (
                <>
                  <p className="font-medium">Before it can be sent</p>
                  <ul className="grid list-disc gap-1 pl-5">
                    {problems.map((p) => (
                      <li key={p}>{PROBLEM_LABEL[p]}</li>
                    ))}
                  </ul>
                </>
              )}
              {problems.includes("postal_address_missing") && canSettings ? (
                <form onSubmit={savePostalAddress} className="grid gap-2">
                  <TextField id="campaign-postal" wide label="Postal address" value={address} onChange={(e) => setAddress(e.target.value)} />
                  <FormActions>
                    <Button type="submit" variant="outline" disabled={!address.trim()}>
                      Save address
                    </Button>
                  </FormActions>
                </form>
              ) : null}
            </NoteContent>
          </Note>
          <LetterPreview subject={subject} {...withFooter({ html, text })} />
        </aside>
      </div>

      {canWrite ? (
      <FormPanel>
          <DangerCard
            title="Delete this campaign"
            description="The draft and its content are removed. This can't be undone."
            buttonLabel="Delete campaign"
            confirmTitle={`Delete ${campaign.name}?`}
            onConfirm={remove}
          />
      </FormPanel>
      ) : null}
    </>
  );
}
