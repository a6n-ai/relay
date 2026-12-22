"use client";
import { Button } from "@foundry/ui/button";
import { cn } from "@foundry/ui/cn";
import { Popover, PopoverContent, PopoverTrigger } from "@foundry/ui/popover";
import { BellIcon, CheckCheckIcon, Trash2Icon, XIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useNotifications, type FeedItem, type UseNotificationsOptions } from "./use-notifications";

export type { FeedItem, UseNotificationsOptions } from "./use-notifications";

export interface NotificationBellProps extends UseNotificationsOptions {
  /** Adds a filter chip per category present in the feed. Leave out for All and Unread only. */
  categories?: { of(item: FeedItem): string; labels: Record<string, string> };
  /** Renders a row's link with the app's router link. Defaults to a plain anchor. */
  renderLink?: (p: { href: string; className: string; onClick: () => void; children: ReactNode }) => ReactNode;
  /** Runs after "Mark all read", for an app that keeps its own unread state beside the feed. */
  onMarkAll?: () => void;
  className?: string;
}

export function timeAgo(ms: number, now = Date.now()): string {
  const s = Math.max(1, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h` : `${Math.round(h / 24)}d`;
}

type Tab = "all" | "unread" | (string & {});

export function filterItems(items: FeedItem[], tab: Tab, categoryOf?: (n: FeedItem) => string): FeedItem[] {
  if (tab === "all") return items;
  if (tab === "unread") return items.filter((n) => !n.readAt);
  return categoryOf ? items.filter((n) => categoryOf(n) === tab) : items;
}

export function NotificationBell({ categories, renderLink, onMarkAll, className, ...options }: NotificationBellProps) {
  const { items, unread, markAllRead, clear, refresh } = useNotifications(options);
  const endpoint = options.endpoint ?? "/api/notifications";
  const [tab, setTab] = useState<Tab>("all");

  const present = categories ? Object.keys(categories.labels).filter((c) => items.some((n) => categories.of(n) === c)) : [];
  const tabs: { value: Tab; label: string }[] = [{ value: "all", label: "All" }, { value: "unread", label: "Unread" }, ...present.map((c) => ({ value: c, label: categories!.labels[c]! }))];
  // A category chip disappears with its last item.
  const active: Tab = tabs.some((t) => t.value === tab) ? tab : "all";
  const shown = filterItems(items, active, categories?.of);

  const markOne = (n: FeedItem) => {
    if (n.readAt) return;
    void fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ publicIds: [n.publicId] }) }).then(() => refresh());
  };
  const link = renderLink ?? ((p) => <a href={p.href} className={p.className} onClick={p.onClick}>{p.children}</a>);

  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="icon" className={cn("relative", className)} aria-label="Notifications" />}>
        <BellIcon data-icon="inline-start" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-xs font-medium leading-none text-primary-foreground">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="z-50 w-96 overflow-hidden p-0">
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <span className="text-sm font-medium">Notifications</span>
          <div className="flex items-center gap-1">
            <Button variant="ghost" onClick={() => { void markAllRead(); onMarkAll?.(); }}>
              <CheckCheckIcon data-icon="inline-start" />
              Mark all read
            </Button>
            {/* On All this clears the whole feed, past the loaded page too. */}
            <Button variant="ghost" disabled={shown.length === 0} onClick={() => void clear(active === "all" ? undefined : shown.map((n) => n.publicId))}>
              <Trash2Icon data-icon="inline-start" />
              Clear
            </Button>
          </div>
        </div>
        <div role="group" aria-label="Notification type" className="flex flex-wrap gap-1 border-b px-3 pb-2">
          {tabs.map((t) => (
            <Button key={t.value} variant={t.value === active ? "secondary" : "ghost"} aria-pressed={t.value === active} onClick={() => setTab(t.value)}>
              {t.label}
            </Button>
          ))}
        </div>
        <div className="max-h-96 min-h-0 overflow-y-auto overscroll-contain bg-popover">
          {shown.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">{active === "unread" || items.length === 0 ? "You're all caught up." : "Nothing here yet."}</p>
          ) : (
            <ul className="divide-y">
              {shown.map((n) => {
                const row = (
                  <div className={cn("py-2.5 pl-3 pr-10", !n.readAt && "bg-muted/40")}>
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2 text-sm font-medium">
                        {!n.readAt && <span aria-label="Unread" className="size-1.5 shrink-0 rounded-full bg-primary" />}
                        {n.title}
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{timeAgo(n.createdAt)}</span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 break-words text-sm text-muted-foreground">{n.body}</p>
                  </div>
                );
                return (
                  <li key={n.publicId} className="group relative">
                    {n.href ? (
                      link({ href: n.href, className: "block transition-colors hover:bg-accent", onClick: () => markOne(n), children: row })
                    ) : (
                      <button type="button" className="block w-full text-left transition-colors hover:bg-accent" onClick={() => markOne(n)}>{row}</button>
                    )}
                    <Button variant="ghost" size="icon" aria-label={`Clear ${n.title}`} className="absolute right-1.5 top-1.5 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100" onClick={() => void clear([n.publicId])}>
                      <XIcon />
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
