import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@foundry/ui/table";
import { useState, type FormEvent } from "react";
import { usePagedQuery, useRelayQuery } from "./hooks";
import { EmptyState } from "./parts/empty-state";
import { ErrorState, ErrorToast, errorCopy } from "./parts/error-state";
import { formatWhen } from "./parts/format";
import { NativeSelect } from "./parts/native-select";
import { StatusBadge, statusLabel } from "./parts/status-badge";

const STATUSES = ["queued", "sent", "failed", "suppressed"] as const;

export function Logs() {
  const [status, setStatus] = useState("");
  const [typed, setTyped] = useState("");
  const [email, setEmail] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const filter = { ...(status ? { status } : {}), ...(email ? { email } : {}) };
  const list = usePagedQuery([filter], (c, cursor) => c.messages.list(cursor ? { ...filter, cursor } : filter));

  const search = (e: FormEvent) => {
    e.preventDefault();
    setEmail(typed.trim());
  };

  return (
    <div className="grid gap-4">
      <form onSubmit={search} className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="relay-logs-status">Status</Label>
          <NativeSelect id="relay-logs-status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="relay-logs-email">Email</Label>
          <Input id="relay-logs-email" type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="name@example.com" />
        </div>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>

      {list.error ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : list.loading ? (
        <p role="status" className="p-4 text-sm text-muted-foreground">
          Loading
        </p>
      ) : list.rows.length === 0 ? (
        <EmptyState title="No messages found" description="Messages show up here as soon as they are sent." />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>From</TableHead>
                <TableHead>To</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.rows.map((m) => (
                <TableRow key={m.id}>
                  <TableCell>{m.fromEmail ?? "-"}</TableCell>
                  <TableCell>{m.toEmail ?? "-"}</TableCell>
                  <TableCell>
                    <button type="button" className="text-left font-medium underline-offset-4 hover:underline" onClick={() => setOpenId(m.id)}>
                      {m.subject || "(no subject)"}
                    </button>
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={m.status} direction={m.direction} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">{formatWhen(m.sentAt ?? m.createdAt)}</TableCell>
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

      {openId ? <Detail id={openId} onClose={() => setOpenId(null)} /> : null}
    </div>
  );
}

function Detail({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error, reload } = useRelayQuery([id], (c) => c.messages.get(id));
  return (
    <section aria-label="Message details" className="grid gap-3 rounded-(--ui-radius-card) p-4 ring-1 ring-border">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">{data?.subject || "Message"}</h2>
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      {error ? (
        <ErrorState error={error} onRetry={reload} />
      ) : data ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">From</dt>
          <dd>{data.fromEmail ?? "-"}</dd>
          <dt className="text-muted-foreground">To</dt>
          <dd>{data.toEmail ?? "-"}</dd>
          <dt className="text-muted-foreground">Status</dt>
          <dd>
            <StatusBadge status={data.status} direction={data.direction} />
          </dd>
          <dt className="text-muted-foreground">Opened</dt>
          <dd>{data.opens}</dd>
          <dt className="text-muted-foreground">Clicked</dt>
          <dd>{data.clicks}</dd>
          {data.error ? (
            <>
              <dt className="text-muted-foreground">Problem</dt>
              <dd className="text-destructive">{data.error}</dd>
            </>
          ) : null}
          {data.text ? (
            <>
              <dt className="text-muted-foreground">Message</dt>
              <dd className="whitespace-pre-wrap">{data.text}</dd>
            </>
          ) : null}
        </dl>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          Loading
        </p>
      )}
    </section>
  );
}
