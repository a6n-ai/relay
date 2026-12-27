import { Description, DescriptionList } from "@foundry/ui/admin/description";
import { Skeleton } from "@foundry/ui/skeleton";
import type { DomainTab } from "../../shared/domains";
import { FormPanel } from "../form/form-parts";
import { ListSkeleton } from "../page/page-skeleton";
import { type Crumb, PageHeader } from "../shell/page-header";
import { BounceStats, BouncesTable, RECENT_BOUNCES } from "./bounces";
import { RecordsTable } from "./dns-records";
import { DomainSettings } from "./domain-settings";
import { RecordSection } from "./record-section";

const FACTS = ["Added", "DNS provider", "Sending region", "Bounce domain"];
const crumbs: Crumb[] = [{ label: "Domains", to: "/domains" }, { label: "Domain" }];

/** The domain page before its data: the same sections in the same places. */
export function DomainSkeleton({ tab }: { tab: DomainTab }) {
  if (tab === "addresses") return <ListSkeleton crumbs={[...crumbs, { label: "Addresses" }]} columns={1} rows={3} />;
  if (tab === "bounces")
    return (
      <>
        <PageHeader crumbs={[...crumbs, { label: "Bounces" }]} />
        <FormPanel className="max-w-none gap-10">
          <DescriptionList columns={2}>
            <Description title="Bounce domain" content={<Skeleton className="h-5 w-40" />} />
            <Description title="Sending region" content={<Skeleton className="h-5 w-40" />} />
          </DescriptionList>
          <BounceStats domains={undefined} domain="This domain" />
          <RecordSection title="Recent bounces" description={RECENT_BOUNCES}>
            <BouncesTable rows={undefined} />
          </RecordSection>
        </FormPanel>
      </>
    );
  if (tab === "settings")
    return (
      <>
        <PageHeader crumbs={[...crumbs, { label: "Settings" }]} />
        <FormPanel className="max-w-none gap-6">
          <DomainSettings domain={{ id: "", domain: "", protected: undefined, releasable: false }} />
        </FormPanel>
      </>
    );
  return (
    <>
      <PageHeader crumbs={crumbs} />
      <FormPanel className="max-w-none gap-10">
        <DescriptionList columns={2}>
          {FACTS.map((title) => (
            <Description key={title} title={title} content={<Skeleton className="h-5 w-40" />} />
          ))}
        </DescriptionList>
        <RecordSection title="DKIM" description="Signs your mail, so inboxes can tell it is really from you. Needed before you can send.">
          <RecordsTable records={undefined} label="DKIM" />
        </RecordSection>
        <RecordSection title="SPF" description="Lists Relay as allowed to send for this domain, and brings back mail that could not be delivered.">
          <RecordsTable records={undefined} label="SPF" />
        </RecordSection>
      </FormPanel>
    </>
  );
}
