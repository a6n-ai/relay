import { Button } from "../../components/kit/button";
import { ChoiceboxGroup, ChoiceboxGroupItem } from "../../components/kit/choicebox";
import { EmptyState } from "../../components/kit/empty-state";
import { showError } from "../../components/kit/toast";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import Phone from "lucide-react/icons/phone";
import { type FormEvent, useState } from "react";
import { AppField, needsAppChoice } from "../../components/form/app-field";
import { useFieldErrors } from "../../components/form/field";
import { FormActions } from "../../components/form/form-parts";
import { Hint } from "../../components/form/text";
import { TextField } from "../../components/form/text-field";
import { useSubmit } from "../../components/lib/use-submit";
import { CreatePage, FormSection } from "../../components/page/create-page";
import { PageDenied } from "../../components/page/page-denied";
import { FormSkeleton } from "../../components/page/page-skeleton";
import { type Crumb, PageHeader } from "../../components/shell/page-header";
import { useMetaSignup } from "../../components/whatsapp/meta-signup";
import { showNotAdded } from "../../components/whatsapp/not-added";
import { connectOwnAppFn, connectSignupFn, fetchWhatsAppSignup } from "../../console/whatsapp.fns";
import { liveApps } from "../../shared/scope";

const crumbs: Crumb[] = [{ label: "WhatsApp accounts", to: "/settings/whatsapp" }, { label: "Connect account" }];

export const Route = createFileRoute("/_app/settings_/whatsapp_/connect")({
  loader: () => fetchWhatsAppSignup(),
  pendingComponent: () => <FormSkeleton crumbs={crumbs} />,
  component: ConnectPage,
});

const FIELDS = [
  { key: "wabaId", label: "WhatsApp account ID", hint: "In your Meta app, under WhatsApp, API Setup.", ok: /^\d{5,30}$/, problem: "Enter the account ID, digits only." },
  { key: "metaAppId", label: "App ID", hint: "In your Meta app, under App settings, Basic.", ok: /^\d{5,30}$/, problem: "Enter the app ID, digits only." },
  { key: "appSecret", label: "App secret", hint: "On the same page. Relay stores it encrypted.", ok: /^[0-9a-f]{32}$/i, problem: "Enter the 32-character app secret." },
  { key: "accessToken", label: "Access token", hint: "A system user token from Meta Business settings. Relay stores it encrypted.", ok: /^\S{20,2000}$/, problem: "Enter the access token." },
] as const;
type Key = (typeof FIELDS)[number]["key"];
const SECRET: Key[] = ["appSecret", "accessToken"];

function ConnectPage() {
  const data = Route.useLoaderData();
  const { shell } = Route.useRouteContext();
  const apps = liveApps(shell.apps);
  const navigate = useNavigate();
  const signup = data?.signup ?? null;
  const [way, setWay] = useState<"relay" | "own">(signup ? "relay" : "own");
  const [choice, setChoice] = useState("");
  const [values, setValues] = useState<Record<Key, string>>({ wabaId: "", metaAppId: "", appSecret: "", accessToken: "" });
  const fe = useFieldErrors<Key>();
  const { pending, run } = useSubmit();
  const meta = useMetaSignup(signup);

  if (data === null) return <PageDenied crumbs={crumbs} />;
  if (apps.length === 0) {
    return (
      <>
        <PageHeader description="Link a WhatsApp Business account to this workspace." crumbs={crumbs} />
        <EmptyState
          icon={Phone}
          title="Create an app first"
          description="WhatsApp numbers belong to an app."
          action={<Button render={<Link to="/apps/new" />}>New app</Button>}
        />
      </>
    );
  }
  const appId = apps.length === 1 ? apps[0]!.id : choice;

  const save = (action: () => ReturnType<typeof connectOwnAppFn>) =>
    run(action, "Could not connect this account.", {
      success: "WhatsApp account connected",
      invalidate: false,
      after: (connected) => {
        showNotAdded(connected);
        return navigate({ to: "/settings/whatsapp/$accountId", params: { accountId: connected.id } });
      },
    });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!appId) return showError("Choose an app first.");
    if (way === "relay") {
      const result = await meta.open();
      if (!result) return showError("Meta's window was closed before it finished. Nothing was connected.");
      return save(() => connectSignupFn({ data: { appId, ...result } }));
    }
    const typed = Object.fromEntries(FIELDS.map((f) => [f.key, values[f.key].trim()])) as Record<Key, string>;
    const wrong = FIELDS.filter((f) => !f.ok.test(typed[f.key]));
    if (wrong.length > 0) return fe.set(Object.fromEntries(wrong.map((f) => [f.key, f.problem])));
    return save(() => connectOwnAppFn({ data: { appId, ...typed } }));
  }

  const waiting = way === "relay" && meta.state !== "ready";
  return (
    <CreatePage
      crumbs={crumbs}
      description="Connect a WhatsApp account from Meta. Its numbers then work in Relay."
      onSubmit={(event) => void submit(event)}
      actions={
        <FormActions
          onCancel={() => void navigate({ to: "/settings/whatsapp" })}
          submitLabel={way === "relay" ? "Continue with Meta" : "Connect account"}
          pending={pending}
          pendingLabel="Connecting…"
          disabled={waiting}
          disabledReason={!waiting ? undefined : meta.state === "failed" ? "Meta's window could not load. Turn off your ad blocker for this page, then reload." : "Getting Meta's window ready."}
        />
      }
    >
      <FormSection title="App" description="The Relay app that sends from these numbers.">
        <AppField apps={apps} value={choice} onChange={setChoice} id="whatsapp-app" autoFocus={needsAppChoice(apps)} />
      </FormSection>
      <FormSection title="How to connect" description="Meta bills your business for messages either way. Relay never sees your card.">
        <ChoiceboxGroup label="How to connect" value={way} onChange={(v) => setWay(v as "relay" | "own")}>
          <ChoiceboxGroupItem
            value="relay"
            disabled={!signup}
            title="Relay's Meta app"
            description={signup ? "Sign in to Meta and pick your business account. Nothing to copy." : "Not open yet. Meta has to approve Relay first."}
          />
          <ChoiceboxGroupItem value="own" title="Your own Meta app" description="For a business that already has a Meta developer app." />
        </ChoiceboxGroup>
      </FormSection>
      {way === "own" ? (
        <FormSection title="Your Meta app" description="Copy these from Meta. Relay checks them before it saves anything.">
          {FIELDS.map((f) => (
            <TextField
              key={f.key}
              id={`whatsapp-${f.key}`}
              label={f.label}
              hint={f.hint}
              type={SECRET.includes(f.key) ? "password" : "text"}
              autoComplete="off"
              value={values[f.key]}
              error={fe.errors[f.key]}
              onClearError={() => fe.clear(f.key)}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
            />
          ))}
          <Hint>
            The token needs whatsapp_business_management and whatsapp_business_messaging.{" "}
            <a className="underline underline-offset-4" href="/docs/whatsapp/connect/" target="_blank" rel="noreferrer">
              Read the guide
            </a>
          </Hint>
        </FormSection>
      ) : null}
    </CreatePage>
  );
}
