import type { ReactNode } from "react";
import { ResourceTable } from "../page/resource-table";
import { RecordFrame } from "../page/record-section";

export type Fact = { header: string; value: ReactNode };

/** A domain's details as a one-row table, like the record tables under it. Without values it is the loading state. */
export function DomainFacts({ facts, loading = false }: { facts: Fact[]; loading?: boolean }) {
  return (
    <RecordFrame>
      <ResourceTable
        columns={facts.map((f) => ({ header: f.header, cell: () => f.value }))}
        rows={loading ? undefined : [facts]}
        rowKey={() => "domain"}
        empty={null}
        waitingRows={1}
      />
    </RecordFrame>
  );
}
