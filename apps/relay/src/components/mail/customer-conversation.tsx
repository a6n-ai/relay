import { Avatar } from "@foundry/ui/admin/avatar";
import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { cn } from "@foundry/ui/cn";
import { Skeleton } from "@foundry/ui/skeleton";
import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, MegaphoneIcon, TagIcon, UsersIcon } from "lucide-react";
import { useState } from "react";
import { updateCustomerLabelsFn } from "../../console/customers.fns";
import type { CustomerEntryView } from "../../shared/views";
import { EditLabelsDialog } from "../campaigns/edit-labels-dialog";
import { focusRingSoft } from "../lib/focus";
import { useCan } from "../lib/use-can";
import { formatListTime } from "./mail-dates";

type Customer = { email: string; name: string | null; section: string | null; tags: string[]; entries: CustomerEntryView[] };

const preview = (text: string | null) => {
  const clean = (text ?? "").trim();
  return clean.length > 600 ? `${clean.slice(0, 599)}…` : clean;
};

function Stamp({ at, loadedAt }: { at: number; loadedAt: number }) {
  return (
    <time dateTime={new Date(at).toISOString()} className="shrink-0 text-xs text-muted-foreground tabular-nums">
      {formatListTime(at, loadedAt)}
    </time>
  );
}

function Entry({ entry, loadedAt }: { entry: CustomerEntryView; loadedAt: number }) {
  if (entry.kind === "campaign" && entry.campaignId) {
    return (
      <Link
        to="/campaigns/$campaignId"
        params={{ campaignId: entry.campaignId }}
        search={{ appId: entry.appId }}
        className={cn(focusRingSoft, "grid gap-1 rounded-md border border-border px-3 py-2.5 hover:bg-muted/50")}
      >
        <div className="flex items-center gap-2">
          <MegaphoneIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{entry.campaignName ?? "Campaign"}</span>
          <Stamp at={entry.at} loadedAt={loadedAt} />
        </div>
        <p className="truncate text-sm text-foreground/90">{entry.subject || "(no subject)"}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground tabular-nums">
            Opened {entry.opens} · Clicked {entry.clicks}
          </span>
          {entry.section ? <Badge variant="outline">{entry.section}</Badge> : null}
          {entry.tags.map((tag) => (
            <Badge key={tag} variant="outline">{tag}</Badge>
          ))}
        </div>
      </Link>
    );
  }
  if (entry.kind === "app") {
    return (
      <div className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">Sent by an app · {entry.subject || "(no subject)"}</span>
        <Stamp at={entry.at} loadedAt={loadedAt} />
      </div>
    );
  }
  const mine = entry.kind === "reply";
  const body = (
    <div className={cn("grid max-w-[85%] gap-1 rounded-lg px-3 py-2", mine ? "ml-auto bg-primary text-primary-foreground" : "bg-muted")}>
      {entry.subject ? <p className="text-xs font-medium opacity-80">{entry.subject}</p> : null}
      <p className="text-sm whitespace-pre-wrap break-words">{preview(entry.text) || "—"}</p>
      <div className={cn("text-right text-xs", mine ? "text-primary-foreground/70" : "text-muted-foreground")}>
        {mine ? "Our reply · " : ""}
        {formatListTime(entry.at, Date.now())}
      </div>
    </div>
  );
  return entry.threadId ? (
    <Link to="/mail" search={{ tab: "all", thread: entry.threadId }} className={cn(focusRingSoft, "block rounded-lg")}>
      {body}
    </Link>
  ) : (
    body
  );
}

export function CustomerConversation({
  customer,
  loading,
  openEmail,
  backSearch,
  loadedAt,
  sections,
  onSaved,
}: {
  customer: Customer | null;
  loading: boolean;
  openEmail: string | undefined;
  backSearch: { q?: string; cursor?: string; section?: string; tag?: string };
  loadedAt: number;
  sections: string[];
  onSaved: () => void;
}) {
  const canLabel = useCan({ mailbox: ["send"] });
  const [labelling, setLabelling] = useState(false);
  if (!openEmail) {
    return (
      <section className="hidden min-[700px]:grid min-[700px]:place-items-center group-data-[layout=full]/mail:hidden">
        <EmptyState icon={UsersIcon} title="Select a customer" description="Choose a customer to see everything sent to and received from them." />
      </section>
    );
  }
  return (
    <section className="flex min-h-0 flex-col" aria-label="Customer conversation">
      <div className="flex items-center gap-2.5 border-b border-border p-3">
        <Button variant="ghost" size="icon" aria-label="Back to customers" className="group-data-[layout=split]/mail:min-[700px]:hidden" render={<Link to="/mail/customers" search={backSearch} />}>
          <ArrowLeftIcon className="size-4" aria-hidden />
        </Button>
        <Avatar size={32} username={customer?.name || openEmail} className="shrink-0" />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{customer?.name || openEmail}</p>
          {customer?.name ? <p className="truncate text-xs text-muted-foreground">{openEmail}</p> : null}
        </div>
        {customer && canLabel ? (
          <Button variant="outline" className="ml-auto" prefix={<TagIcon className="size-4" aria-hidden />} onClick={() => setLabelling(true)}>
            Edit labels
          </Button>
        ) : null}
      </div>
      {customer && (customer.section || customer.tags.length > 0) ? (
        <div className="flex flex-wrap gap-1.5 border-b border-border px-3 py-2">
          {customer.section ? <Badge variant="outline">{customer.section}</Badge> : null}
          {customer.tags.map((tag) => (
            <Badge key={tag} variant="outline">{tag}</Badge>
          ))}
        </div>
      ) : null}
      {customer && labelling ? (
        <EditLabelsDialog
          key={customer.email}
          name={customer.name || customer.email}
          section={customer.section}
          tags={customer.tags}
          sections={sections}
          save={async (labels) => {
            await updateCustomerLabelsFn({ data: { email: customer.email, labels } });
            onSaved();
          }}
          onOpenChange={setLabelling}
        />
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {loading ? (
          <div role="status" aria-label="Loading" className="grid gap-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-10 w-2/3" />
            <Skeleton className="ml-auto h-10 w-2/3" />
          </div>
        ) : !customer ? (
          <EmptyState icon={UsersIcon} title="Customer not found" description="There is no mail to or from this address." />
        ) : (
          <div className="grid gap-3">
            {customer.entries.map((entry) => <Entry key={entry.id} entry={entry} loadedAt={loadedAt} />)}
          </div>
        )}
      </div>
    </section>
  );
}
