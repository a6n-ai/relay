import { type FormEvent, useState } from "react";
import { createTopicFn, updateTopicFn } from "../../console/topics.fns";
import { TOPIC_DESCRIPTION_MAX } from "../../shared/limits";
import type { TopicView } from "../../shared/topics";
import { liveApps, startApp } from "../../shared/scope";
import { AppField } from "../form/app-field";
import { ChoiceField } from "../form/choice-field";
import { FixedField } from "../form/fixed-field";
import { FormActions, FormBody, FormError } from "../form/form-parts";
import { NameField, TextField } from "../form/text-field";
import { useSubmit } from "../lib/use-submit";

type AppRef = Parameters<typeof AppField>[0]["apps"][number];

export const topicDefaultLabel = (defaultOn: boolean) => (defaultOn ? "Everyone, until they turn it off" : "Only people who turn it on");

export function TopicForm({ apps, scopedAppId, topic, done }: { apps: AppRef[]; scopedAppId?: string; topic?: TopicView; done: () => void }) {
  const [appId, setAppId] = useState(startApp(liveApps(apps), scopedAppId) ?? "");
  const [name, setName] = useState(topic?.name ?? "");
  const [description, setDescription] = useState(topic?.description ?? "");
  const [defaultOn, setDefaultOn] = useState(true);
  const [isPublic, setIsPublic] = useState(topic?.isPublic ?? true);
  const { pending, error, run } = useSubmit();
  const dirty = !topic || name.trim() !== topic.name || description.trim() !== topic.description || isPublic !== topic.isPublic;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const fields = { name: name.trim(), description: description.trim(), isPublic };
    await run(
      () => (topic ? updateTopicFn({ data: { id: topic.id, patch: fields } }) : createTopicFn({ data: { appId, topic: { ...fields, defaultOn } } })),
      topic ? "Could not save the topic." : "Could not create the topic.",
      { success: topic ? "Topic saved" : "Topic created", description: fields.name, after: done },
    );
  }

  return (
    <FormBody onSubmit={submit}>
      {topic ? null : <AppField apps={apps} scopedAppId={scopedAppId} value={appId} onChange={setAppId} id="topic-app" />}
      <NameField id="topic-name" autoFocus placeholder="Weekly menu" hint="Your customers see this name." value={name} onChange={(e) => setName(e.target.value)} />
      <TextField
        id="topic-description"
        label="Description"
        wide
        maxLength={TOPIC_DESCRIPTION_MAX}
        placeholder="What we are cooking next week"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      {topic ? (
        <FixedField label="Who gets it" value={topicDefaultLabel(topic.defaultOn)} hint="This can't change, because it would subscribe or unsubscribe people without asking them." />
      ) : (
        <ChoiceField
          id="topic-default"
          label="Who gets it"
          hint="You can't change this later."
          value={defaultOn ? "on" : "off"}
          onChange={(v) => setDefaultOn(v === "on")}
          options={[
            { value: "on", label: topicDefaultLabel(true) },
            { value: "off", label: topicDefaultLabel(false) },
          ]}
        />
      )}
      <ChoiceField
        id="topic-visibility"
        label="Who sees it on the unsubscribe page"
        value={isPublic ? "all" : "members"}
        onChange={(v) => setIsPublic(v === "all")}
        options={[
          { value: "all", label: "Everyone" },
          { value: "members", label: "Only people already getting it" },
        ]}
      />
      <FormError message={error} />
      <FormActions
        cancel
        pending={pending}
        pendingLabel={topic ? "Saving…" : "Creating…"}
        submitLabel={topic ? "Save topic" : "Create topic"}
        disabled={!name.trim() || !dirty || (!topic && !appId)}
        disabledReason={!name.trim() ? "Enter a name first." : topic ? "Change something to save." : "Choose an app first."}
      />
    </FormBody>
  );
}

const NONE = "none";

/** Which kind of email this is, so people can turn off just that kind. */
export function TopicField({ id, topics, value, onChange }: { id: string; topics: TopicView[]; value: string | null; onChange: (topicId: string | null) => void }) {
  return (
    <ChoiceField
      id={id}
      label="Topic"
      hint={topics.length > 0 ? "People who turned this topic off won't get the email." : "Add topics under Audience, so people can turn off one kind of email."}
      value={value ?? NONE}
      onChange={(v) => onChange(v === NONE ? null : v)}
      options={[{ value: NONE, label: "No topic" }, ...topics.map((t) => ({ value: t.id, label: t.name }))]}
    />
  );
}
