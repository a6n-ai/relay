import { Entity, EntityContent } from "@foundry/ui/admin/entity";
import { MiddleTruncate } from "@foundry/ui/admin/middle-truncate";
import { Note, NoteLabel } from "@foundry/ui/admin/note";
import { Button } from "@foundry/ui/admin/button";
import type { fetchDomains } from "../../console/domains.fns";
import { type RowAction, RowMenu } from "../page/row-menu";
import { StatusBadge } from "../page/status-badge";
import { DnsRecords, LazyDnsRecords } from "./dns-records";

type Domain = NonNullable<Awaited<ReturnType<typeof fetchDomains>>>[number];

export function DomainRow({ domain: d, addresses, actions, onCheck }: { domain: Domain; addresses: number; actions: RowAction[]; onCheck?: () => void }) {
  return (
    <li>
      <Entity
        as="div"
        right={
          <>
            {onCheck ? (
              <Button variant="outline" onClick={onCheck}>
                Check now
              </Button>
            ) : null}
            <RowMenu actions={actions} label={`${d.domain} actions`} />
          </>
        }
      >
        <EntityContent
          fill
          title={<MiddleTruncate value={d.domain} tail={8} className="font-mono" />}
          description={
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <StatusBadge status={d.status} />
              <span>
                {d.sesRegion} · {addresses} {addresses === 1 ? "address" : "addresses"}
              </span>
            </span>
          }
        />
      </Entity>
      {d.protected ? (
        <div className="px-4 pb-3">
          <Note variant="warning">
            <NoteLabel>Protected</NoteLabel>
            Mail sent from this domain stops if it is released or deleted.
          </Note>
        </div>
      ) : null}
      <div className="px-4">
        {d.records ? <DnsRecords domain={d.domain} records={d.records} defaultExpanded={d.status !== "verified"} /> : <LazyDnsRecords id={d.id} domain={d.domain} />}
      </div>
    </li>
  );
}
