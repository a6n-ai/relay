import { Badge } from "@foundry/ui/admin/badge";
import { Entity, EntityContent, EntityList } from "@foundry/ui/admin/entity";
import { MiddleTruncate } from "@foundry/ui/admin/middle-truncate";
import { Button } from "@foundry/ui/admin/button";
import type { ReactNode } from "react";
import type { fetchDomains } from "../../console/domains.fns";
import { type RowAction, RowMenu } from "../page/row-menu";
import { StatusBadge } from "../page/status-badge";
import { DnsRecords, LazyDnsRecords } from "./dns-records";

type Domain = NonNullable<Awaited<ReturnType<typeof fetchDomains>>>[number];

const PROTECTED_HINT = "Mail sent from this domain stops if it is released or deleted.";
// A domain with the addresses on it underneath, so what is sent from where reads as one thing.
export function DomainRow({ domain: d, addresses, actions, onCheck, children }: { domain: Domain; addresses: number; actions: RowAction[]; onCheck?: () => void; children?: ReactNode }) {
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
              {d.protected ? (
                <Badge variant="outline" title={PROTECTED_HINT}>
                  Protected
                </Badge>
              ) : null}
              <span>
                {d.sesRegion} · {addresses} {addresses === 1 ? "address" : "addresses"}
              </span>
            </span>
          }
        />
      </Entity>
      {children ? (
        <div className="px-4 pb-3">
          <EntityList>{children}</EntityList>
        </div>
      ) : null}
      <div className="px-4">
        {d.records ? <DnsRecords domain={d.domain} records={d.records} defaultExpanded={d.status !== "verified"} /> : <LazyDnsRecords id={d.id} domain={d.domain} />}
      </div>
    </li>
  );
}
