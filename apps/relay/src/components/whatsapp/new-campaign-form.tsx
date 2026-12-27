import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { Label } from "@foundry/ui/label";
import { Link, useNavigate } from "@tanstack/react-router";
import Phone from "lucide-react/icons/phone";
import { type FormEvent, type ReactNode, useState } from "react";
import { ChoiceField } from "../form/choice-field";
import { FormActions } from "../form/form-parts";
import { Hint } from "../form/text";
import { NameField, TextField } from "../form/text-field";
import { useCan } from "../lib/use-can";
import { useLoad } from "../lib/use-load";
import { useSubmit } from "../lib/use-submit";
import { CreatePage, FormSection } from "../page/create-page";
import { PageDenied } from "../page/page-denied";
import { type Crumb, PageHeader } from "../shell/page-header";
import { HeaderFileField } from "./header-file-field";
import { filledLook, TemplatePreview } from "./template-preview";
import { uploadCampaignFile } from "./upload-file";
import { createWhatsAppCampaignFn, fetchWhatsAppCampaignOptions, previewWhatsAppAudienceFn } from "../../console/whatsapp.fns";
import { CAMPAIGN_AHEAD_DAYS, CAMPAIGN_NAME_MAX, type CampaignValue, type WhatsAppAudience } from "../../shared/whatsapp-campaign";
import { badTemplateValue, languageName, templateNote, templateParts } from "../../shared/whatsapp-template";

type Options = NonNullable<Awaited<ReturnType<typeof fetchWhatsAppCampaignOptions>>>;
type Template = Options["templates"][number];
type Draft = { from: CampaignValue["from"]; words: string };

const EMPTY: Draft = { from: "text", words: "" };
const usable = (t: Template) => t.category !== "AUTHENTICATION" && templateNote(t) === null && !templateParts(t.components).unsupported;
const valueOf = (d: Draft): CampaignValue => (d.from === "text" ? { from: "text", text: d.words.trim() } : { from: "first_name", fallback: d.words.trim() });

type Props = { crumbs: Crumb[]; channel: ReactNode };

export function NewWhatsAppCampaign({ options, ...props }: Props & { options: Options | null }) {
  const canManage = useCan({ whatsapp: ["manage"] });
  if (!options) return <PageDenied crumbs={props.crumbs} />;
  if (options.numbers.length === 0)
    return (
      <>
        <PageHeader crumbs={props.crumbs} />
        <div className="grid gap-6 px-4 pb-4">
          {props.channel}
          <EmptyState
            icon={Phone}
            title="No WhatsApp number yet"
            description={canManage ? "Connect a WhatsApp account to send campaigns from its numbers." : "Ask an owner or admin to share a number with you."}
            action={canManage ? <Button variant="outline" render={<Link to="/settings/whatsapp/connect" />}>Connect account</Button> : undefined}
          />
        </div>
      </>
    );
  return <CampaignForm options={options} {...props} />;
}

function CampaignForm({ options, crumbs, channel }: Props & { options: Options }) {
  const navigate = useNavigate();
  const { pending, run } = useSubmit();
  const [numberId, setNumberId] = useState(options.numbers[0].id);
  const number = options.numbers.find((n) => n.id === numberId) ?? options.numbers[0];
  const templates = options.templates.filter((t) => t.accountId === number.accountId && usable(t));
  const segments = options.segments.filter((s) => s.appId === number.appId);
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState("");
  const template = templates.find((t) => t.id === templateId) ?? templates[0];
  const parts = template ? templateParts(template.components) : null;
  // By template and place, so a value never lands in another template.
  const [values, setValues] = useState<Record<string, Draft>>({});
  const [file, setFile] = useState<File | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const segmentIds = picked.filter((id) => segments.some((s) => s.id === id));
  const [mode, setMode] = useState<"now" | "at">("now");
  const [when, setWhen] = useState("");
  const [audience, setAudience] = useState<WhatsAppAudience | null>(null);
  useLoad(segmentIds.length > 0 ? () => previewWhatsAppAudienceFn({ data: { numberId, segmentIds } }) : null, [numberId, segmentIds.join()], {
    onData: (a) => setAudience(a ?? null),
    onError: () => setAudience(null),
    fallback: "Could not count the people.",
  });

  const slot = (place: string) => `${template?.id}:${place}`;
  const draft = (place: string) => values[slot(place)] ?? EMPTY;
  const setDraft = (place: string, change: Partial<Draft>) => setValues((v) => ({ ...v, [slot(place)]: { ...draft(place), ...change } }));
  const media = parts?.header && parts.header.kind !== "text" ? parts.header.kind : null;
  const asksHeader = parts?.header?.kind === "text" && parts.header.names.length > 0;
  const buttons = parts?.buttons.filter((b) => b.needs) ?? [];
  const places = [...(asksHeader ? ["header"] : []), ...(parts?.bodyNames.map((n) => `body-${n}`) ?? []), ...buttons.map((_, i) => `button-${i}`)];
  const shown = (place: string) => (draft(place).from === "first_name" ? "Mei" : draft(place).words);

  function problem(): string | null {
    if (!name.trim()) return "Enter a name first.";
    if (!template) return "Choose a template first.";
    if (media && !file) return "Choose a file for the header first.";
    if (places.some((p) => badTemplateValue(draft(p).words))) return "Fill in every value of the template first.";
    if (segmentIds.length === 0) return "Choose a segment first.";
    if (audience?.reachable === 0) return "No one on these segments can get this message.";
    return mode === "at" && !when ? "Pick a date and time first." : null;
  }
  const wrong = problem();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (wrong || !template || !parts) return;
    let id = "";
    await run(
      async () => {
        const at = mode === "at" ? new Date(when).getTime() : undefined;
        if (at !== undefined && !(at > Date.now() && at <= Date.now() + CAMPAIGN_AHEAD_DAYS * 86_400_000)) throw new Error("whatsapp_campaign_time");
        const mediaId = media && file ? (await uploadCampaignFile(numberId, file)).mediaId : undefined;
        ({ id } = await createWhatsAppCampaignFn({
          data: {
            numberId,
            name: name.trim(),
            template: { name: template.name, language: template.language },
            header: asksHeader ? valueOf(draft("header")) : undefined,
            variables: parts.bodyNames.map((n) => valueOf(draft(`body-${n}`))),
            buttons: buttons.map((_, i) => valueOf(draft(`button-${i}`))),
            mediaId,
            segmentIds,
            at,
          },
        }));
      },
      mode === "now" ? "Could not send this campaign." : "Could not schedule this campaign.",
      {
        success: mode === "now" ? "Campaign sending" : "Campaign scheduled",
        invalidate: false,
        after: () => navigate({ to: "/campaigns/whatsapp/$campaignId", params: { campaignId: id } }),
      },
    );
  }

  const valueField = (place: string, label: string, hint?: string) => (
    <ValueField key={slot(place)} id={`campaign-${place}`} label={label} hint={hint} draft={draft(place)} onChange={(change) => setDraft(place, change)} />
  );
  return (
    <CreatePage
      crumbs={crumbs}
      description="Meta charges you for each message it delivers."
      onSubmit={submit}
      actions={
        <FormActions
          onCancel={() => void navigate({ to: "/campaigns" })}
          submitLabel={mode === "now" ? "Send campaign" : "Schedule campaign"}
          pending={pending}
          pendingLabel={mode === "now" ? "Sending…" : "Scheduling…"}
          disabled={wrong !== null}
          disabledReason={wrong ?? undefined}
        />
      }
    >
      <FormSection title="Details">
        {channel}
        <NameField id="campaign-name" hint="Only your team sees it." maxLength={CAMPAIGN_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} />
        {options.numbers.length > 1 ? (
          <ChoiceField id="campaign-number" label="Send from" value={numberId} onChange={setNumberId} options={options.numbers.map((n) => ({ value: n.id, label: n.phone }))} />
        ) : null}
      </FormSection>
      <FormSection title="Message">
        {!template || !parts ? (
          <div className="grid justify-items-start gap-3">
            <Hint>This number has no approved templates to send.</Hint>
            <Button variant="outline" render={<Link to="/templates/whatsapp" />}>View templates</Button>
          </div>
        ) : (
          <>
            <ChoiceField
              id="campaign-template"
              label="Template"
              value={template.id}
              onChange={(id) => {
                setTemplateId(id);
                setFile(null);
              }}
              options={templates.map((t) => ({ value: t.id, label: t.name, description: languageName(t.language) }))}
            />
            {asksHeader ? valueField("header", "Header") : null}
            {media ? <HeaderFileField id="campaign-file" kind={media} file={file} onChange={setFile} disabled={pending} /> : null}
            {parts.bodyNames.map((n) => valueField(`body-${n}`, `Value for {{${n}}}`))}
            {buttons.map((b, i) => valueField(`button-${i}`, b.needs === "url" ? `End of the link for "${b.text}"` : `Code for "${b.text}"`, b.needs === "url" ? (b.url ?? undefined) : undefined))}
            <TemplatePreview look={filledLook(parts, shown("header"), parts.bodyNames.map((n) => shown(`body-${n}`)))} />
          </>
        )}
      </FormSection>
      <FormSection title="People" description="Only contacts with a phone number who agreed to WhatsApp get the message.">
        <fieldset className="grid max-h-60 min-w-0 gap-2 overflow-y-auto">
          <legend className="sr-only">Segments</legend>
          {segments.length === 0 ? <Hint>No segments in this app yet.</Hint> : null}
          {segments.map((s) => (
            <Label key={s.id} className="min-w-0 font-normal">
              <Checkbox checked={segmentIds.includes(s.id)} onCheckedChange={(on) => setPicked((ids) => (on === true ? [...ids, s.id] : ids.filter((x) => x !== s.id)))} />
              <span className="min-w-0 wrap-anywhere">{s.name}</span>
            </Label>
          ))}
        </fieldset>
        {segmentIds.length > 0 && audience ? <Hint>{audienceText(audience)}</Hint> : null}
      </FormSection>
      <FormSection title="Time">
        <ChoiceField
          id="campaign-when"
          label="When to send"
          value={mode}
          onChange={(v) => setMode(v as "now" | "at")}
          options={[{ value: "now", label: "Now" }, { value: "at", label: "Later" }]}
        />
        {mode === "at" ? (
          <TextField
            id="campaign-time"
            label="Send time"
            hint={`Up to ${CAMPAIGN_AHEAD_DAYS} days ahead. Times are in your time zone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}.`}
            type="datetime-local"
            required
            value={when}
            onChange={(e) => setWhen(e.target.value)}
          />
        ) : null}
      </FormSection>
    </CreatePage>
  );
}

const audienceText = ({ members, reachable, optedOut }: WhatsAppAudience) => {
  const never = members - reachable - optedOut;
  return [
    `${reachable} of ${members} will get it.`,
    never > 0 ? `${never} ${never === 1 ? "has" : "have"} no phone number or did not agree to WhatsApp.` : null,
    optedOut > 0 ? `${optedOut} opted out.` : null,
  ]
    .filter(Boolean)
    .join(" ");
};

function ValueField({ id, label, hint, draft, onChange }: { id: string; label: string; hint?: string; draft: Draft; onChange: (change: Partial<Draft>) => void }) {
  const named = draft.from === "first_name";
  return (
    <>
      <ChoiceField
        id={`${id}-from`}
        label={label}
        hint={hint}
        value={draft.from}
        onChange={(from) => onChange({ from: from as Draft["from"] })}
        options={[{ value: "text", label: "Same text for everyone" }, { value: "first_name", label: "First name" }]}
      />
      <TextField id={id} label={named ? "When there is no first name" : "Text"} placeholder={named ? "there" : undefined} maxLength={1024} value={draft.words} onChange={(e) => onChange({ words: e.target.value })} />
    </>
  );
}
