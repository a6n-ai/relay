import type { CampaignFilter } from "@relay/sdk";
import { Button } from "@foundry/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@foundry/ui/table";
import { useEffect, useRef, useState } from "react";
import { usePagedQuery } from "./hooks";
import { CampaignFilters } from "./parts/campaign-filters";
import { EmptyState } from "./parts/empty-state";
import { ErrorState, ErrorToast, errorCopy } from "./parts/error-state";
import { formatWhen } from "./parts/format";
import { StatusBadge } from "./parts/status-badge";

export function Campaigns({ onOpen, onCreate }: { onOpen: (id: string) => void; onCreate: () => void }) {
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQ(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);
  const filter = { ...(q ? { q } : {}), ...(status ? { status: status as CampaignFilter["status"] } : {}) };
  const filtered = q !== "" || status !== "";
  const list = usePagedQuery(["campaigns", q, status], (c, cursor) => c.campaigns.list(cursor, filter));
  // Keeps the toolbar (and the typing focus in it) mounted across reloads once there is something to filter.
  const toolbarShown = useRef(false);
  if (list.error) return <ErrorState error={list.error} onRetry={list.reload} />;
  if (list.loading && !toolbarShown.current && !filtered)
    return (
      <p role="status" className="p-4 text-sm text-muted-foreground">
        Loading
      </p>
    );
  if (!list.loading && list.rows.length === 0 && !filtered)
    return (
      <EmptyState
        title="No campaigns yet"
        description="Create a campaign to send one email to a list."
        action={<Button onClick={onCreate}>Create campaign</Button>}
      />
    );
  toolbarShown.current = true;
  const clear = () => {
    setTyped("");
    setQ("");
    setStatus("");
  };
  return (
    <div className="grid gap-4">
      <CampaignFilters
        search={typed}
        onSearch={setTyped}
        status={status}
        onStatus={setStatus}
        action={<Button onClick={onCreate}>Create campaign</Button>}
      />
      {list.loading ? (
        <p role="status" className="p-4 text-sm text-muted-foreground">
          Loading
        </p>
      ) : list.rows.length === 0 ? (
        <EmptyState
          title="No campaigns match"
          description="Try a different name or status."
          action={
            <Button variant="outline" onClick={clear}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.rows.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    <button type="button" className="text-left font-medium underline-offset-4 hover:underline" onClick={() => onOpen(c.id)}>
                      {c.name}
                    </button>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={c.status} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">{formatWhen(c.updatedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ErrorToast message={errorCopy(list.moreError)} />
          {list.hasMore ? (
            <div className="flex justify-center">
              <Button variant="outline" disabled={list.loadingMore} onClick={() => void list.loadMore()}>
                Load more
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
