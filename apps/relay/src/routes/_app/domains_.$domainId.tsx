import { loadingState } from "@foundry/navigation/loading";
import { Badge } from "../../components/kit/badge";
import { Button } from "../../components/kit/button";
import { EmptyState } from "../../components/kit/empty-state";
import { Note } from "../../components/kit/note";
import { toast } from "../../components/kit/toast";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { MailIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { AddressList } from "../../components/domains/address-list";
import { BounceDomainStatus } from "../../components/domains/bounce-domain";
import { DomainFacts } from "../../components/domains/domain-facts";
import { BounceStats, BouncesTable, RECENT_BOUNCES } from "../../components/domains/bounces";
import { AutoSetupButton, DnsHostButton } from "../../components/domains/dns-host-button";
import { RecordsTable } from "../../components/domains/dns-records";
import { DomainSkeleton } from "../../components/domains/domain-skeleton";
import { DomainSettings } from "../../components/domains/domain-settings";
import { RecordSection } from "../../components/page/record-section";
import { SearchInput } from "../../components/kit/toolbar";
import { Toolbar } from "../../components/page/toolbar";
import { FormPanel } from "../../components/form/form-parts";
import { errorText } from "../../components/lib/error-text";
import { formatWhen } from "../../components/lib/format-date";
import { oneOf, str } from "../../components/lib/route-search";
import { orMissing } from "../../components/lib/scoped-load";
import { useCan } from "../../components/lib/use-can";
import { PageDenied } from "../../components/page/page-denied";
import { StatusBadge } from "../../components/page/status-badge";
import { type Crumb, PageHeader } from "../../components/shell/page-header";
import { checkDomainFn, fetchAddresses, openDomainFn } from "../../console/domains.fns";
import { fetchBounces } from "../../console/messages.fns";
import { type BounceState, DOMAIN_TABS, type DomainTab } from "../../shared/domains";

const CHECK_EVERY_MS = 30_000;
const domainsCrumb: Crumb = { label: "Domains", to: "/domains" };

export const Route = createFileRoute("/_app/domains_/$domainId")({
  // "setup" and "error" come from the DNS provider, when the owner is back from approving the records there.
  validateSearch: (search: Record<string, unknown>): { tab?: DomainTab; setup?: "done"; error?: string } => ({
    tab: oneOf(DOMAIN_TABS, search.tab),
    setup: oneOf(["done"], search.setup),
    error: str(search.error),
  }),
  loaderDeps: ({ search }) => ({ withBounces: search.tab === "bounces" }),
  loader: async ({ params, deps }) => {
    const [domain, addresses] = await Promise.all([orMissing(openDomainFn({ data: { id: params.domainId } })), fetchAddresses()]);
    if (!domain || !addresses) return null;
    if ("missing" in domain) return domain;
    // Null when the reader may not see the delivery log.
    const bounces = deps.withBounces ? await fetchBounces({ data: { domain: domain.domain } }) : null;
    return { domain, addresses: addresses.filter((a) => a.email.endsWith(`@${domain.domain}`)), bounces };
  },
  pendingComponent: loadingState(DomainPending),
  component: DomainPage,
});

const BOUNCE_NOTE: Record<BounceState, string | undefined> = {
  on: undefined,
  waiting: "The SPF records are being confirmed. This can take a few hours.",
  missing: "Add the SPF records too, so mailbox providers see this domain as the sender.",
  refused: "The SPF records are in place, but Relay could not switch them on. Mail still goes out.",
};

function DomainPending() {
  return <DomainSkeleton tab={Route.useSearch().tab ?? "records"} />;
}

function DomainPage() {
  const data = Route.useLoaderData();
  const { domainId } = Route.useParams();
  const { tab = "records", setup, error } = Route.useSearch();
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const canWrite = useCan({ sending: ["write"] });
  const [checking, setChecking] = useState(false);
  // The search on the Addresses and Bounces tabs: over what is loaded, so it needs no new read.
  const [query, setQuery] = useState("");
  const waiting = Boolean(canWrite && data && !("missing" in data) && data.domain.status !== "verified");

  // While setup is open the page checks by itself, so nobody has to keep pressing the button.
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      checkDomainFn({ data: { id: domainId } }).then(
        ({ status }) => {
          if (status === "verified") toast.success("Domain verified");
          return router.invalidate();
        },
        () => undefined, // The button reports errors; a missed background check is tried again.
      );
    }, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [waiting, domainId, router]);

  useEffect(() => {
    if (!setup) return;
    // The page can load twice on the way back, so the message has an id: a repeat replaces it.
    void router.navigate({ to: "/domains/$domainId", params: { domainId }, replace: true });
    if (error) {
      toast.error("The records were not added", { id: "dns-setup", description: "Try again, or add them yourself." });
      return;
    }
    toast.success("Records sent to Cloudflare", { id: "dns-setup", description: "They can take a few minutes to show up here." });
    checkDomainFn({ data: { id: domainId } }).then(
      () => router.invalidate(),
      () => undefined, // The button reports errors; the owner can check again.
    );
  }, [setup, error, domainId, router]);

  if (!data) return <PageDenied crumbs={[domainsCrumb, { label: "Domain" }]} />;
  if ("missing" in data) return <PageDenied crumbs={[domainsCrumb, { label: "Domain" }]} reason="not-found" label="Domain not found" />;
  const { domain: d, addresses, bounces } = data;
  const dkim = d.records.filter((r) => r.purpose === "dkim");
  const spf = d.records.filter((r) => r.purpose === "spf");
  const spfMissing = spf.some((r) => r.status === "missing" || r.status === "different");
  const provider = d.host?.provider ?? "your DNS provider";

  async function check() {
    setChecking(true);
    try {
      const { status, bounces } = await checkDomainFn({ data: { id: domainId } });
      if (status === "verified") toast.success("Domain verified", { description: BOUNCE_NOTE[bounces] });
      else toast("Not verified yet", { description: "DNS can take a while to update." });
      await router.invalidate();
    } catch (err) {
      toast.error(errorText(err, "Could not check the domain"));
    } finally {
      setChecking(false);
    }
  }

  const needle = query.trim().toLowerCase();
  const matches = (...values: (string | null | undefined)[]) => !needle || values.some((v) => v?.toLowerCase().includes(needle));
  const here: Crumb = { label: d.domain, to: "/domains/$domainId", params: { domainId } };
  if (tab === "addresses") {
    const add = canWrite ? (
      <Button variant={addresses.length > 0 ? "default" : "outline"} render={<Link to="/domains/addresses/new" search={{ domainId }} />}>
        Add address
      </Button>
    ) : undefined;
    return (
      <>
        <PageHeader
          crumbs={[domainsCrumb, here, { label: "Addresses" }]}
          description={`Your apps send from these addresses on ${d.domain}, and mail sent to them arrives in Mail.`}
          actions={addresses.length > 0 ? add : undefined}
        />
        <Toolbar search={<SearchInput value={query} onChange={setQuery} placeholder="Search addresses" />} />
        <FormPanel>
          <AddressList
            addresses={addresses.filter((a) => matches(a.email, a.appName, a.displayName))}
            empty={
              needle ? (
                "No addresses match."
              ) : (
                <EmptyState icon={MailIcon} title="No addresses yet" description={`Add an address like hello@${d.domain} to send from it.`} action={add} />
              )
            }
          />
        </FormPanel>
      </>
    );
  }
  if (tab === "settings") {
    const crumbs = [domainsCrumb, here, { label: "Settings" }];
    if (!shell.platformAdmin) return <PageDenied crumbs={crumbs} />;
    return (
      <>
        <PageHeader description="Sending and receiving for this domain." crumbs={crumbs} />
        <FormPanel className="gap-6">
          <DomainSettings domain={d} />
        </FormPanel>
      </>
    );
  }
  const spfRecords = (
    <RecordSection title="SPF" description="Lists Relay as allowed to send for this domain, and brings back mail that could not be delivered.">
      <RecordsTable records={spf} zone={d.host?.zone} label="SPF" />
    </RecordSection>
  );
  if (tab === "bounces") {
    return (
      <>
        <PageHeader
          crumbs={[domainsCrumb, here, { label: "Bounces" }]}
          description={`Where mail from ${d.domain} goes when it cannot be delivered, and what came back.`}
          actions={
            canWrite ? (
              <>
                {d.bounce && d.bounce.status !== "on" ? (
                  <Button variant="outline" disabled={checking} onClick={() => void check()}>
                    {checking ? "Checking…" : "Check records"}
                  </Button>
                ) : null}
                <Button render={<Link to="/domains/$domainId/bounce" params={{ domainId }} />}>{d.bounce ? "Change bounce domain" : "Set bounce domain"}</Button>
              </>
            ) : undefined
          }
        />
        <Toolbar search={<SearchInput value={query} onChange={setQuery} placeholder="Search bounces by address" />} />
        <FormPanel className="gap-8">
          <DomainFacts
            facts={[
              { header: "Bounce domain", value: <BounceDomainStatus bounce={d.bounce} recordsFound={!spfMissing} /> },
              { header: "Sending region", value: d.sesRegion },
            ]}
          />
          {bounces ? (
            <>
              <BounceStats domains={bounces.domains} domain={d.domain} />
              <RecordSection title="Recent bounces" description={RECENT_BOUNCES}>
                <BouncesTable rows={bounces.rows.filter((b) => matches(b.toEmail, b.fromEmail))} domain={d.domain} searched={Boolean(needle)} />
              </RecordSection>
              {bounces.nextCursor ? (
                <Button variant="outline" className="self-start" render={<Link to="/messages/bounces" search={{ domain: d.domain }} />}>
                  View all bounces
                </Button>
              ) : null}
            </>
          ) : null}
          {spfRecords}
        </FormPanel>
      </>
    );
  }
  const facts = (
    <DomainFacts
      facts={[
        { header: "Added", value: formatWhen(d.createdAt) },
        { header: "DNS provider", value: d.host?.provider ?? "Not found" },
        { header: "Sending region", value: d.sesRegion },
        { header: "Bounce domain", value: <BounceDomainStatus bounce={d.bounce} recordsFound={!spfMissing} compact /> },
      ]}
    />
  );
  const tables = (
    <>
      <RecordSection title="DKIM" description="Signs your mail, so inboxes can tell it is really from you. Needed before you can send.">
        <RecordsTable records={dkim} zone={d.host?.zone} label="DKIM" />
      </RecordSection>
      {spfRecords}
    </>
  );
  return (
    <>
      <PageHeader description="Sending and receiving for this domain."
        crumbs={[domainsCrumb, { label: d.domain }]}
        badge={
          <>
            <StatusBadge status={d.status} />
            {d.protected ? <Badge variant="outline">Protected</Badge> : null}
          </>
        }
        actions={
          canWrite ? (
            <>
              <Button variant={d.setupUrl ? "outline" : "default"} disabled={checking} onClick={() => void check()}>
                {checking ? "Checking…" : "Check records"}
              </Button>
              <AutoSetupButton url={d.setupUrl} />
            </>
          ) : undefined
        }
      />
      <FormPanel className="gap-8">
        {facts}
        {d.status !== "verified" ? (
          <Note variant={d.status === "failed" ? "error" : "warning"} action={<DnsHostButton host={d.host} />}>
            {d.status === "failed"
              ? `The check failed. Compare these records with the ones at ${provider}.`
              : d.setupUrl
                ? "Approve these records at Cloudflare and they are added for you, or add them yourself. Relay keeps checking, which can take a few hours."
                : `Add these records at ${provider}. You can send from ${d.domain} once the DKIM records are verified, which can take a few hours.`}
          </Note>
        ) : spfMissing ? (
          <Note variant="warning">
            Mail is going out, but SPF is not set up for this domain. Add the SPF records at {provider} so mailbox providers see {d.domain} as the sender.
          </Note>
        ) : null}
        {tables}
      </FormPanel>
    </>
  );
}
