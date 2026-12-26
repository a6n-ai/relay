import { Button } from "@foundry/ui/admin/button";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { PageDenied } from "../../components/page/page-denied";
import { AppField, needsAppChoice } from "../../components/form/app-field";
import { CreatePage, FormSection } from "../../components/page/create-page";
import { FormActions, FormError } from "../../components/form/form-parts";
import { NoAppState } from "../../components/page/no-app-state";
import { PageHeader } from "../../components/shell/page-header";
import { useCan } from "../../components/lib/use-can";
import { createTemplateFn } from "../../console/templates.fns";
import { str } from "../../components/lib/route-search";
import { startApp, liveApps } from "../../shared/scope";
import { useSubmit } from "../../components/lib/use-submit";
import type { Crumb } from "../../components/shell/page-header";

export const Route = createFileRoute("/_app/templates_/new")({
  validateSearch: (search: Record<string, unknown>): { appId?: string } => ({
    appId: str(search.appId),
  }),
  component: NewTemplatePage,
});

const crumbs: Crumb[] = [
  { label: "Templates", to: "/templates" },
  { label: "New template" },
];

/** Opens the editor on a new untitled template. It asks something only when the app is not clear. */
function NewTemplatePage() {
  const { appId: scopeParam } = Route.useSearch();
  const { shell } = Route.useRouteContext();
  const apps = liveApps(shell.apps);
  const canWrite = useCan({ template: ["write"] });
  const navigate = useNavigate();
  const scopedAppId = apps.some((a) => a.id === scopeParam) ? scopeParam : undefined;
  const [app, setApp] = useState(startApp(apps, scopedAppId) ?? "");
  const { pending, error, run } = useSubmit();
  const choose = needsAppChoice(apps, scopedAppId);
  const started = useRef(false);

  const create = () =>
    run(async () => {
      const template = await createTemplateFn({ data: { appId: app, input: { name: "Untitled template" } } });
      // Replaced, so Back goes to the list instead of making another template.
      await navigate({ to: "/templates/$templateId", params: { templateId: template.id }, search: { appId: app }, replace: true });
    }, "Could not create this template.");

  const direct = canWrite && apps.length > 0 && !choose;
  useEffect(() => {
    if (!direct || started.current) return;
    started.current = true;
    void create();
  });

  if (!canWrite) {
    return <PageDenied crumbs={crumbs} />;
  }
  if (apps.length === 0) return <NoAppState crumbs={crumbs} what="Templates" />;
  if (!choose) {
    return (
      <>
        <PageHeader crumbs={crumbs} showTitle={false} />
        <div className="grid justify-items-center gap-3 p-12">
          {error ? (
            <>
              <FormError message={error} />
              <Button variant="secondary" disabled={pending} onClick={() => void create()}>
                Try again
              </Button>
            </>
          ) : (
            <p role="status" className="text-muted-foreground text-sm">
              Opening a new template…
            </p>
          )}
        </div>
      </>
    );
  }
  return (
    <CreatePage
      crumbs={crumbs}
      description="Reusable email content with merge fields for your campaigns."
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void create();
      }}
      actions={
        <>
          <FormError message={error} />
          <FormActions
            onCancel={() => void navigate({ to: "/templates", search: { appId: scopedAppId } })}
            submitLabel="Create template"
            pending={pending}
            pendingLabel="Creating…"
          />
        </>
      }
    >
      <FormSection title="App" description="Pick the app that uses this template.">
        <AppField apps={apps} scopedAppId={scopedAppId} value={app} onChange={setApp} id="template-app" autoFocus />
      </FormSection>
    </CreatePage>
  );
}
