import { SearchInput } from "../kit/toolbar";
import { Toolbar } from "../page/toolbar";
import { AddressList } from "./address-list";
import type { DomainTab } from "../../shared/domains";
import { FormPanel } from "../form/form-parts";
import { type Crumb, PageHeader } from "../shell/page-header";
import { BounceStats, BouncesTable, RECENT_BOUNCES } from "./bounces";
import { RecordsTable } from "./dns-records";
import { DomainFacts } from "./domain-facts";
import { DomainSettings } from "./domain-settings";
import { RecordSection } from "../page/record-section";

const FACTS = ["Added", "DNS provider", "Sending region", "Bounce domain"];
const crumbs: Crumb[] = [{ label: "Domains", to: "/domains" }, { label: "Domain" }];

/** The domain page before its data: the same sections in the same places. */
export function DomainSkeleton({ tab }: { tab: DomainTab }) {
  if (tab === "addresses")
    return (
      <>
        <PageHeader crumbs={[...crumbs, { label: "Addresses" }]} />
        <Toolbar search={<SearchInput value="" onChange={() => {}} placeholder="Search addresses" />} />
        <FormPanel>
          <AddressList addresses={undefined} empty={null} />
        </FormPanel>
      </>
    );
  if (tab === "bounces")
    return (
      <>
        <PageHeader crumbs={[...crumbs, { label: "Bounces" }]} />
        <Toolbar search={<SearchInput value="" onChange={() => {}} placeholder="Search bounces by address" />} />
        <FormPanel className="max-w-none gap-8">
          <DomainFacts loading facts={["Bounce domain", "Sending region"].map((header) => ({ header, value: null }))} />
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
      <FormPanel className="max-w-none gap-8">
        <DomainFacts loading facts={FACTS.map((header) => ({ header, value: null }))} />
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
