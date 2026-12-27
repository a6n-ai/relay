import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { Description, DescriptionList } from "@foundry/ui/admin/description";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { Note } from "@foundry/ui/admin/note";
import { SearchTabs } from "@foundry/ui/admin/search-tabs";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { MailIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { AddressList } from "../../components/domains/address-list";
import { RecordsTable } from "../../components/domains/dns-records";
import { DomainSettings } from "../../components/domains/domain-settings";
import { DomainSteps } from "../../components/domains/domain-steps";
import { FormPanel } from "../../components/form/form-parts";
import { errorText } from "../../components/lib/error-text";
import { formatWhen } from "../../components/lib/format-date";
import { oneOf } from "../../components/lib/route-search";
import { orMissing } from "../../components/lib/scoped-load";
import { useCan } from "../../components/lib/use-can";
import { PageDenied } from "../../components/page/page-denied";
import { DetailSkeleton } from "../../components/page/page-skeleton";
import { StatusBadge } from "../../components/page/status-badge";
import { type Crumb, PageHeader } from "../../components/shell/page-header";
import { checkDomainFn, fetchAddresses, openDomainFn } from "../../console/domains.fns";
import type { BounceState } from "../../shared/domains";

const TABS = [
  { value: "records", label: "Records" },
  { value: "addresses", label: "Addresses" },
  { value: "settings", label: "Settings" },
];
const CHECK_EVERY_MS = 30_000;
const domainsCrumb: Crumb = { label: "Domains", to: "/domains" };

export const Route = createFileRoute("/_app/domains_/$domainId")({
  validateSearch: (search: Record<string, unknown>): { tab?: "records" | "addresses" | "settings" } => ({
    tab: oneOf(["records", "addresses", "settings"] as const, search.tab),
  }),
  loader: async ({ params }) => {
    const [domain, addresses] = await Promise.all([orMissing(openDomainFn({ data: { id: params.domainId } })), fetchAddresses()]);
    if (!domain || !addresses) return null;
    if ("missing" in domain) return domain;
    return { domain, addresses: addresses.filter((a) => a.email.endsWith(`@${domain.domain}`)) };
  },
  pendingComponent: () => <DetailSkeleton crumbs={[domainsCrumb, { label: "Domain" }]} />,
  component: DomainPage,
});

const BOUNCE_NOTE: Record<BounceState, string | undefined> = {
  on: undefined,
  waiting: "The SPF records are being confirmed. This can take a few hours.",
  missing: "Add the SPF records too, so mailbox providers see this domain as the sender.",
  refused: "The SPF records are in place, but Relay could not switch them on. Mail still goes out.",
};

function DomainPage() {
  const data = Route.useLoaderData();
  const { domainId } = Route.useParams();
  const { tab = "records" } = Route.useSearch();
  const { shell } = Route.useRouteContext();
  const router = useRouter();
  const canWrite = useCan({ sending: ["write"] });
  const [checking, setChecking] = useState(false);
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

  if (!data) return <PageDenied crumbs={[domainsCrumb, { label: "Domain" }]} />;
  if ("missing" in data) return <PageDenied crumbs={[domainsCrumb, { label: "Domain" }]} reason="not-found" label="Domain not found" />;
  const { domain: d, addresses } = data;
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

  return (
    <>
      <PageHeader
        crumbs={[domainsCrumb, { label: d.domain }]}
        badge={
          <>
            <StatusBadge status={d.status} />
            {d.protected ? <Badge variant="outline">Protected</Badge> : null}
          </>
        }
        actions={
          canWrite ? (
            <Button disabled={checking} onClick={() => void check()}>
              {checking ? "Checking…" : "Check records"}
            </Button>
          ) : undefined
        }
      />
      <FormPanel className="max-w-none">
        <DescriptionList columns={3}>
          <Description title="Added" content={formatWhen(d.createdAt)} />
          <Description title="DNS provider" content={d.host?.provider ?? "Not found"} />
          <Description title="Sending region" content={d.sesRegion} />
        </DescriptionList>
        <DomainSteps domain={d} />
      </FormPanel>
      <SearchTabs param="tab" tabs={TABS.filter((t) => t.value !== "settings" || shell.platformAdmin)} />
      <FormPanel className="max-w-none">
        {tab === "records" ? (
          <>
            {d.status !== "verified" ? (
              <Note>Add these records at {provider}. You can send from {d.domain} once the DKIM records are verified.</Note>
            ) : spfMissing ? (
              <Note variant="warning">
                Mail is going out, but SPF is not set up for this domain. Add the SPF records at {provider} so mailbox providers see {d.domain} as the sender.
              </Note>
            ) : null}
            <RecordSection title="DKIM" description="Signs your mail, so inboxes can tell it is really from you. Needed before you can send.">
              <RecordsTable records={dkim} zone={d.host?.zone} label="DKIM" />
            </RecordSection>
            <RecordSection title="SPF" description="Lists Relay as allowed to send for this domain, and brings back mail that could not be delivered.">
              <RecordsTable records={spf} zone={d.host?.zone} label="SPF" />
            </RecordSection>
          </>
        ) : null}
        {tab === "addresses" ? (
          <AddressList
            title="Addresses"
            description="Your apps send from these, and mail sent to them arrives in Mail."
            addresses={addresses}
            action={
              canWrite && addresses.length > 0 ? <Button variant="outline" render={<Link to="/domains/addresses/new" search={{ domain: d.domain }} />}>Add address</Button> : undefined
            }
            empty={
              <EmptyState
                icon={MailIcon}
                title="No addresses yet"
                description={`Add an address like hello@${d.domain} to send from it.`}
                action={
                  canWrite ? (
                    <Button variant="outline" render={<Link to="/domains/addresses/new" search={{ domain: d.domain }} />}>
                      Add address
                    </Button>
                  ) : undefined
                }
              />
            }
          />
        ) : null}
        {tab === "settings" && shell.platformAdmin ? <DomainSettings domain={d} /> : null}
      </FormPanel>
    </>
  );
}

function RecordSection({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {/* Inside this slot the table drops its own margins and frame. */}
      <div data-slot="card-content" className="overflow-hidden rounded-(--ui-radius-card) border">
        {children}
      </div>
    </section>
  );
}
