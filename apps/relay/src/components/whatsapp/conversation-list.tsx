import { Avatar } from "@foundry/ui/admin/avatar";
import { Button } from "@foundry/ui/admin/button";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { Switch, SwitchControl } from "@foundry/ui/admin/switch";
import { SearchInput } from "@foundry/ui/admin/toolbar";
import { cn } from "@foundry/ui/cn";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@foundry/ui/dropdown-menu";
import { Link } from "@tanstack/react-router";
import Check from "lucide-react/icons/check";
import ChevronsUpDown from "lucide-react/icons/chevrons-up-down";
import MessageCircle from "lucide-react/icons/message-circle";
import { useState } from "react";
import type { fetchWhatsAppCampaigns, fetchWhatsAppList } from "../../console/whatsapp.fns";
import { customerHandle, customerName } from "../../shared/whatsapp";
import { focusRingInset } from "../lib/focus";
import { useCan } from "../lib/use-can";
import { formatListTime } from "../mail/mail-dates";
import { LoadMore } from "../page/load-more";
import { StatusBadge } from "../page/status-badge";
import { MessageTicks } from "./message-ticks";
import type { InboxTab, WhatsAppSearch } from "./whatsapp-search";

export type ConversationListData = Extract<NonNullable<Awaited<ReturnType<typeof fetchWhatsAppList>>>, { rows: unknown }>;

export type CampaignListData = Extract<NonNullable<Awaited<ReturnType<typeof fetchWhatsAppCampaigns>>>, { campaigns: unknown }>;

const EMPTY: Record<InboxTab, { title: string; description: string }> = {
  open: { title: "All caught up", description: "New messages from customers show up here." },
  mine: { title: "Nothing assigned to you", description: "Open conversations assigned to you show up here." },
  solved: { title: "Nothing solved yet", description: "Conversations you mark solved show up here. They reopen when the customer writes again." },
  campaigns: { title: "No campaigns yet", description: "WhatsApp campaigns you send show up here." },
};

export function ConversationList({ list, search, onTabChange }: { list: ConversationListData | CampaignListData; search: WhatsAppSearch; onTabChange: (tab: InboxTab) => void }) {
  const [query, setQuery] = useState("");
  const manages = useCan({ whatsapp: ["manage"] });
  const seesCampaigns = useCan({ campaign: ["read"] });
  const needle = query.trim().toLowerCase();
  const campaigns = "campaigns" in list ? list.campaigns.filter((c) => [c.name, c.preview].some((v) => v.toLowerCase().includes(needle))) : [];
  const conversations = "rows" in list ? list.rows : [];
  const rows = needle
    ? conversations.filter((r) => [r.customer.name, customerHandle(r.customer), r.preview].some((v) => v?.toLowerCase().includes(needle)))
    : conversations;
  const phones = new Map(list.numbers.map((n) => [n.id, n.phone]));
  const severalNumbers = list.numbers.length > 1 && !search.numberId;
  const kept = { tab: search.tab, numberId: search.numberId };
  const empty =
    list.numbers.length === 0
      ? manages
        ? { title: "No WhatsApp number yet", description: "Conversations show up here once a number is connected to this workspace." }
        : { title: "No WhatsApp numbers are shared with you yet", description: "Ask an owner or admin to share one with you." }
      : needle
        ? { title: "Nothing loaded matches", description: "Search covers what is loaded on this page." }
        : EMPTY[search.tab];

  return (
    <aside
      aria-label="Conversations"
      className={cn("flex min-h-0 flex-col border-border min-[700px]:border-r", (search.conversation || search.campaign) && "max-[699px]:hidden")}
    >
      <div className="grid gap-2.5 border-b border-border p-3">
        <h1 className="text-base font-semibold tracking-tight max-md:sr-only">WhatsApp</h1>
        {list.numbers.length > 0 ? <NumberSwitcher numbers={list.numbers} search={search} /> : null}
        <SearchInput value={query} onChange={setQuery} placeholder={search.tab === "campaigns" ? "Search loaded campaigns" : "Search loaded conversations"} />
        <Switch aria-label="Conversation filter" value={search.tab} onChange={(next) => onTabChange(next as InboxTab)}>
          <SwitchControl value="open" label="Open" />
          <SwitchControl value="mine" label="Mine" />
          <SwitchControl value="solved" label="Solved" />
          {seesCampaigns ? <SwitchControl value="campaigns" label="Campaigns" /> : null}
        </Switch>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {campaigns.length > 0 ? (
          <ul className="divide-y divide-border">
            {campaigns.map((c) => {
              const at = c.startedAt ?? c.scheduledAt;
              const selected = search.campaign === c.id;
              return (
                <li key={c.id}>
                  <Link
                    to="/whatsapp"
                    search={{ ...kept, cursor: search.cursor, campaign: c.id }}
                    aria-current={selected ? "true" : undefined}
                    className={cn(focusRingInset, "grid grid-cols-1 gap-1 px-3 py-3 text-left hover:bg-muted/50", selected && "bg-muted")}
                  >
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.name}</span>
                      <time dateTime={new Date(at).toISOString()} className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {formatListTime(at, list.loadedAt)}
                      </time>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm text-foreground/90">{c.preview}</span>
                      <StatusBadge status={c.status} />
                    </div>
                    {severalNumbers ? <p className="truncate text-xs text-muted-foreground">{phones.get(c.numberId)}</p> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : rows.length === 0 ? (
          <EmptyState icon={MessageCircle} {...empty} />
        ) : (
          <ul>
            {rows.map((row) => {
              const name = customerName(row.customer);
              const selected = search.conversation === row.id;
              const about = [severalNumbers ? phones.get(row.numberId) : null, row.assignee?.name].filter(Boolean).join(" · ");
              return (
                <li key={row.id}>
                  <Link
                    to="/whatsapp"
                    search={{ ...kept, cursor: search.cursor, conversation: row.id }}
                    aria-current={selected ? "true" : undefined}
                    className={cn(focusRingInset, "flex items-center gap-3 px-3 text-left hover:bg-muted/50", selected && "bg-muted")}
                  >
                    <Avatar size={44} username={name} className="shrink-0" />
                    <div className="min-w-0 flex-1 border-b border-border py-3">
                      <div className="flex items-center gap-2">
                        <span className={cn("min-w-0 flex-1 truncate text-sm", row.unread ? "font-semibold" : "font-medium")}>{name}</span>
                        <time dateTime={new Date(row.lastMessageAt).toISOString()} className={cn("shrink-0 text-xs tabular-nums", row.unread ? "font-medium text-info" : "text-muted-foreground")}>
                          {formatListTime(row.lastMessageAt, list.loadedAt)}
                        </time>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <MessageTicks status={row.lastStatus} />
                        <span className={cn("min-w-0 flex-1 truncate text-sm", row.unread ? "font-medium text-foreground" : "text-muted-foreground")}>
                          {row.preview || (row.lastFromUs ? "Message" : "New message")}
                        </span>
                        {row.unread ? <span role="img" className="size-2.5 shrink-0 rounded-full bg-info" aria-label="Unread" /> : null}
                      </div>
                      {about ? <p className="truncate text-xs text-muted-foreground">{about}</p> : null}
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <LoadMore
          hasMore={Boolean(list.nextCursor)}
          to="/whatsapp"
          search={{ ...kept, cursor: list.nextCursor ?? undefined }}
          resetTo={search.cursor ? "/whatsapp" : undefined}
          resetSearch={kept}
        />
      </div>
    </aside>
  );
}

function NumberSwitcher({ numbers, search }: { numbers: ConversationListData["numbers"]; search: WhatsAppSearch }) {
  const chosen = numbers.find((n) => n.id === search.numberId);
  if (numbers.length === 1) return <p className="truncate text-sm text-muted-foreground tabular-nums">{numbers[0].phone}</p>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            aria-label="Choose number"
            className="w-full justify-between"
            suffix={<ChevronsUpDown aria-hidden className="text-muted-foreground" />}
          />
        }
      >
        {chosen?.phone ?? "All numbers"}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        {[{ id: undefined, phone: "All numbers" }, ...numbers].map((n) => (
          <DropdownMenuItem key={n.id ?? "all"} render={<Link to="/whatsapp" search={{ tab: search.tab, numberId: n.id }} />}>
            <span className="truncate tabular-nums">{n.phone}</span>
            {n.id === chosen?.id ? <Check className="ml-auto" aria-hidden /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
