import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { ConsentFields } from "../../components/segments/consent-fields";
import { PageDenied } from "../../components/page/page-denied";
import { AppField, needsAppChoice } from "../../components/form/app-field";
import { NameField } from "../../components/form/text-field";
import { CreatePage, FormSection } from "../../components/page/create-page";
import { FormActions } from "../../components/form/form-parts";
import { NoAppState } from "../../components/page/no-app-state";
import { useCan } from "../../components/lib/use-can";
import { createSegmentFn } from "../../console/segments.fns";
import { type ConsentSource } from "../../shared/views";
import { str } from "../../components/lib/route-search";
import { startApp, liveApps } from "../../shared/scope";
import { useSubmit } from "../../components/lib/use-submit";
import type { Crumb } from "../../components/shell/page-header";

export const Route = createFileRoute("/_app/segments_/new")({
  validateSearch: (search: Record<string, unknown>): { appId?: string } => ({
    appId: str(search.appId),
  }),
  component: NewSegmentPage,
});

const crumbs: Crumb[] = [{ label: "Segments", to: "/segments" }, { label: "New segment" }];

function NewSegmentPage() {
  const { appId: scopeParam } = Route.useSearch();
  const { shell } = Route.useRouteContext();
  const apps = liveApps(shell.apps);
  const canWrite = useCan({ segment: ["write"] });
  const navigate = useNavigate();
  const scopedAppId = apps.some((a) => a.id === scopeParam) ? scopeParam : undefined;
  const [app, setApp] = useState(startApp(apps, scopedAppId) ?? "");
  const [name, setName] = useState("");
  const [consent, setConsent] = useState<ConsentSource>("express_optin");
  const [note, setNote] = useState("");
  const { pending, run } = useSubmit();

  if (!canWrite) {
    return <PageDenied crumbs={crumbs} />;
  }
  if (apps.length === 0) return <NoAppState crumbs={crumbs} what="Segments" />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      return createSegmentFn({ data: { appId: app, segment: { name, consentSource: consent, consentNote: note.trim() || undefined } } });
    }, "Could not create this segment.", {
      success: "Segment created",
      description: name,
      invalidate: false,
      after: (segment) => navigate({ to: "/segments/$segmentId", params: { segmentId: segment.id }, search: { appId: app } }),
    });
  }

  const choose = needsAppChoice(apps, scopedAppId);
  return (
    <CreatePage
      crumbs={crumbs}
      description="Segments hold the people a campaign sends to."
      onSubmit={submit}
      actions={
        <FormActions
          onCancel={() => void navigate({ to: "/segments", search: { appId: scopedAppId } })}
          submitLabel="Create segment"
          pending={pending}
          pendingLabel="Creating…"
          disabled={!name.trim()}
          disabledReason="Enter a name first."
        />
      }
    >
      <FormSection title="Details" description="Name the segment.">
        <AppField apps={apps} scopedAppId={scopedAppId} value={app} onChange={setApp} id="list-app" autoFocus={choose} />
        <NameField id="list-name" autoFocus={!choose} value={name} onChange={(e) => setName(e.target.value)} placeholder="Newsletter subscribers" />
      </FormSection>
      <FormSection title="Permission" description="We keep this as your record of consent.">
        <ConsentFields idPrefix="segment" consent={consent} onConsent={setConsent} note={note} onNote={setNote} />
      </FormSection>
    </CreatePage>
  );
}
