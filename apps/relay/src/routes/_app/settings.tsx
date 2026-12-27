import { TextField } from "../../components/form/text-field";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { FixedField } from "../../components/form/fixed-field";
import { FormError, FormPanel } from "../../components/form/form-parts";
import { DeleteWorkspaceCard } from "../../components/settings/delete-workspace-card";
import { SettingsCard, SettingsForm } from "../../components/page/settings-card";
import { FormSkeleton } from "../../components/page/page-skeleton";
import { PageHeader } from "../../components/shell/page-header";
import { useCan } from "../../components/lib/use-can";
import { fetchCountry, setCountryFn } from "../../console/country.fns";
import { renameWorkspaceFn } from "../../console/workspaces.fns";
import { ChoiceField } from "../../components/form/choice-field";
import { countryOptions, profileFor, type CountryProfile } from "../../shared/countries";
import { isSuspended, NAME_MAX } from "../../shared/limits";
import { useSubmit } from "../../components/lib/use-submit";

export const Route = createFileRoute("/_app/settings")({
  staticData: { title: "Settings", copy: "Your workspace name and who has access." },
  loader: () => fetchCountry(),
  pendingComponent: () => <FormSkeleton />,
  component: GeneralPage,
});

function WorkspaceNameCard({ name: current, slug }: { name: string; slug: string }) {
  const canRename = useCan({ organization: ["update"] });
  const [name, setName] = useState(current);
  const { pending, error, run } = useSubmit();
  const next = name.trim();

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      await renameWorkspaceFn({ data: { name: next } });
    }, "Could not rename the workspace.", { success: "Workspace renamed", description: next });
  }

  return (
    <SettingsForm
      title="Workspace name"
      description="The name shown in the workspace switcher."
      hint={`Up to ${NAME_MAX} characters.`}
      dirty={Boolean(next) && next !== current}
      pending={pending}
      saveLabel="Save name"
      canWrite={canRename}
      invalidReason={!next ? "Enter a name first." : undefined}
      onSubmit={submit}
    >
      <TextField id="workspace-name" label="Workspace name" hideLabel required maxLength={NAME_MAX} readOnly={!canRename} value={name} onChange={(e) => setName(e.target.value)} />
      <FixedField label="Short name" value={slug} hint="Create a new workspace to use a different address." />
      <FormError message={error} />
    </SettingsForm>
  );
}

function CountryCard({ country: current }: { country: CountryProfile }) {
  const canEdit = useCan({ organization: ["update"] });
  const router = useRouter();
  const [code, setCode] = useState<string>(current.code);
  const { pending, error, run } = useSubmit();
  const chosen = profileFor(code);

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      await setCountryFn({ data: { country: code } });
      await router.invalidate();
    }, "Could not change the country.", { success: "Country saved", description: chosen.name });
  }

  return (
    <SettingsForm
      title="Country"
      description="Where your business is based. Marketing rules, invoice currency and tax, and how long mail is kept will follow it as they are switched on."
      hint="Ask support if you are not sure which to choose."
      dirty={code !== current.code}
      pending={pending}
      saveLabel="Save country"
      canWrite={canEdit}
      invalidReason={code === "OTHER" ? "Choose a country first." : undefined}
      onSubmit={submit}
    >
      <ChoiceField id="workspace-country" label="Country" hideLabel value={code} onChange={setCode} options={countryOptions} />
      <FormError message={error} />
    </SettingsForm>
  );
}

function GeneralPage() {
  const country = Route.useLoaderData();
  const { shell } = Route.useRouteContext();
  const active = shell.active;
  const suspended = isSuspended(active?.status);
  return (
    <>
      <PageHeader />
      <FormPanel>
        {suspended ? (
          <SettingsCard
            title="Workspace suspended"
            description="Sending and changes are paused while the workspace is suspended. Contact support to resume it."
          />
        ) : null}
        {active ? <WorkspaceNameCard key={`${active.id}-${active.name}`} name={active.name} slug={active.slug} /> : null}
        {country ? <CountryCard key={country.code} country={country} /> : null}
        {active ? <DeleteWorkspaceCard slug={active.slug} /> : null}
      </FormPanel>
    </>
  );
}
