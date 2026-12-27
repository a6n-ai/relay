import { Badge } from "@foundry/ui/admin/badge";
import { Collapse } from "@foundry/ui/admin/collapse";
import { MiddleTruncate } from "@foundry/ui/admin/middle-truncate";
import { TextWithCopyButton } from "@foundry/ui/admin/text-with-copy-button";
import type { DnsRecord, DomainRecord, RecordStatus } from "../../shared/domains";
import { Hint } from "../form/text";
import { ResourceTable } from "../page/resource-table";

const STATUS = {
  verified: { tone: "success", label: "Verified" },
  found: { tone: "info", label: "Found" },
  different: { tone: "danger", label: "Different value" },
  missing: { tone: "warning", label: "Not found" },
  unknown: { tone: "neutral", label: "Not checked" },
} as const satisfies Record<RecordStatus, { tone: string; label: string }>;

// DNS hosts add the zone to every name themselves, so a full name pasted there would end in the domain twice.
const nameIn = (zone: string | undefined, name: string) => {
  if (!zone) return name;
  if (name === zone) return "@";
  return name.endsWith(`.${zone}`) ? name.slice(0, -zone.length - 1) : name;
};

const copyable = (text: string, label: string) => (
  <TextWithCopyButton textToCopy={text} textLabel={label} ellipsis>
    <MiddleTruncate value={text} tail={16} className="font-mono" />
  </TextWithCopyButton>
);

/** The records of one purpose, each with what DNS says about it. Undefined while the page loads. */
export function RecordsTable({ records, zone, label }: { records: DomainRecord[] | undefined; zone?: string; label: string }) {
  const numberOf = (r: DomainRecord) => (records?.indexOf(r) ?? 0) + 1;
  return (
    <ResourceTable
      columns={[
        { header: "Type", cell: (r) => r.type },
        { header: "Name", cell: (r) => copyable(nameIn(zone, r.name), `name of ${label} record ${numberOf(r)}`) },
        { header: "Value", cell: (r) => copyable(r.value, `value of ${label} record ${numberOf(r)}`) },
        ...(records?.some((r) => r.priority) ? [{ header: "Priority", numeric: true, cell: (r: DomainRecord) => r.priority ?? "—" }] : []),
        { header: "Status", cell: (r) => <Badge variant={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge> },
      ]}
      rows={records}
      rowKey={(r) => `${r.type} ${r.name}`}
      empty="DNS records are not available yet. Try again in a minute."
    />
  );
}

/** A plain list of records, for removing them again. */
export function DnsRecords({ domain, records }: { domain: string; records: DnsRecord[] }) {
  if (records.length === 0) return <Hint size="xs" className="py-2.5">DNS records are not available yet</Hint>;
  return (
    <Collapse size="small" title={`DNS records (${records.length})`} className="border-b-0">
      <ul className="flex flex-col gap-3 text-xs">
        {records.map((r, i) => (
          <li key={`${r.type} ${r.name}`} className="flex min-w-0 flex-col items-start">
            {copyable(r.name, `name of record ${i + 1} for ${domain}`)}
            <span className="flex max-w-full min-w-0 items-center gap-1">
              <span className="shrink-0">{r.type} to</span>
              {copyable(r.value, `value of record ${i + 1} for ${domain}`)}
            </span>
          </li>
        ))}
      </ul>
    </Collapse>
  );
}
