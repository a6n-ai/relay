import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { Textarea } from "@foundry/ui/textarea";
import type { Campaign, CampaignPatch, ListSummary } from "@relay/sdk";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRelayQuery } from "./hooks";
import { useRelay } from "./provider";
import { ErrorState, FormError, failureCopy } from "./parts/error-state";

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
  listIds: string[];
  audienceKind: Campaign["audienceKind"];
  audienceQuery: string;
};
type Problems = Partial<Record<"name" | "fromEmail" | "subject" | "html" | "audience", string>>;

const BLANK: Values = { name: "", fromEmail: "", subject: "", html: "", text: "", listIds: [], audienceKind: "lists", audienceQuery: "" };
const MAX_AUDIENCE = 1000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const valuesOf = (c: Campaign): Values => ({ name: c.name, fromEmail: c.fromEmail ?? "", subject: c.subject, html: c.html, text: c.text, listIds: c.listIds, audienceKind: c.audienceKind, audienceQuery: c.audienceQuery ?? "" });

const trimmed = (v: Values): Values => ({ ...v, name: v.name.trim(), fromEmail: v.fromEmail.trim(), subject: v.subject.trim(), html: v.html.trim(), text: v.text.trim() });

function validate(v: Values, hasAudience: boolean): Problems {
  const p: Problems = {};
  if (!v.name) p.name = "Name is required";
  if (!v.fromEmail) p.fromEmail = "From email is required";
  else if (!EMAIL.test(v.fromEmail)) p.fromEmail = "Enter a valid email address";
  if (!v.subject) p.subject = "Subject is required";
  if (!v.html) p.html = "HTML is required";
  if (hasAudience) {
    if (!v.audienceQuery) p.audience = "Choose who receives this";
    else if (v.audienceQuery.length > MAX_AUDIENCE) p.audience = "That audience is too large. Narrow the segment.";
  }
  return p;
}

const sameIds = (a: string[], b: string[]) => a.length === b.length && [...a].sort().every((id, i) => id === [...b].sort()[i]);

function diff(next: Values, base: Values): CampaignPatch {
  const patch: CampaignPatch = {};
  if (next.name !== base.name) patch.name = next.name;
  if (next.fromEmail !== base.fromEmail) patch.fromEmail = next.fromEmail;
  if (next.subject !== base.subject) patch.subject = next.subject;
  if (next.html !== base.html) patch.html = next.html;
  if (next.text !== base.text) patch.text = next.text;
  if (!sameIds(next.listIds, base.listIds)) patch.listIds = next.listIds;
  if (next.audienceKind !== base.audienceKind) patch.audienceKind = next.audienceKind;
  if (next.audienceQuery !== base.audienceQuery) patch.audienceQuery = next.audienceQuery || null;
  return patch;
}

type FormProps = { lists: ListSummary[]; onDone: (id: string) => void; audience?: AudienceProp };

/** How the editor saves. A rejection's message is what the operator reads. */
export type CampaignWrites = {
  create: (input: { name: string }) => Promise<{ id: string }>;
  update: (id: string, patch: CampaignPatch) => Promise<unknown>;
};

/** Reads and writes Relay through the provider's client; the screen itself is CampaignEditor. */
export function CampaignForm({ id, ...rest }: FormProps & { id?: string }) {
  const client = useRelay();
  const writes: CampaignWrites = { create: (input) => client.campaigns.create(input), update: (target, patch) => client.campaigns.update(target, patch) };
  return id ? <EditLoader id={id} writes={writes} {...rest} /> : <CampaignEditor writes={writes} {...rest} />;
}

function EditLoader({ id, ...rest }: FormProps & { id: string; writes: CampaignWrites }) {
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

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}

/** The campaign form on a campaign the host already holds (none: a new one), saving through `writes`. */
export function CampaignEditor({ campaign, lists, onDone, audience, writes }: FormProps & { campaign?: Campaign; writes: CampaignWrites }) {
  const [values, setValues] = useState<Values>(campaign ? valuesOf(campaign) : BLANK);
  const [problems, setProblems] = useState<Problems>({});
  const [savedId, setSavedId] = useState(campaign?.id);
  // What the server holds now; a failed save after the create keeps this so the retry only sends the rest.
  const base = useRef<Values>(campaign ? valuesOf(campaign) : BLANK);
  const [saving, setSaving] = useState<{ pending: boolean; error?: string }>({ pending: false });
  const save = {
    pending: saving.pending,
    error: saving.error,
    run: async (v: Values): Promise<string | undefined> => {
      setSaving({ pending: true });
      try {
        let target = savedId;
        if (!target) {
          target = (await writes.create({ name: v.name })).id;
          base.current = { ...BLANK, name: v.name };
          setSavedId(target);
        }
        const patch = diff(v, base.current);
        if (Object.keys(patch).length > 0) {
          await writes.update(target, patch);
          base.current = v;
        }
        setSaving({ pending: false });
        return target;
      } catch (e) {
        setSaving({ pending: false, error: failureCopy(e) });
        return undefined;
      }
    },
  };

  const readOnly = campaign !== undefined && campaign.status !== "draft";
  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((v) => ({ ...v, [key]: value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next = trimmed(values);
    const found = validate(next, audience !== undefined);
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    const target = await save.run(next);
    if (target) onDone(target);
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="grid max-w-2xl gap-4">
      {readOnly ? <p className="text-sm text-muted-foreground">This campaign can no longer be edited</p> : null}
      <Field id="relay-cf-name" label="Name" error={problems.name}>
        <Input id="relay-cf-name" value={values.name} disabled={readOnly} aria-invalid={!!problems.name} onChange={(e) => set("name", e.target.value)} />
      </Field>
      <Field id="relay-cf-from" label="From email" error={problems.fromEmail}>
        <Input id="relay-cf-from" type="email" value={values.fromEmail} disabled={readOnly} aria-invalid={!!problems.fromEmail} onChange={(e) => set("fromEmail", e.target.value)} />
      </Field>
      <Field id="relay-cf-subject" label="Subject" error={problems.subject}>
        <Input id="relay-cf-subject" value={values.subject} disabled={readOnly} aria-invalid={!!problems.subject} onChange={(e) => set("subject", e.target.value)} />
      </Field>
      <Field id="relay-cf-html" label="HTML" error={problems.html}>
        <Textarea id="relay-cf-html" rows={8} value={values.html} disabled={readOnly} aria-invalid={!!problems.html} onChange={(e) => set("html", e.target.value)} />
      </Field>
      <Field id="relay-cf-text" label="Plain text">
        <Textarea id="relay-cf-text" rows={4} value={values.text} disabled={readOnly} onChange={(e) => set("text", e.target.value)} />
      </Field>
      {audience ? (
        <fieldset className="grid gap-2" disabled={readOnly}>
          <legend className="mb-1 text-sm font-medium">Audience</legend>
          {audience.render({
            value: values.audienceQuery || null,
            onChange: (next) => setValues((v) => ({ ...v, audienceKind: "hook", audienceQuery: next ?? "" })),
            readOnly,
          })}
          {problems.audience ? <p className="text-sm text-destructive">{problems.audience}</p> : null}
        </fieldset>
      ) : (
        <fieldset className="grid gap-2" disabled={readOnly}>
          <legend className="mb-1 text-sm font-medium">Lists</legend>
          {lists.length === 0 ? <p className="text-sm text-muted-foreground">No lists yet.</p> : null}
          {lists.map((l) => (
            <div key={l.id} className="flex items-center gap-2 text-sm">
              <input
                id={`relay-cf-list-${l.id}`}
                type="checkbox"
                className="size-4 accent-primary"
                checked={values.listIds.includes(l.id)}
                disabled={readOnly}
                onChange={(e) => set("listIds", e.target.checked ? [...values.listIds, l.id] : values.listIds.filter((x) => x !== l.id))}
              />
              <label htmlFor={`relay-cf-list-${l.id}`}>{l.name}</label>
              <span className="text-muted-foreground">{l.members} members</span>
            </div>
          ))}
        </fieldset>
      )}
      <FormError message={save.error} />
      {readOnly ? null : (
        <div>
          <Button type="submit" disabled={save.pending}>
            {save.pending ? "Saving" : savedId ? "Save changes" : "Create campaign"}
          </Button>
        </div>
      )}
    </form>
  );
}
