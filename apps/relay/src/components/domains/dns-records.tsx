import { Collapse } from "@foundry/ui/admin/collapse";
import { MiddleTruncate } from "@foundry/ui/admin/middle-truncate";
import { TextWithCopyButton } from "@foundry/ui/admin/text-with-copy-button";
import { Hint } from "../form/text";

type DnsRecord = { type: "CNAME"; name: string; value: string };

export function DnsRecords({ domain, records, defaultExpanded }: { domain: string; records: DnsRecord[]; defaultExpanded?: boolean }) {
  if (records.length === 0) return <Hint size="xs" className="py-2.5">DNS records are not available yet</Hint>;
  const copyable = (text: string, label: string) => (
    <TextWithCopyButton textToCopy={text} textLabel={label} ellipsis>
      <MiddleTruncate value={text} tail={16} className="font-mono" />
    </TextWithCopyButton>
  );
  return (
    <Collapse size="small" title={`DNS records (${records.length})`} defaultExpanded={defaultExpanded} className="border-b-0">
      <ul className="flex flex-col gap-3 text-xs">
        {records.map((r, i) => (
          <li key={r.name} className="flex min-w-0 flex-col items-start">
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
