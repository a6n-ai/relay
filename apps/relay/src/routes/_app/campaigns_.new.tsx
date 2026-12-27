import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { PageDenied } from "../../components/page/page-denied";
import { AppField, needsAppChoice } from "../../components/form/app-field";
import { ChoiceField } from "../../components/form/choice-field";
import { NameField } from "../../components/form/text-field";
import { CreatePage, FormSection } from "../../components/page/create-page";
import { NoAppState } from "../../components/page/no-app-state";
import { FormActions } from "../../components/form/form-parts";
import { useCan } from "../../components/lib/use-can";
import { createCampaignFn } from "../../console/campaigns.fns";
import { fetchTemplates } from "../../console/templates.fns";
import { oneOf, str } from "../../components/lib/route-search";
import { NewWhatsAppCampaign } from "../../components/whatsapp/new-campaign-form";
import { fetchWhatsAppCampaignOptions } from "../../console/whatsapp.fns";
import { CAMPAIGN_CHANNELS, type CampaignChannel, CHANNEL_LABEL } from "../../shared/campaign-channel";
import { useSubmit } from "../../components/lib/use-submit";
import { startApp, liveApps } from "../../shared/scope";
import { useLoad } from "../../components/lib/use-load";
import type { Crumb } from "../../components/shell/page-header";

export const Route = createFileRoute("/_app/campaigns_/new")({
  validateSearch: (search: Record<string, unknown>): { appId?: string; channel?: CampaignChannel } => ({
    appId: str(search.appId),
    channel: oneOf(CAMPAIGN_CHANNELS, search.channel),
  }),
  loaderDeps: ({ search }) => ({ channel: search.channel }),
  loader: ({ deps }) => (deps.channel === "whatsapp" ? fetchWhatsAppCampaignOptions() : undefined),
  component: NewCampaignPage,
});

const crumbs: Crumb[] = [{ label: "Campaigns", to: "/campaigns" }, { label: "New campaign" }];

function NewCampaignPage() {
  const { channel = "email" } = Route.useSearch();
  const options = Route.useLoaderData();
  const navigate = useNavigate({ from: "/campaigns/new" });
  const canWrite = useCan({ campaign: ["write"] });
  const canSend = useCan({ campaign: ["send"] });
  if (!canWrite && !canSend) return <PageDenied crumbs={crumbs} />;
  const picker = (
    <ChoiceField
      id="campaign-channel"
      label="Channel"
      value={channel}
      onChange={(next) => void navigate({ search: (prev) => ({ ...prev, channel: oneOf(CAMPAIGN_CHANNELS, next) }) })}
      options={[
        { value: "email", label: CHANNEL_LABEL.email, description: "Write it here, then choose who gets it.", disabled: !canWrite },
        { value: "whatsapp", label: CHANNEL_LABEL.whatsapp, description: "Send a template Meta approved.", disabled: !canSend },
      ]}
    />
  );
  return channel === "whatsapp" ? <NewWhatsAppCampaign options={options ?? null} crumbs={crumbs} channel={picker} /> : <NewEmailCampaign channel={picker} />;
}

function NewEmailCampaign({ channel }: { channel: ReactNode }) {
  const { appId: scopeParam } = Route.useSearch();
  const { shell } = Route.useRouteContext();
  const apps = liveApps(shell.apps);
  const canWrite = useCan({ campaign: ["write"] });
  const navigate = useNavigate();
  const scopedAppId = apps.some((a) => a.id === scopeParam) ? scopeParam : undefined;
  const [app, setApp] = useState(startApp(apps, scopedAppId) ?? "");
  const [name, setName] = useState("");
  const [template, setTemplate] = useState("blank");
  const [choices, setChoices] = useState<{ id: string; name: string; subject?: string }[]>([]);
  const { pending, run } = useSubmit();

  useEffect(() => setTemplate("blank"), [app]);
  useLoad(app ? () => fetchTemplates({ data: { appId: app } }) : null, [app], {
    onData: (t) => setChoices(t?.rows ?? []),
    onError: () => setChoices([]),
    fallback: "Could not load the templates.",
  });

  if (!canWrite) {
    return <PageDenied crumbs={crumbs} />;
  }
  if (apps.length === 0) return <NoAppState crumbs={crumbs} what="Campaigns" />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      const templateId = template !== "blank" ? template : undefined;
      return createCampaignFn({ data: { appId: app, name, templateId } });
    }, "Could not create this campaign.", {
      success: "Campaign created",
      description: name,
      invalidate: false,
      after: (campaign) => navigate({ to: "/campaigns/$campaignId", params: { campaignId: campaign.id }, search: { appId: app } }),
    });
  }

  const describe = choices.length <= 2;
  const choose = needsAppChoice(apps, scopedAppId);
  return (
    <CreatePage
      crumbs={crumbs}
      description="Write a message and send it to the people on your segments."
      onSubmit={submit}
      actions={
        <FormActions
          onCancel={() => void navigate({ to: "/campaigns", search: { appId: scopedAppId } })}
          submitLabel="Create campaign"
          pending={pending}
          pendingLabel="Creating…"
          disabled={!name.trim()}
          disabledReason="Enter a name first."
        />
      }
    >
      <FormSection title="Details" description="Name the campaign and pick where it starts.">
        {channel}
        <AppField apps={apps} scopedAppId={scopedAppId} value={app} onChange={setApp} id="campaign-app" autoFocus={choose} />
        <NameField id="campaign-name" autoFocus={!choose} placeholder="Product update" value={name} onChange={(e) => setName(e.target.value)} />
        <ChoiceField
          id="campaign-template"
          label="Start from"
          value={template}
          onChange={setTemplate}
          options={[
            { value: "blank", label: "Blank campaign", description: describe ? "Write it from scratch." : undefined },
            ...choices.map((t) => ({ value: t.id, label: t.name, description: describe ? t.subject || "Copies this template's content." : undefined })),
          ]}
        />
      </FormSection>
    </CreatePage>
  );
}
