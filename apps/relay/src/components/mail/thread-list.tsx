import { Avatar } from "@foundry/ui/admin/avatar";
import { Button } from "@foundry/ui/admin/button";
import { Badge } from "@foundry/ui/admin/badge";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { Switch, SwitchControl } from "@foundry/ui/admin/switch";
import { SearchInput } from "@foundry/ui/admin/toolbar";
import { cn } from "@foundry/ui/cn";
import { Link, useRouter } from "@tanstack/react-router";
import { MailIcon, MegaphoneIcon, PencilIcon, RefreshCwIcon } from "lucide-react";
import { useState } from "react";
import type { MailTab } from "../../shared/mail";
import type { MailRailView, SentCampaignView, ThreadSummaryView } from "../../shared/views";
import { focusRingInset } from "../lib/focus";
import { useCan } from "../lib/use-can";
import { setThreadReadFn } from "../../console/mail.fns";
import { shellCache } from "../lib/shell-cache";
import { LoadMore } from "../page/load-more";
import { formatListTime } from "./mail-dates";
import { MailboxSwitcher } from "./mailbox-switcher";
import { SwipeRow } from "./swipe-row";
import type { MailSearch } from "./mail-search";

export function ThreadList({
  rows,
  campaigns,
  nextCursor,
  unreadCount,
  restricted,
  loadedAt,
  search,
  query,
  onQueryChange,
  onTabChange,
  rail,
}: {
  rows: ThreadSummaryView[];
  campaigns: SentCampaignView[];
  nextCursor: string | null;
  unreadCount: number;
  restricted: boolean;
  loadedAt: number;
  search: MailSearch;
  query: string;
  onQueryChange: (value: string) => void;
  onTabChange: (tab: MailTab) => void;
  rail: MailRailView | null;
}) {
  const router = useRouter();
  const [reloading, setReloading] = useState(false);
  const canCompose = useCan({ mailbox: ["send"] });
  const reload = async () => {
    setReloading(true);
    try {
      await router.invalidate();
    } finally {
      setReloading(false);
    }
  };
  const toggleRead = async (threadId: string, read: boolean) => {
    await setThreadReadFn({ data: { threadId, read } });
    shellCache.keepOnce();
    await router.invalidate();
  };
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? rows.filter((r) =>
        [r.counterpartName ?? "", r.counterpartEmail ?? "", r.subject ?? "", r.snippet, r.mailboxEmail ?? ""].some((v) =>
          v.toLowerCase().includes(needle),
        ),
      )
    : rows;
  const oldestLoaded = nextCursor ? (rows.at(-1)?.lastAt ?? 0) : 0;
  const campaignRows = campaigns.filter(
    (c) => c.sentAt >= oldestLoaded && (!needle || [c.name, c.subject, c.section ?? "", ...c.tags].some((v) => v.toLowerCase().includes(needle))),
  );

  const empty =
    restricted && search.tab === "all" && !needle && rows.length === 0 ? (
      <EmptyState
        icon={MailIcon}
        title="No addresses are shared with you yet."
        description="Ask an owner or admin to share one with you."
      />
    ) : needle ? (
      <EmptyState
        icon={MailIcon}
        title="No loaded conversations match"
        description="Search covers conversations loaded on this page."
      />
    ) : search.tab === "unread" ? (
      <EmptyState icon={MailIcon} title="All caught up" description="No unread conversations." />
    ) : search.tab === "campaigns" ? (
      <EmptyState icon={MegaphoneIcon} title="No campaigns sent yet" description="Each campaign you send shows up here as one email." />
    ) : search.tab === "sent" ? (
      <EmptyState
        icon={MailIcon}
        title="Nothing sent yet"
        description="Replies you write and campaigns you send show up here."
      />
    ) : (
      <EmptyState icon={MailIcon} title="No mail yet" description="Messages received at your addresses show up here." />
    );

  return (
    <aside
      aria-label="Conversations"
      className={cn(
        "flex min-h-0 flex-col border-border min-[700px]:border-r group-data-[layout=full]/mail:border-r-0",
        search.thread || search.campaign ? "max-[699px]:hidden group-data-[layout=full]/mail:hidden" : "flex",
      )}
    >
      <div className="grid gap-2.5 border-b border-border p-3">
        <h1 className="text-base font-semibold tracking-tight max-md:sr-only">{search.tab === "sent" ? "Sent" : search.tab === "campaigns" ? "Campaigns" : "Inbox"}</h1>
        <div className="grid gap-2.5 md:hidden">
          {rail ? <MailboxSwitcher rail={rail} addressId={search.addressId} variant="page" /> : null}
          <Switch
            aria-label="Mail folder"
            value={search.tab === "sent" ? "sent" : search.tab === "campaigns" ? "campaigns" : "inbox"}
            onChange={(next) => onTabChange(next === "sent" ? "sent" : next === "campaigns" ? "campaigns" : "all")}
            fullWidth
          >
            <SwitchControl value="inbox" label="Inbox" />
            <SwitchControl value="sent" label="Sent" />
            <SwitchControl value="campaigns" label="Campaigns" />
          </Switch>
        </div>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1 pointer-coarse:[&_[data-slot=input-group]]:h-11">
            <SearchInput value={query} onChange={onQueryChange} placeholder="Search loaded mail" />
          </div>
          <Button type="button" variant="outline" size="icon" aria-label="Reload mail" disabled={reloading} onClick={() => void reload()}>
            <RefreshCwIcon className={cn("size-4", reloading && "animate-spin")} aria-hidden />
          </Button>
          {canCompose ? (
            <Button variant="outline" size="icon" aria-label="New message" className="max-[699px]:hidden" render={<Link to="/mail/new" />}>
              <PencilIcon className="size-4" aria-hidden />
            </Button>
          ) : null}
        </div>
        {search.tab === "sent" || search.tab === "campaigns" ? null : (
          <Switch aria-label="Mail view" value={search.tab} onChange={(next) => onTabChange(next as MailTab)} fullWidth>
            <SwitchControl value="all" label="All" />
            <SwitchControl value="unread">
              <span className="truncate">Unread</span>
              {unreadCount > 0 ? (
                <span className="ml-1.5 rounded-full bg-muted-foreground/15 px-1.5 py-0.5 text-xs tabular-nums">
                  {unreadCount}
                </span>
              ) : null}
            </SwitchControl>
          </Switch>
        )}
      </div>

      {canCompose ? (
        <Button
          className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 shadow-lg min-[700px]:hidden"
          prefix={<PencilIcon className="size-4" aria-hidden />}
          render={<Link to="/mail/new" />}
        >
          Compose
        </Button>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {visible.length + campaignRows.length === 0 ? (
          empty
        ) : (
          <ul className="divide-y divide-border">
            {[
              ...visible.map((item) => ({ at: item.lastAt, item, campaign: null })),
              ...campaignRows.map((campaign) => ({ at: campaign.sentAt, item: null, campaign })),
            ]
              .sort((a, b) => b.at - a.at)
              .map(({ item, campaign }) => {
              if (campaign) {
                return (
                  <li key={`campaign-${campaign.id}`}>
                    <Link
                      {...(search.tab === "campaigns"
                        ? { to: "/mail" as const, search: { tab: "campaigns" as const, appId: search.appId, addressId: search.addressId, campaign: campaign.id } }
                        : { to: "/campaigns/$campaignId" as const, params: { campaignId: campaign.id }, search: { appId: campaign.appId } })}
                      aria-current={search.campaign === campaign.id ? "true" : undefined}
                      className={cn(focusRingInset, "flex items-start gap-2.5 px-3 py-3 text-left hover:bg-muted/50", search.campaign === campaign.id && "bg-muted")}
                    >
                      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                        <MegaphoneIcon className="size-4" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-sm font-medium">{campaign.name}</span>
                          <time
                            dateTime={new Date(campaign.sentAt).toISOString()}
                            className="shrink-0 text-xs text-muted-foreground tabular-nums"
                          >
                            {formatListTime(campaign.sentAt, loadedAt)}
                          </time>
                        </div>
                        <p className="truncate text-sm text-foreground/90">{campaign.subject || "(no subject)"}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="text-xs text-muted-foreground tabular-nums">
                            Campaign · sent to {campaign.recipients.toLocaleString()} {campaign.recipients === 1 ? "person" : "people"}
                          </span>
                          {campaign.section ? <Badge variant="outline">{campaign.section}</Badge> : null}
                          {campaign.tags.map((tag) => (
                            <Badge key={tag} variant="outline">{tag}</Badge>
                          ))}
                        </div>
                      </div>
                    </Link>
                  </li>
                );
              }
              if (!item) return null;
              const selected = search.thread === item.threadId;
              const senderLabel = item.counterpartName || item.counterpartEmail || "Unknown";
              const snippet = item.lastIsMine ? `You: ${item.snippet}` : item.snippet;
              return (
                <li key={item.threadId}>
                  <SwipeRow label={item.unread ? "Mark read" : "Mark unread"} onSwipe={() => void toggleRead(item.threadId, item.unread)}>
                  <Link
                    to="/mail"
                    search={{
                      tab: search.tab,
                      appId: search.appId,
                      addressId: search.addressId,
                      cursor: search.cursor,
                      thread: item.threadId,
                    }}
                    aria-current={selected ? "true" : undefined}
                    className={cn(
                      focusRingInset,
                      "flex items-start gap-2.5 px-3 py-3 text-left hover:bg-muted/50",
                      selected && "bg-muted",
                    )}
                  >
                    <Avatar size={32} username={senderLabel} className="mt-0.5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className={cn("min-w-0 flex-1 truncate text-sm", item.unread ? "font-semibold" : "font-medium")}>
                          {senderLabel}
                        </span>
                        <time
                          dateTime={new Date(item.lastAt).toISOString()}
                          className="shrink-0 text-xs text-muted-foreground tabular-nums"
                        >
                          {formatListTime(item.lastAt, loadedAt)}
                        </time>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={cn("min-w-0 flex-1 truncate text-sm", item.unread ? "font-medium text-foreground" : "text-foreground/90")}>
                          {item.subject || "(no subject)"}
                        </span>
                        {item.unread ? (
                          <span className="size-2 shrink-0 rounded-full bg-info" aria-label="Unread" />
                        ) : null}
                      </div>
                      <p className="truncate text-xs text-muted-foreground">{snippet || "—"}</p>
                    </div>
                  </Link>
                  </SwipeRow>
                </li>
              );
            })}
          </ul>
        )}
        <LoadMore
          hasMore={Boolean(nextCursor)}
          to="/mail"
          search={{ tab: search.tab, appId: search.appId, addressId: search.addressId, cursor: nextCursor ?? undefined }}
          resetTo={search.cursor ? "/mail" : undefined}
          resetSearch={{ tab: search.tab, appId: search.appId, addressId: search.addressId }}
        />
      </div>
    </aside>
  );
}
