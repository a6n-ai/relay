import { Button } from "@foundry/ui/admin/button";
import { Label } from "@foundry/ui/label";
import { Switch } from "@foundry/ui/switch";
import { Textarea } from "@foundry/ui/admin/textarea";
import { createFileRoute, useNavigate, useRouter, useSearch } from "@tanstack/react-router";
import { type FormEvent, useRef, useState } from "react";
import { DangerCard } from "../../components/page/danger-card";
import { ContentFields, type ContentValue } from "../../components/campaigns/content-fields";
import { PageDenied } from "../../components/page/page-denied";
import { TemplateEditor } from "../../components/templates/template-editor";
import { orMissing } from "../../components/lib/scoped-load";
import { FixedField } from "../../components/form/fixed-field";
import { NameField, TextField } from "../../components/form/text-field";
import { SettingsCard } from "../../components/page/settings-card";
import { LetterPreview } from "../../components/campaigns/letter-preview";
import { Hint } from "../../components/form/text";
import { PageHeader } from "../../components/shell/page-header";
import { UnsavedGuard } from "../../components/page/unsaved-guard";
import { useCan } from "../../components/lib/use-can";
import { deleteTemplateFn, openTemplateEditorFn, updateTemplateFn } from "../../console/templates.fns";
import { FormError, FormPanel, FormBody } from "../../components/form/form-parts";
import { FormSkeleton } from "../../components/page/page-skeleton";
import { type TemplateView } from "../../shared/views";
import { TEMPLATE_NAME_MAX } from "../../shared/limits";
import { appName } from "../../shared/scope";
import { useSubmit } from "../../components/lib/use-submit";
import { confirmAction } from "../../components/lib/run-action";
import type { Crumb } from "../../components/shell/page-header";

export const Route = createFileRoute("/_app/templates_/$templateId")({
  loader: ({ params }) => orMissing(openTemplateEditorFn({ data: { id: params.templateId } })),
  // The editor starts from this data and saves against its revision, so an earlier copy must never be shown first.
  gcTime: 0,
  preload: false,
  pendingComponent: () => <FormSkeleton crumbs={[{ label: "Templates", to: "/templates" }, { label: "Template" }]} cards={2} action />,
  component: TemplatePage,
});

const crumbs = (appId: string | undefined, label: string): Crumb[] => [
  { label: "Templates", to: "/templates", search: { appId } },
  { label },
];

function TemplatePage() {
  const { appId } = useSearch({ strict: false }) as { appId?: string };
  const page = Route.useLoaderData();
  const { shell } = Route.useRouteContext();
  const canWrite = useCan({ template: ["write"] });
  const router = useRouter();
  const [reloads, setReloads] = useState(0);
  const [outdated, setOutdated] = useState<typeof page | null>(null);
  // Restart the editor only once the new data is here; the old data would bring the old revision back.
  if (outdated && page !== outdated) {
    setOutdated(null);
    setReloads(reloads + 1);
  }
  if (!page) {
    return <PageDenied crumbs={crumbs(appId, "Template")} />;
  }
  if ("missing" in page) {
    return <PageDenied crumbs={crumbs(appId, "Template")} reason="not-found" label="Template not found" />;
  }
  const { template } = page;
  // A template tied to an app event keeps its form: the app adds its own content around the intro.
  if (template.event !== null) return <TemplateForm key={template.id} template={template} canWrite={canWrite} appName={appName(shell.apps, template.appId, "—")} />;
  const reload = () => {
    setOutdated(page);
    void router.invalidate();
  };
  return <TemplateEditor key={`${template.id}:${reloads}`} opened={page} crumbs={crumbs(template.appId, template.name)} canWrite={canWrite} onReload={reload} />;
}

function TemplateForm({ template, canWrite, appName }: { template: TemplateView; canWrite: boolean; appName: string }) {
  const router = useRouter();
  const navigate = useNavigate();
  const [name, setName] = useState(template.name);
  const [event, setEvent] = useState(template.event ?? "");
  const [locale, setLocale] = useState(template.locale);
  const [intro, setIntro] = useState(template.intro ?? "");
  const [enabled, setEnabled] = useState(template.enabled);
  const [content, setContent] = useState<ContentValue>({ subject: template.subject, html: template.html, text: template.text });
  const { pending, error, run } = useSubmit();
  const leaving = useRef(false);

  async function persist() {
    await updateTemplateFn({
      data: {
        id: template.id,
        patch: {
          name,
          event: event.trim() || null,
          locale: locale.trim() || undefined,
          intro: intro.trim() || null,
          enabled,
          ...content,
        },
      },
    });
    await router.invalidate();
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      await persist();
    }, "Could not save this template.", { success: "Template saved", invalidate: false });
  }

  async function remove() {
    await confirmAction(() => deleteTemplateFn({ data: { id: template.id } }), "Template deleted", () => {
      leaving.current = true;
      return navigate({ to: "/templates", search: { appId: template.appId } });
    });
  }

  const dirty =
    name !== template.name ||
    event !== (template.event ?? "") ||
    locale !== template.locale ||
    intro !== (template.intro ?? "") ||
    enabled !== template.enabled ||
    content.subject !== template.subject ||
    content.html !== template.html ||
    content.text !== template.text;

  return (
    <>
      <PageHeader
        crumbs={crumbs(template.appId, template.name)}
        actions={
          canWrite ? (
            <Button type="submit" form="template-form" disabled={pending || !dirty || !name.trim()}>
              Save template
            </Button>
          ) : undefined
        }
      />
      <UnsavedGuard when={dirty} bypass={leaving} />
      <div className="grid grid-cols-1 gap-4 px-4 pb-4 lg:grid-cols-2 lg:items-start">
        <form id="template-form" onSubmit={save} className="grid min-w-0 gap-4">
          <SettingsCard title="Content">
            <FormBody as="div">
              <FixedField label="App" value={appName} hint="To use another app, create a new template there." />
              <NameField required={false} id="template-name-edit" maxLength={TEMPLATE_NAME_MAX} value={name} disabled={!canWrite} onChange={(e) => setName(e.target.value)} />
              <ContentFields value={content} onChange={setContent} dataFields disabled={!canWrite} />
              <Label htmlFor="template-intro">Intro</Label>
              <Textarea id="template-intro" rows={3} value={intro} disabled={!canWrite} onChange={(e) => setIntro(e.target.value)} />
              <Hint size="xs">An opening paragraph your app can put in its own email for this event.</Hint>
              <Label className="font-normal">
                <Switch checked={enabled} onCheckedChange={setEnabled} disabled={!canWrite} />
                Enabled
              </Label>
              <Hint size="xs">When off, your app cannot send with this template.</Hint>
              <FormError message={error} />
            </FormBody>
          </SettingsCard>

          <SettingsCard title="Used by your app for" description="Your app sends this template when it reports this event in this locale.">
            <FormBody as="div">
              <TextField id="template-event" label="Event key" value={event} disabled={!canWrite} onChange={(e) => setEvent(e.target.value)} />
              <TextField id="template-locale" label="Locale" value={locale} disabled={!canWrite} onChange={(e) => setLocale(e.target.value)} />
            </FormBody>
          </SettingsCard>
        </form>
        <aside aria-label="Preview" className="grid min-w-0 gap-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto">
          <LetterPreview {...content} />
        </aside>
      </div>

      {canWrite ? (
        <FormPanel>
          <DangerCard
            title="Delete this template"
            description="The template and its content are removed. This can't be undone."
            buttonLabel="Delete template"
            confirmTitle={`Delete ${template.name}?`}
            onConfirm={remove}
          />
        </FormPanel>
      ) : null}
    </>
  );
}
