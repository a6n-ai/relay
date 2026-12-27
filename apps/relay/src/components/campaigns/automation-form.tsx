import { InputGroup, InputGroupAddon, InputGroupInput } from "@foundry/ui/input-group";
import { toast } from "@foundry/ui/admin/toast";
import { useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { createAutomationFn, deleteAutomationFn, updateAutomationFn } from "../../console/automations.fns";
import { fetchCampaignOptions } from "../../console/campaigns.fns";
import { fetchTemplates } from "../../console/templates.fns";
import { AppField, needsAppChoice } from "../form/app-field";
import { ChoiceControl, ChoiceField } from "../form/choice-field";
import { EmptyChoice } from "../form/empty-choice";
import { Field, useFieldErrors } from "../form/field";
import { FixedField } from "../form/fixed-field";
import { SenderField } from "../form/sender-field";
import { NameField } from "../form/text-field";
import { TopicField } from "./topic-form";
import type { TopicView } from "../../shared/topics";
import { DangerCard } from "../page/danger-card";
import { FormActions, FormError, FormPanel } from "../form/form-parts";
import { SettingsCard } from "../page/settings-card";
import { CreatePage, FormSection } from "../page/create-page";
import type { Crumb } from "../shell/page-header";
import { UnsavedGuard } from "../page/unsaved-guard";
import { type AutomationView } from "../../shared/views";
import { AUTOMATION_DELAY_MAX } from "../../shared/limits";
import { useSubmit } from "../lib/use-submit";
import { useLoad } from "../lib/use-load";

const PRESETS = ["0", "1", "24"];

function DelayField({ value, onChange, error, onClearError }: { value: string; onChange: (hours: string) => void; error?: string; onClearError: () => void }) {
  const [custom, setCustom] = useState(!PRESETS.includes(value));
  return (
    <Field id="automation-delay" label="Send after" error={error} className="max-w-96">
      <ChoiceControl
        id="automation-delay"
        labelledBy="automation-delay-label"
        describedBy={error ? "automation-delay-error" : undefined}
        invalid={!!error}
        mode="select"
        value={custom ? "custom" : value}
        onChange={(v) => {
          setCustom(v === "custom");
          if (v !== "custom") onChange(v);
          onClearError();
        }}
        options={[
          { value: "0", label: "Right away" },
          { value: "1", label: "1 hour" },
          { value: "24", label: "24 hours" },
          { value: "custom", label: "Custom" },
        ]}
      />
      {custom ? (
        <InputGroup>
          <InputGroupInput type="number" min={0} max={AUTOMATION_DELAY_MAX} step={1} aria-label="Delay in hours" aria-invalid={error ? true : undefined} aria-describedby={error ? "automation-delay-error" : undefined} value={value} onChange={(e) => { onClearError(); onChange(e.target.value); }} />
          <InputGroupAddon align="inline-end">hours</InputGroupAddon>
        </InputGroup>
      ) : null}
    </Field>
  );
}

export function AutomationForm({
  apps,
  appId,
  scopedAppId,
  automation,
  listName,
  crumbs = [],
}: {
  apps: { id: string; name: string }[];
  appId: string;
  scopedAppId?: string;
  automation?: AutomationView;
  listName?: string;
  crumbs?: Crumb[]; // for the create page; an edit page draws its own header
}) {
  const navigate = useNavigate();
  const [app, setApp] = useState(appId);
  const [name, setName] = useState(automation?.name ?? "");
  const [listId, setListId] = useState("");
  const [templateId, setTemplateId] = useState(automation?.templateId ?? "");
  const [fromEmail, setFromEmail] = useState(automation?.fromEmail ?? "");
  const [topicId, setTopicId] = useState(automation?.topicId ?? null);
  const [delay, setDelay] = useState(String(automation?.delayHours ?? 0));
  const [choices, setChoices] = useState<{
    lists: { id: string; name: string }[];
    templates: { id: string; name: string }[];
    senders: string[];
    topics: TopicView[];
  } | null>(null);
  const fe = useFieldErrors<"name" | "list" | "template" | "from" | "delay">();
  const { pending, error, setError, run } = useSubmit();
  const leaving = useRef(false);

  useEffect(() => setChoices(null), [app]);
  useLoad(() => Promise.all([fetchCampaignOptions({ data: { appId: app } }), fetchTemplates({ data: { appId: app } })]), [app], {
    onData: ([options, templates]) => setChoices({ lists: options?.lists ?? [], templates: templates?.rows ?? [], senders: options?.senders ?? [], topics: options?.topics ?? [] }),
    onError: (copy) => {
      setChoices({ lists: [], templates: [], senders: [], topics: [] });
      setError(copy);
    },
    fallback: "Could not load the lists and templates.",
  });

  useEffect(() => {
    if (automation || !choices) return;
    if (choices.lists.length === 1) setListId(choices.lists[0]?.id ?? "");
    if (choices.templates.length === 1) setTemplateId(choices.templates[0]?.id ?? "");
  }, [choices, automation]);

  const dirty =
    !automation ||
    name.trim() !== automation.name ||
    templateId !== automation.templateId ||
    fromEmail !== automation.fromEmail ||
    topicId !== automation.topicId ||
    Number(delay) !== automation.delayHours;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const missing = {
      ...(name.trim() ? {} : { name: "Enter a name." }),
      ...(automation || listId ? {} : { list: "Choose a list." }),
      ...(templateId ? {} : { template: "Choose a template." }),
      ...(fromEmail ? {} : { from: "Choose a send-from address." }),
      ...(delay.trim() === "" ? { delay: "Enter a delay in hours." } : {}),
    };
    fe.set(missing);
    if (Object.keys(missing).length > 0) return;
    await run(async () => {
      const delayHours = Number(delay);
      if (automation) await updateAutomationFn({ data: { id: automation.id, patch: { name: name.trim(), templateId, fromEmail, topicId, delayHours } } });
      else await createAutomationFn({ data: { appId: app, automation: { name, listId, templateId, fromEmail, topicId, delayHours } } });
    }, automation ? "Could not save this automation." : "Could not create this automation.", {
      success: automation ? "Automation saved" : "Automation created",
      description: name.trim(),
      invalidate: false,
      after: async () => {
        leaving.current = true;
        await navigate({ to: "/campaigns/automations", search: { appId: app } });
      },
    });
  }

  const listOptions = (choices?.lists ?? []).map((l) => ({ value: l.id, label: l.name }));
  const templateOptions = (choices?.templates ?? []).map((t) => ({ value: t.id, label: t.name }));
  const noLists = choices !== null && listOptions.length === 0;
  const noTemplates = choices !== null && templateOptions.length === 0;
  async function remove() {
    if (!automation) return;
    await deleteAutomationFn({ data: { id: automation.id } });
    toast.success("Automation deleted", { description: automation.name });
    leaving.current = true;
    await navigate({ to: "/campaigns/automations", search: { appId: automation.appId } });
  }
  const choose = needsAppChoice(apps, scopedAppId);
  const back = () => void navigate({ to: "/campaigns/automations", search: { appId: app } });
  const Section = automation ? SettingsCard : FormSection;
  const sections = (
    <>
      <Section title="Trigger" description="Relay sends the message when someone joins this list.">
        <div className="grid gap-4">
          {automation ? (
            <FixedField label="App" value={apps.find((a) => a.id === app)?.name ?? "—"} hint="To use another app, create a new automation there." />
          ) : (
            <AppField
              apps={apps}
              scopedAppId={scopedAppId}
              value={app}
              onChange={(v) => {
                setApp(v);
                setListId("");
                setTemplateId("");
                setFromEmail("");
                setTopicId(null);
              }}
              id="automation-app"
              autoFocus={choose}
            />
          )}
          {automation ? (
            <FixedField label="List" value={listName ?? "—"} hint="To use another list, create a new automation." />
          ) : noLists ? (
            <EmptyChoice id="automation-list" label="List" message="No lists yet." link={{ to: "/lists/new", search: { appId: app } }} linkLabel="Create a list" error={fe.errors.list} />
          ) : (
            <ChoiceField id="automation-list" label="List" value={listId} onChange={setListId} options={listOptions} error={fe.errors.list} onClearError={() => fe.clear("list")} />
          )}
        </div>
      </Section>
      <Section title="Message" description="What it sends, and who it comes from.">
        <div className="grid gap-4">
          <NameField
            id="automation-name"
            autoFocus={!choose}
            placeholder="Welcome new subscribers"
            value={name}
            error={fe.errors.name}
            onClearError={() => fe.clear("name")}
            onChange={(e) => setName(e.target.value)}
          />
          {noTemplates ? (
            <EmptyChoice id="automation-template" label="Template" message="No templates yet." link={{ to: "/templates/new", search: { appId: app } }} linkLabel="Create a template" error={fe.errors.template} />
          ) : (
            <ChoiceField id="automation-template" label="Template" value={templateId} onChange={setTemplateId} options={templateOptions} error={fe.errors.template} onClearError={() => fe.clear("template")} />
          )}
          {choices ? (
            <SenderField id="automation-from" appId={app} senders={choices.senders.map((s) => ({ value: s, label: s }))} value={fromEmail} onChange={setFromEmail} error={fe.errors.from} onClearError={() => fe.clear("from")} />
          ) : null}
          {choices ? <TopicField id="automation-topic" topics={choices.topics} value={topicId} onChange={setTopicId} /> : null}
        </div>
      </Section>
      <Section title="Timing" description="How long to wait after they join.">
        <DelayField value={delay} onChange={setDelay} error={fe.errors.delay} onClearError={() => fe.clear("delay")} />
      </Section>
    </>
  );
  const actions = (
    <>
      <FormError message={error} />
      <FormActions
        onCancel={back}
        pending={pending}
        pendingLabel={automation ? "Saving…" : "Creating…"}
        disabled={!name.trim() || !dirty}
        disabledReason={name.trim() ? "Change something to save." : "Enter a name first."}
        submitLabel={automation ? "Save automation" : "Create automation"}
      />
    </>
  );
  if (!automation) {
    return (
      <CreatePage crumbs={crumbs} description="Send a template automatically when someone joins a list." onSubmit={submit} actions={actions}>
        {sections}
      </CreatePage>
    );
  }
  return (
    <FormPanel className="pt-2">
    <form onSubmit={submit} className="grid gap-4">
      <UnsavedGuard when={dirty} bypass={leaving} />
      {sections}
      {actions}
    </form>
    <DangerCard
      title="Delete this automation"
      description="Messages waiting to go out are dropped. Mail already sent is unaffected."
      buttonLabel="Delete automation"
      confirmTitle={`Delete ${automation.name}?`}
      onConfirm={remove}
    />
    </FormPanel>
  );
}
