import { MessageCircleIcon } from "lucide-react";
import { Avatar } from "../kit/avatar";
import { Button } from "../kit/button";
import { EmptyState } from "../kit/empty-state";
import { FilterPills } from "../kit/filter-pills";
import { SearchInput } from "../kit/toolbar";
import { cn } from "@foundry/ui/cn";
import { DropdownMenu, DropdownMenuDivider, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { Link, useRouter } from "@tanstack/react-router";
import Check from "lucide-react/icons/check";
import EllipsisVertical from "lucide-react/icons/ellipsis-vertical";
import MessageCircle from "lucide-react/icons/message-circle";
import Plus from "lucide-react/icons/plus";
import { useState } from "react";
import type { fetchWhatsAppCampaigns, fetchWhatsAppList } from "../../console/whatsapp.fns";
import { customerHandle, customerName } from "../../shared/whatsapp";
import { focusRingInset } from "../lib/focus";
import { useCan } from "../lib/use-can";
import { formatListTime } from "../mail/mail-dates";
import { LoadMore } from "../page/load-more";
import { StatusBadge } from "../page/status-badge";
import { MessageTicks } from "./message-ticks";
import { NewChatDialog } from "./new-chat-dialog";
import type { InboxTab, WhatsAppSearch } from "./whatsapp-search";

export type ConversationListData = Extract<NonNullable<Awaited<ReturnType<typeof fetchWhatsAppList>>>, { rows: unknown }>;

export type CampaignListData = Extract<NonNullable<Awaited<ReturnType<typeof fetchWhatsAppCampaigns>>>, { campaigns: unknown }>;

const EMPTY: Record<InboxTab, { title: string; description: string }> = {
  open: { title: "All caught up", description: "New messages from customers show up here." },
  unread: { title: "Nothing unread", description: "Conversations with messages you have not read show up here." },
  mine: { title: "Nothing assigned to you", description: "Open conversations assigned to you show up here." },
  solved: { title: "Nothing solved yet", description: "Conversations you mark solved show up here. They reopen when the customer writes again." },
  campaigns: { title: "No campaigns yet", description: "WhatsApp campaigns you send show up here." },
};

export function ConversationList({ list, search, onTabChange }: { list: ConversationListData | CampaignListData; search: WhatsAppSearch; onTabChange: (tab: InboxTab) => void }) {
  const [query, setQuery] = useState("");
  const manages = useCan({ whatsapp: ["manage"] });
  const seesCampaigns = useCan({ campaign: ["read"] });
  const counts = "counts" in list ? list.counts : undefined;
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
        <ListHeader numbers={list.numbers} search={search} manages={manages} />
        <SearchInput value={query} onChange={setQuery} placeholder={search.tab === "campaigns" ? "Search loaded campaigns" : "Search loaded conversations"} />
        <FilterPills<InboxTab>
          label="Conversation filter"
          value={search.tab}
          onChange={onTabChange}
          pills={[
            { value: "open", label: "Open" },
            { value: "unread", label: "Unread", count: counts?.unread },
            { value: "mine", label: "Mine", count: counts?.mine },
          ]}
          more={[{ value: "solved", label: "Solved" }, ...(seesCampaigns ? [{ value: "campaigns" as const, label: "Campaigns" }] : [])]}
        />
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
                        {row.unread ? (
                          <span aria-label={`${row.unread} unread`} className="min-w-5 shrink-0 rounded-(--ui-radius-badge) bg-info px-1.5 text-center text-xs leading-5 font-medium text-background tabular-nums">
                            {row.unread > 99 ? "99+" : row.unread}
                          </span>
                        ) : null}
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
          empty={rows.length === 0}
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

type ListHeaderProps = { numbers: ConversationListData["numbers"]; search: WhatsAppSearch; manages: boolean };

function ListHeader({ numbers, search, manages }: ListHeaderProps) {
  const router = useRouter();
  const chosen = numbers.length === 1 ? numbers[0] : numbers.find((n) => n.id === search.numberId);
  const canSend = useCan({ whatsapp: ["send"] });
  const [starting, setStarting] = useState(false);
  const sending = numbers.filter((n) => n.active);
  const choices = numbers.length > 1 ? [{ id: undefined, phone: "All numbers" }, ...numbers] : [];
  return (
    <div className="flex min-h-9 items-center gap-2">
      <div className="min-w-0 flex-1">
        <h1 className="flex items-center gap-2 text-lg leading-6 font-semibold tracking-tight max-md:sr-only">
          <MessageCircleIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          WhatsApp
        </h1>
        <p className="truncate text-xs text-muted-foreground tabular-nums">{chosen ? chosen.phone : "Chats with your customers."}</p>
      </div>
      {canSend && sending.length > 0 ? (
        <Button variant="ghost" size="icon" aria-label="New chat" onClick={() => setStarting(true)}>
          <Plus className="size-4" aria-hidden />
        </Button>
      ) : null}
      {starting ? <NewChatDialog numbers={sending} numberId={search.numberId} onOpenChange={setStarting} /> : null}
      {choices.length > 0 || manages ? (
        <DropdownMenu menuWidth={224} button={{ label: "Numbers and settings", variant: "ghost", isIconOnly: true, icon: <EllipsisVertical className="size-4" aria-hidden /> }}>
            {choices.map((n) => (
              <DropdownMenuItem
                key={n.id ?? "all"}
                label={<span className="truncate tabular-nums">{n.phone}</span>}
                href={router.buildLocation({ to: "/whatsapp", search: { tab: search.tab, numberId: n.id } }).href}
                endContent={n.id === search.numberId ? <Check className="size-4" aria-hidden /> : undefined}
              />
            ))}
            {choices.length > 0 && manages ? <DropdownMenuDivider /> : null}
            {manages ? <DropdownMenuItem label="Manage numbers" href={router.buildLocation({ to: "/numbers" }).href} /> : null}
            {manages ? <DropdownMenuItem label="WhatsApp accounts" href={router.buildLocation({ to: "/settings/whatsapp" }).href} /> : null}
          </DropdownMenu>
      ) : null}
    </div>
  );
}
