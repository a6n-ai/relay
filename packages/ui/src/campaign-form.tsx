import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { withFooter } from "@relay/email/footer";
import { htmlToText } from "@relay/email/text";
import { CAMPAIGN_VARIABLES, CAMPAIGN_VARIABLE_SAMPLES, findUnknownVariables } from "@relay/email/variables";
import type { Campaign, CampaignPatch, SegmentSummary } from "@relay/sdk";
import { useRef, useState, type ReactNode } from "react";
import type { CampaignRun } from "./campaign-view";
import { useRelayQuery } from "./hooks";
import { useRelay } from "./provider";
import { type DesignSlot, DesignReviewPanel, useDesign, useDesignReview } from "./parts/campaign-design";
import { EmailEditor, bodyOf } from "./parts/email-editor";
import { EmailPreview } from "./parts/email-preview";
import { ErrorState, ErrorToast, failureCopy } from "./parts/error-state";
import { NativeSelect } from "./parts/native-select";
import { Stepper } from "./parts/steps";

export type AudienceSlot = {
  value: string | null;
  onChange: (next: string | null) => void;
  readOnly: boolean;
};
export type AudienceProp = { render: (slot: AudienceSlot) => ReactNode };

type Values = {
  name: string;
  fromEmail: string;
  subject: string;
  html: string;
  text: string;
  segmentIds: string[];
  audienceKind: Campaign["audienceKind"];
  audienceQuery: string;
};
const BLANK: Values = { name: "", fromEmail: "", subject: "", html: "", text: "", segmentIds: [], audienceKind: "segments", audienceQuery: "" };
const MAX_AUDIENCE = 1000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const valuesOf = (c: Campaign): Values => ({ name: c.name, fromEmail: c.fromEmail ?? "", subject: c.subject, html: c.html, text: c.text, segmentIds: c.segmentIds, audienceKind: c.audienceKind, audienceQuery: c.audienceQuery ?? "" });

const trimmed = (v: Values): Values => ({ ...v, name: v.name.trim(), fromEmail: v.fromEmail.trim(), subject: v.subject.trim(), html: v.html.trim(), text: v.text.trim() });

/** Why the step cannot be left yet: the first thing missing, said as the next action. */
function contentBlock(v: Values, designed: boolean): string | null {
  if (!v.name.trim()) return "Add a name to continue.";
  if (!v.fromEmail.trim()) return "Add a From email to continue.";
  if (!EMAIL.test(v.fromEmail.trim())) return "Enter a valid From email address.";
  if (!v.subject.trim()) return "Add a subject line to continue.";
  // A designed email is checked on the last step, once Relay has saved it.
  if (!designed && !bodyOf(v.html).trim()) return "Add the email content to continue.";
  return null;
}

function audienceBlock(v: Values, hasSlot: boolean): string | null {
  if (hasSlot) {
    if (!v.audienceQuery) return "Choose who receives this.";
    if (v.audienceQuery.length > MAX_AUDIENCE) return "That audience is too large. Narrow the segment.";
    return null;
  }
  return v.segmentIds.length === 0 ? "Choose at least one segment." : null;
}

const sameIds = (a: string[], b: string[]) => a.length === b.length && [...a].sort().every((id, i) => id === [...b].sort()[i]);

function diff(next: Values, base: Values): CampaignPatch {
  const patch: CampaignPatch = {};
  if (next.name !== base.name) patch.name = next.name;
  if (next.fromEmail !== base.fromEmail) patch.fromEmail = next.fromEmail;
  if (next.subject !== base.subject) patch.subject = next.subject;
  if (next.html !== base.html) patch.html = next.html;
  if (next.text !== base.text) patch.text = next.text;
  if (!sameIds(next.segmentIds, base.segmentIds)) patch.segmentIds = next.segmentIds;
  if (next.audienceKind !== base.audienceKind) patch.audienceKind = next.audienceKind;
  if (next.audienceQuery !== base.audienceQuery) patch.audienceQuery = next.audienceQuery || null;
  return patch;
}

type StepKey = "content" | "audience" | "review";

type FormProps = {
  segments: SegmentSummary[];
  onDone: (id: string) => void;
  audience?: AudienceProp;
  /** The app's verified senders, its default first. With any, From is picked from these and never typed. */
  senders?: string[];
  /** What the added footer will say, so the preview shows it: the postal address and each sender's name. */
  footer?: { address: string | null; names: Record<string, string> };
  /** The app's visual email editor, which then holds the subject and the content. Without it the form has an HTML box. */
  design?: DesignSlot;
};

/** How the editor saves. A rejection's message is what the operator reads. */
export type CampaignWrites = {
  create: (input: { name: string }) => Promise<{ id: string }>;
  update: (id: string, patch: CampaignPatch) => Promise<unknown>;
};

/** Reads and writes Relay through the provider's client; the screen itself is CampaignEditor. */
export function CampaignForm({ id, ...rest }: FormProps & { id?: string }) {
  const client = useRelay();
  const writes: CampaignWrites = { create: (input) => client.campaigns.create(input), update: (target, patch) => client.campaigns.update(target, patch) };
  const run = async (what: CampaignRun, target: string) => {
    if (what.kind === "schedule") await client.campaigns.schedule(target, what.at);
  };
  return id ? <EditLoader id={id} writes={writes} run={run} {...rest} /> : <CampaignEditor writes={writes} run={run} {...rest} />;
}

function EditLoader({ id, ...rest }: FormProps & { id: string; writes: CampaignWrites; run: EditorRun }) {
  const { data, error, reload } = useRelayQuery([id], (c) => c.campaigns.get(id));
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data)
    return (
      <p role="status" className="p-4 text-sm text-muted-foreground">
        Loading
      </p>
    );
  return <CampaignEditor campaign={data} {...rest} />;
}

/** Sends or schedules a saved campaign; `target` is its id, which the editor knows only after the first save. */
export type EditorRun = (what: CampaignRun, target: string) => Promise<void>;

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

// Relay fills these for every campaign, whatever merge fields the host offers.
const FOOTER_SAMPLES: Record<string, string> = { postal_address: "Your postal address", unsubscribe_url: "#", footer: "" };

type Props = FormProps & {
  campaign?: Campaign;
  writes: CampaignWrites;
  /** Schedules or sends from the last step. Without it the last step only saves. */
  run?: EditorRun;
  /** Merge fields the editor completes and accepts; defaults to the contact fields. */
  variables?: readonly string[];
  /** Preview values for the merge fields. */
  samples?: Record<string, string>;
  /** The host can keep the step in the URL; without these the editor keeps it itself. */
  step?: StepKey;
  onStep?: (step: StepKey) => void;
};

/** The campaign flow on a campaign the host already holds (none: a new one): Content, Audience, Review and Send. */
export function CampaignEditor({ campaign, segments, onDone, audience, senders = [], footer, design: slot, writes, run, variables = CAMPAIGN_VARIABLES, samples = CAMPAIGN_VARIABLE_SAMPLES, step: stepProp, onStep }: Props) {
  const [values, setValues] = useState<Values>(() => {
    const held = campaign ? valuesOf(campaign) : BLANK;
    // A draft holding some other address takes the default; a campaign already sent keeps what it was sent from.
    const editable = !campaign || campaign.status === "draft";
    return editable && senders.length > 0 && !senders.includes(held.fromEmail) ? { ...held, fromEmail: senders[0]! } : held;
  });
  const [own, setOwn] = useState<StepKey>("content");
  const saved = useRef(campaign?.id);
  // Save draft and Continue can overlap; one save at a time, so the first never creates a second draft.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const design = useDesign(slot);
  const [draft, setDraft] = useState<{ pending: boolean; note?: string; error?: string }>({ pending: false });
  const [mode, setMode] = useState<"now" | "later">("now");
  const [at, setAt] = useState("");
  // What the server holds now; a failed save after the create keeps this so the retry only sends the rest.
  const base = useRef<Values>(campaign ? valuesOf(campaign) : BLANK);

  // With an editor the subject lives in the email.
  const shownValues = design.value ? { ...values, subject: design.value.subject } : values;
  const readOnly = campaign !== undefined && campaign.status !== "draft";
  // A host-supplied step (e.g. from the URL) never gets past a step that is not finished.
  const reached: StepKey = readOnly ? "review" : contentBlock(shownValues, slot !== undefined) ? "content" : audienceBlock(values, audience !== undefined) ? "audience" : "review";
  const order: StepKey[] = ["content", "audience", "review"];
  const wanted = stepProp ?? own;
  const step = order.indexOf(wanted) > order.indexOf(reached) ? reached : wanted;
  // "Draft saved" is about the step it was said on.
  const go = (next: string) => {
    setDraft((d) => (d.pending ? d : { pending: false }));
    if (onStep) onStep(next as StepKey);
    else setOwn(next as StepKey);
  };
  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((v) => ({ ...v, [key]: value }));

  const save = async (): Promise<string> => {
    const v = trimmed(values);
    let target = saved.current;
    if (!target) {
      target = (await writes.create({ name: v.name })).id;
      base.current = { ...BLANK, name: v.name };
      saved.current = target;
    }
    // Relay writes the html of a designed email itself, so only the details go in here.
    const patch = diff(slot ? { ...v, subject: base.current.subject, html: base.current.html, text: base.current.text } : v, base.current);
    if (Object.keys(patch).length > 0) {
      await writes.update(target, patch);
      base.current = v;
    }
    await design.save(target);
    return target;
  };

  const persist = (): Promise<string> => {
    const run = queue.current.catch(() => undefined).then(save);
    queue.current = run;
    return run;
  };

  const saveDraft = async () => {
    if (!values.name.trim()) return setDraft({ pending: false, error: "Add a name to save." });
    setDraft({ pending: true });
    try {
      await persist();
      setDraft({ pending: false, note: "Draft saved" });
    } catch (e) {
      setDraft({ pending: false, error: failureCopy(e) });
    }
  };

  const undoSwitch = async () => {
    setDraft({ pending: true });
    try {
      await design.undo(await persist());
      setDraft({ pending: false, note: "Earlier email restored" });
    } catch (e) {
      setDraft({ pending: false, error: failureCopy(e) });
    }
  };

  const known = [...variables, ...Object.keys(FOOTER_SAMPLES)];
  const shown = { ...FOOTER_SAMPLES, ...samples, ...(footer?.address ? { postal_address: footer.address } : {}) };
  const review = useDesignReview(slot, slot && !readOnly && step === "review" ? saved.current : undefined);
  const unknown = findUnknownVariables(`${shownValues.subject}\n${slot ? (review.data?.html ?? "") : values.html}`, known);
  const problems = unknown.map((k) => `The email uses {{${k}}}, which is not available.`);
  const names = values.segmentIds.map((id) => segments.find((l) => l.id === id)?.name ?? id);
  const sending = run !== undefined && !readOnly;
  const finishBlock = readOnly ? null : slot && !review.data ? "Wait for the email to be checked." : problems.length > 0 || review.data?.checks.some((c) => c.blocking) ? "Fix the problems above first." : sending && mode === "later" && !at ? "Pick a send time." : null;

  // The saved email has no footer yet; Relay adds it when sending.
  const reviewed = review.data ? { ...review, data: { ...review.data, html: withFooter({ ...values, html: review.data.html }, footer?.names[values.fromEmail]).html } } : review;

  const reviewStep = (
    <div className="grid gap-4">
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
        {(
          [
            ["Name", values.name],
            ["From", values.fromEmail],
            ["Subject", shownValues.subject],
            ["Audience", audience ? "The audience you picked" : names.join(", ")],
          ] as [string, string][]
        ).map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      {problems.length > 0 ? (
        <ul role="alert" className="grid gap-1 text-sm text-destructive">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}
      {sending ? (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">When to send</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="relay-send-mode" className="size-4 accent-primary" checked={mode === "now"} onChange={() => setMode("now")} />
            Send now
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="relay-send-mode" className="size-4 accent-primary" checked={mode === "later"} onChange={() => setMode("later")} />
            Schedule for later
          </label>
          {mode === "later" ? (
            <div className="grid gap-1.5">
              <Label htmlFor="relay-send-at">Send at</Label>
              <Input id="relay-send-at" type="datetime-local" className="w-auto" value={at} onChange={(e) => setAt(e.target.value)} />
            </div>
          ) : null}
        </fieldset>
      ) : null}
      <p className="text-xs text-muted-foreground">An unsubscribe link and your postal address are added at the end if the email has none. Write {"{{footer}}"} where you want them instead.</p>
      {slot && !readOnly ? (
        <DesignReviewPanel review={reviewed} samples={shown} onTest={saved.current ? () => slot.sendTest(saved.current!) : undefined} />
      ) : (
        <EmailPreview html={withFooter(values, footer?.names[values.fromEmail]).html} samples={shown} />
      )}
    </div>
  );

  return (
    <div className="grid gap-4">
      {readOnly ? <p className="text-sm text-muted-foreground">This campaign can no longer be edited</p> : null}
      <Stepper
        step={step}
        onStep={go}
        onBefore={async () => {
          if (!readOnly) await persist();
          return true;
        }}
        finish={{
          label: sending ? (mode === "now" ? "Send now" : "Schedule") : readOnly ? "Done" : "Save campaign",
          blocked: finishBlock,
          onFinish: async () => {
            if (readOnly) return onDone(campaign!.id);
            const target = await persist();
            if (sending) await run(mode === "now" ? { kind: "schedule", at: Date.now() } : { kind: "schedule", at: new Date(at).getTime() }, target);
            onDone(target);
          },
        }}
        actions={
          readOnly ? null : (
            <>
              <Button variant="outline" disabled={draft.pending} onClick={() => void saveDraft()}>
                {draft.pending ? "Saving" : "Save draft"}
              </Button>
              {design.canUndo && step === "content" ? (
                <Button variant="ghost" disabled={draft.pending} onClick={() => void undoSwitch()}>
                  Undo last editor switch
                </Button>
              ) : null}
              {draft.note ? (
                <span role="status" className="text-sm text-muted-foreground">
                  {draft.note}
                </span>
              ) : null}
              <ErrorToast message={draft.error} />
            </>
          )
        }
        steps={[
          {
            key: "content",
            label: "Content",
            blocked: readOnly ? null : contentBlock(shownValues, slot !== undefined),
            content: (
              <div className="grid gap-4">
                <Field id="relay-cf-name" label="Name">
                  <Input id="relay-cf-name" value={values.name} disabled={readOnly} onChange={(e) => set("name", e.target.value)} />
                </Field>
                {readOnly || senders.length === 0 ? (
                  <Field id="relay-cf-from" label="From email">
                    <Input id="relay-cf-from" type="email" value={values.fromEmail} disabled={readOnly} onChange={(e) => set("fromEmail", e.target.value)} />
                  </Field>
                ) : senders.length === 1 ? (
                  <div className="grid gap-1.5">
                    <span className="text-sm font-medium">From</span>
                    <p className="text-sm text-muted-foreground">{senders[0]}</p>
                  </div>
                ) : (
                  <Field id="relay-cf-from" label="From email">
                    <NativeSelect id="relay-cf-from" value={values.fromEmail} onChange={(e) => set("fromEmail", e.target.value)}>
                      {senders.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                )}
                {slot && design.value ? (
                  slot.render({
                    value: design.value,
                    onChange: (next) => {
                      setDraft((d) => (d.note ? { pending: false } : d));
                      design.change(next);
                    },
                    readOnly,
                    from: values.fromEmail,
                    onBeforeConvert: async () => {
                      // Nothing is kept for an email that was never saved.
                      if (saved.current) await persist();
                      design.keepBefore();
                    },
                  })
                ) : (
                  <>
                    <Field id="relay-cf-subject" label="Subject">
                      <Input id="relay-cf-subject" value={values.subject} disabled={readOnly} onChange={(e) => set("subject", e.target.value)} />
                    </Field>
                    <EmailEditor
                      value={values.html}
                      variables={known}
                      samples={shown}
                      disabled={readOnly}
                      onChange={(html) => setValues((v) => ({ ...v, html, text: htmlToText(bodyOf(html)) }))}
                    />
                  </>
                )}
              </div>
            ),
          },
          {
            key: "audience",
            label: "Audience",
            blocked: readOnly ? null : audienceBlock(values, audience !== undefined),
            content: audience ? (
              <fieldset className="grid gap-2" disabled={readOnly}>
                <legend className="mb-1 text-sm font-medium">Audience</legend>
                {audience.render({
                  value: values.audienceQuery || null,
                  onChange: (next) => setValues((v) => ({ ...v, audienceKind: "hook", audienceQuery: next ?? "" })),
                  readOnly,
                })}
              </fieldset>
            ) : (
              <fieldset className="grid gap-2" disabled={readOnly}>
                <legend className="mb-1 text-sm font-medium">Segments</legend>
                {segments.length === 0 ? <p className="text-sm text-muted-foreground">No segments yet.</p> : null}
                {segments.map((l) => (
                  <div key={l.id} className="flex items-center gap-2 text-sm">
                    <input
                      id={`relay-cf-list-${l.id}`}
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={values.segmentIds.includes(l.id)}
                      disabled={readOnly}
                      onChange={(e) => set("segmentIds", e.target.checked ? [...values.segmentIds, l.id] : values.segmentIds.filter((x) => x !== l.id))}
                    />
                    <label htmlFor={`relay-cf-list-${l.id}`}>{l.name}</label>
                    <span className="text-muted-foreground">{l.members} members</span>
                  </div>
                ))}
              </fieldset>
            ),
          },
          { key: "review", label: "Review and send", content: reviewStep },
        ]}
      />
    </div>
  );
}
