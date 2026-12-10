import { Button } from "@foundry/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@foundry/ui/table";
import { usePagedQuery } from "./hooks";
import { EmptyState } from "./parts/empty-state";
import { ErrorState, FormError, errorCopy } from "./parts/error-state";
import { formatWhen } from "./parts/format";
import { StatusBadge } from "./parts/status-badge";

export function Campaigns({ onOpen, onCreate }: { onOpen: (id: string) => void; onCreate: () => void }) {
  const list = usePagedQuery(["campaigns"], (c, cursor) => c.campaigns.list(cursor));
  if (list.error) return <ErrorState error={list.error} onRetry={list.reload} />;
  if (list.loading)
    return (
      <p role="status" className="p-4 text-sm text-muted-foreground">
        Loading
      </p>
    );
  if (list.rows.length === 0)
    return (
      <EmptyState
        title="No campaigns yet"
        description="Create a campaign to send one email to a list."
        action={<Button onClick={onCreate}>Create campaign</Button>}
      />
    );
  return (
    <div className="grid gap-4">
      <div className="flex justify-end">
        <Button onClick={onCreate}>Create campaign</Button>
      </div>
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
      <FormError message={errorCopy(list.moreError)} />
      {list.hasMore ? (
        <div className="flex justify-center">
          <Button variant="outline" disabled={list.loadingMore} onClick={() => void list.loadMore()}>
            Load more
          </Button>
        </div>
      ) : null}
    </div>
  );
}
