import { loadingState } from "@foundry/navigation/loading";
import { Button } from "../../components/kit/button";
import { Skeleton } from "../../components/kit/skeleton";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { BounceNameForm } from "../../components/domains/bounce-name-form";
import { AutoSetupButton, DnsHostButton } from "../../components/domains/dns-host-button";
import { RecordsTable } from "../../components/domains/dns-records";
import { RecordFrame } from "../../components/domains/record-section";
import { SetupStep, SetupSteps } from "../../components/domains/setup-steps";
import { errorText } from "../../components/lib/error-text";
import { str } from "../../components/lib/route-search";
import { orMissing } from "../../components/lib/scoped-load";
import { useCan } from "../../components/lib/use-can";
import { useSubmit } from "../../components/lib/use-submit";
import { PageDenied } from "../../components/page/page-denied";
import { type Crumb, PageHeader } from "../../components/shell/page-header";
import { checkBounceNameFn, openDomainFn, setBounceDomainFn } from "../../console/domains.fns";
import { codeOf } from "../../shared/errors";

const TITLE = "Change bounce domain";
const COPY = "Mail that could not be delivered comes back to this name by itself. It is not a mailbox, so nobody sends from it or reads it.";
const domainsCrumb: Crumb = { label: "Domains", to: "/domains" };

// A name that cannot be used is the form's to explain; anything else is a failed page load.
const nameProblem = (err: unknown) => {
  const code = codeOf(err);
  if (code === "invalid bounce name" || code === "bounce name taken") return { error: errorText(err, "Choose another name.") };
  if (code === "not found") return null;
  throw err;
};

export const Route = createFileRoute("/_app/domains_/$domainId_/bounce")({
  // The name being set up. Nothing is saved before the last step, so the page can be left and opened again.
  validateSearch: (search: Record<string, unknown>): { name?: string } => ({ name: str(search.name) }),
  loaderDeps: ({ search }) => ({ name: search.name }),
  loader: async ({ params, deps: { name } }) => {
    const [domain, next] = await Promise.all([
      orMissing(openDomainFn({ data: { id: params.domainId } })),
      name ? checkBounceNameFn({ data: { id: params.domainId, name } }).catch(nameProblem) : null,
    ]);
    if (!domain || "missing" in domain) return domain;
    return { domain, next };
  },
  pendingComponent: loadingState(BounceSetupPending),
  component: BounceSetupPage,
});

function BounceSetupPending() {
  return (
    <>
      <PageHeader crumbs={[domainsCrumb, { label: "Domain" }, { label: TITLE }]} description={COPY} />
      <div className="px-4 pt-2 pb-8">
        <SetupSteps label="Bounce domain setup">
          <SetupStep state="next" title="Choose a name">
            <Skeleton className="h-40 max-w-2xl" />
          </SetupStep>
          <SetupStep state="next" title="Add its DNS records" />
          <SetupStep state="next" title="Start using it" />
        </SetupSteps>
      </div>
    </>
  );
}

function BounceSetupPage() {
  const data = Route.useLoaderData();
  const { domainId } = Route.useParams();
  const { name = "" } = Route.useSearch();
  const canWrite = useCan({ sending: ["write"] });
  const navigate = useNavigate();
  const router = useRouter();
  const [checking, setChecking] = useState(false);
  const { pending, run } = useSubmit();

  if (!data || !canWrite) return <PageDenied crumbs={[domainsCrumb, { label: TITLE }]} />;
  if ("missing" in data) return <PageDenied crumbs={[domainsCrumb, { label: TITLE }]} reason="not-found" label="Domain not found" />;
  const { domain: d, next } = data;
  const inUse = d.bounce?.status === "on" ? d.bounce.domain : null;
  const chosen = next && "records" in next ? next : null;
  const found = Boolean(chosen?.records.every((r) => r.status === "found"));
  const toBounces = () => navigate({ to: "/domains/$domainId", params: { domainId }, search: { tab: "bounces" } });
  const pick = (picked?: string) => navigate({ to: "/domains/$domainId/bounce", params: { domainId }, search: { name: picked } });

  async function check() {
    setChecking(true);
    try {
      await router.invalidate();
    } finally {
      setChecking(false);
    }
  }

  const start = () =>
    run(() => setBounceDomainFn({ data: { id: domainId, name } }), "Could not change the bounce domain.", {
      success: "Bounce domain changed",
      description: "Confirming it can take a few hours. This does not hold up your mail.",
      invalidate: false,
      after: async () => {
        await router.invalidate();
        await toBounces();
      },
    });

  return (
    <>
      <PageHeader
        crumbs={[
          domainsCrumb,
          { label: d.domain, to: "/domains/$domainId", params: { domainId } },
          { label: "Bounces", to: "/domains/$domainId", params: { domainId }, search: { tab: "bounces" } },
          { label: d.bounce ? TITLE : "Set bounce domain" },
        ]}
        description={COPY}
      />
      <div className="px-4 pt-2 pb-8">
        <SetupSteps label="Bounce domain setup">
          <SetupStep
            state={chosen ? "done" : "current"}
            title="Choose a name"
            description={chosen ? chosen.bounceDomain : "Any name that nothing else uses, such as send or bounces."}
            action={
              chosen ? (
                <Button variant="outline" onClick={() => void pick()}>
                  Change name
                </Button>
              ) : undefined
            }
          >
            {chosen ? null : (
              <BounceNameForm
                key={name}
                domain={d.domain}
                inUse={inUse}
                name={name}
                error={next && "error" in next ? next.error : null}
                onCancel={() => void toBounces()}
                onChoose={pick}
              />
            )}
          </SetupStep>
          <SetupStep
            state={!chosen ? "next" : found ? "done" : "current"}
            title="Add its DNS records"
            description={
              !chosen
                ? "Relay shows the records to add once you choose a name."
                : found
                  ? "Both records are in place."
                  : chosen.setupUrl
                    ? "Approve these records at Cloudflare and they are added for you, or add them yourself. New records can take a few minutes to show up."
                    : `Add these records at ${d.host?.provider ?? "your DNS provider"}, then check them. New records can take a few minutes to show up.`
            }
            action={
              chosen && !found ? (
                <div className="flex flex-wrap gap-2">
                  <DnsHostButton host={d.host} />
                  <Button variant={chosen.setupUrl ? "outline" : "default"} disabled={checking} onClick={() => void check()}>
                    {checking ? "Checking…" : "Check records"}
                  </Button>
                  <AutoSetupButton url={chosen.setupUrl} />
                </div>
              ) : undefined
            }
          >
            {chosen ? (
              <RecordFrame>
                <RecordsTable records={chosen.records} zone={d.host?.zone} label="SPF" />
              </RecordFrame>
            ) : null}
          </SetupStep>
          <SetupStep
            state={found ? "current" : "next"}
            title="Start using it"
            description={inUse ? `${inUse} stays in use until you switch. Keep its records until the new name says In use.` : "Nothing changes until you switch."}
            action={
              found ? (
                <Button disabled={pending} onClick={() => void start()}>
                  {pending ? "Saving…" : "Use bounce domain"}
                </Button>
              ) : undefined
            }
          />
        </SetupSteps>
      </div>
    </>
  );
}
