import { Avatar } from "@foundry/ui/admin/avatar";
import { Button } from "@foundry/ui/admin/button";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { Switch, SwitchControl } from "@foundry/ui/admin/switch";
import { SearchInput } from "@foundry/ui/admin/toolbar";
import { cn } from "@foundry/ui/cn";
import { Link } from "@tanstack/react-router";
import { MailIcon, XIcon } from "lucide-react";
import type { MailTab } from "../../shared/mail";
import type { ThreadSummaryView } from "../../shared/views";
import { focusRingSoft } from "../lib/focus";
import { LoadMore } from "../page/load-more";
import { formatListTime } from "./mail-dates";
import type { MailSearch } from "./mail-search";

export function ThreadList({
  rows,
  nextCursor,
  unreadCount,
  restricted,
  loadedAt,
  search,
  query,
  onQueryChange,
  onTabChange,
}: {
  rows: ThreadSummaryView[];
  nextCursor: string | null;
  unreadCount: number;
  restricted: boolean;
  loadedAt: number;
  search: MailSearch;
  query: string;
  onQueryChange: (value: string) => void;
  onTabChange: (tab: MailTab) => void;
}) {
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? rows.filter((r) =>
        [r.counterpartName ?? "", r.counterpartEmail ?? "", r.subject ?? "", r.snippet, r.mailboxEmail ?? ""].some((v) =>
          v.toLowerCase().includes(needle),
        ),
      )
    : rows;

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
    ) : search.tab === "sent" ? (
      <EmptyState
        icon={MailIcon}
        title="No sent conversations yet"
        description="Conversations with mail written in the console show up here."
      />
    ) : (
      <EmptyState icon={MailIcon} title="No mail yet" description="Messages received at your addresses show up here." />
    );

  return (
    <aside
      aria-label="Conversations"
      className={cn(
        "flex min-h-0 flex-col border-border min-[700px]:border-r",
        search.thread ? "max-[699px]:hidden" : "flex",
      )}
    >
      <div className="grid gap-2.5 border-b border-border p-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-base font-semibold tracking-tight">Mail</h1>
          {search.addressId ? (
            <Button
              variant="tertiary"
              render={
                <Link
                  to="/mail"
                  search={{ tab: search.tab, appId: search.appId, thread: search.thread }}
                />
              }
            >
              <XIcon className="size-3.5" aria-hidden />
              Clear mailbox
            </Button>
          ) : null}
        </div>
        <SearchInput value={query} onChange={onQueryChange} placeholder="Search loaded mail" />
        <Switch
          aria-label="Mail view"
          value={search.tab}
          onChange={(next) => onTabChange(next as MailTab)}
          fullWidth
        >
          <SwitchControl value="all" label="All" />
          <SwitchControl value="unread">
            <span className="truncate">Unread</span>
            {unreadCount > 0 ? (
              <span className="ml-1.5 rounded-full bg-muted-foreground/15 px-1.5 py-0.5 text-xs tabular-nums">
                {unreadCount}
              </span>
            ) : null}
          </SwitchControl>
          <SwitchControl value="sent" label="Sent" />
        </Switch>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {visible.length === 0 ? (
          empty
        ) : (
          <ul className="divide-y divide-border">
            {visible.map((item) => {
              const selected = search.thread === item.threadId;
              const senderLabel = item.counterpartName || item.counterpartEmail || "Unknown";
              const snippet = item.lastIsMine ? `You: ${item.snippet}` : item.snippet;
              return (
                <li key={item.threadId}>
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
                      focusRingSoft,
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
