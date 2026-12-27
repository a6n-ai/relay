import { Avatar } from "@foundry/ui/admin/avatar";
import { Button } from "@foundry/ui/admin/button";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { cn } from "@foundry/ui/cn";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@foundry/ui/dropdown-menu";
import { Skeleton } from "@foundry/ui/skeleton";
import { Link } from "@tanstack/react-router";
import Ban from "lucide-react/icons/ban";
import BellRing from "lucide-react/icons/bell-ring";
import Check from "lucide-react/icons/check";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronsUpDown from "lucide-react/icons/chevrons-up-down";
import EllipsisVertical from "lucide-react/icons/ellipsis-vertical";
import MailOpen from "lucide-react/icons/mail-open";
import MessageCircle from "lucide-react/icons/message-circle";
import { Fragment, useEffect, useRef, useState } from "react";
import { assignWhatsAppFn, markWhatsAppReadFn, replyWhatsAppFn, setWhatsAppBlockedFn, setWhatsAppStatusFn } from "../../console/whatsapp.fns";
import { customerHandle, customerName, replyTimeLeft } from "../../shared/whatsapp";
import { confirmAction, runAction } from "../lib/run-action";
import { useCan } from "../lib/use-can";
import { dayKey, formatDaySeparator } from "../mail/mail-dates";
import { ConfirmDialog } from "../page/confirm-dialog";
import { Composer, type ReplyTarget } from "./composer";
import { type Item, MessageActions, MessageBubble, senderOf, startsGroup } from "./message-bubble";
import type { Conversation, ConversationState } from "./use-conversation";
import type { WhatsAppSearch } from "./whatsapp-search";

// Only a message WhatsApp has can be quoted or given a reaction.
const onWhatsApp = (item: Item) => item.kind === "in" || (item.kind === "out" && ["sent", "delivered", "read"].includes(item.status ?? ""));

type PaneProps = {
  state: ConversationState;
  search: WhatsAppSearch;
  currentUserId: string;
  // Reloads this conversation, and the list beside it.
  refresh: () => Promise<void>;
  onClose: () => void;
};

export function ConversationPane({ state, search, currentUserId, refresh, onClose }: PaneProps) {
  if (state.kind === "open") {
    return <OpenConversation key={state.conversation.id} conversation={state.conversation} search={search} currentUserId={currentUserId} refresh={refresh} onClose={onClose} />;
  }
  if (state.kind === "loading") {
    return (
      <main aria-label="Conversation" aria-busy className="grid min-h-0 content-start gap-4 p-5">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-16 w-3/4" />
        <Skeleton className="ml-auto h-16 w-2/3" />
      </main>
    );
  }
  const back = (
    <Button variant="outline" className="min-[700px]:hidden" onClick={onClose}>
      Back to conversations
    </Button>
  );
  return (
    <main aria-label="Conversation" className={cn("flex min-h-0 flex-col items-center justify-center gap-4 p-6", state.kind === "none" && "max-[699px]:hidden")}>
      {state.kind === "none" ? (
        <EmptyState icon={MessageCircle} title="Select a conversation" description="Choose a conversation from the list to read its messages." />
      ) : state.kind === "missing" ? (
        <>
          <EmptyState icon={MessageCircle} title="Conversation not found" description="It doesn't exist or its number isn't shared with you." />
          {back}
        </>
      ) : (
        <>
          <EmptyState icon={MessageCircle} title="Could not load this conversation" description="Check your connection and try again." />
          {back}
          <Button variant="outline" onClick={() => void refresh()}>
            Try again
          </Button>
        </>
      )}
    </main>
  );
}

function OpenConversation({ conversation: c, search, currentUserId, refresh, onClose }: Omit<PaneProps, "state"> & { conversation: Conversation }) {
  const canSend = useCan({ whatsapp: ["send"] });
  const name = customerName(c.customer);
  const handle = customerHandle(c.customer);
  const [now, setNow] = useState(c.loadedAt);
  // The time left to reply runs down on the page itself: nothing changes on the server.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const timeLeft = replyTimeLeft(c.replyUntil, Math.max(now, c.loadedAt));
  const solved = c.status === "solved";
  const lastMessage = c.items.filter((i) => i.kind !== "note").at(-1);
  const log = useRef<HTMLDivElement>(null);
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null);
  const [askAgain, setAskAgain] = useState<Item | null>(null);
  const [askAllow, setAskAllow] = useState(false);
  const sendAgain = (item: Item) => () =>
    replyWhatsAppFn({ data: { conversationId: c.id, content: { type: "again", messageId: item.id }, idempotencyKey: `again:${item.id}` } });

  // Read up to the newest message on screen: one that arrives meanwhile stays unread until it is shown.
  useEffect(() => {
    if (c.readTo === null || document.visibilityState !== "visible") return;
    void markWhatsAppReadFn({ data: { conversationId: c.id, readTo: c.readTo } }).then(refresh, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.id, c.readTo]);

  const closedReason = !c.number.active
    ? "This number is no longer connected, so you cannot reply from it."
    : timeLeft
      ? null
      : `WhatsApp allows free replies for 24 hours after a customer's last message. ${c.blocked ? "You can reply when they write again." : "Until they write again, you can only send a template."}`;
  const block = (blocked: boolean) => () => setWhatsAppBlockedFn({ data: { conversationId: c.id, blocked } });

  return (
    <main aria-label="Conversation" className="flex min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-3">
        <Button
          variant="tertiary"
          size="icon"
          className="min-[700px]:hidden"
          aria-label="Back to conversations"
          render={<Link to="/whatsapp" search={{ tab: search.tab, numberId: search.numberId, cursor: search.cursor }} />}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </Button>
        <Avatar size={40} username={name} className="shrink-0" />
        <div className="min-w-0 flex-1 basis-32">
          <h2 className="truncate text-sm font-semibold">{name}</h2>
          <p className="truncate text-xs text-muted-foreground tabular-nums">
            {[c.blocked ? "Templates blocked" : null, timeLeft, handle === name ? null : handle, `to ${c.number.phone}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {canSend ? (
            <>
              <AssignMenu conversation={c} currentUserId={currentUserId} refresh={refresh} />
              <Button
                variant="outline"
                onClick={() =>
                  void runAction(
                    () => setWhatsAppStatusFn({ data: { conversationId: c.id, status: solved ? "open" : "solved" } }),
                    solved ? "Conversation reopened" : "Conversation solved",
                    refresh,
                  )
                }
              >
                {solved ? "Reopen conversation" : "Mark solved"}
              </Button>
            </>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="More for this conversation" />}>
              <EllipsisVertical className="size-4" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              <DropdownMenuItem
                onClick={() =>
                  void runAction(() => markWhatsAppReadFn({ data: { conversationId: c.id, readTo: null } }), "Marked unread", async () => {
                    onClose();
                    await refresh();
                  })
                }
              >
                <MailOpen aria-hidden />
                Mark unread
              </DropdownMenuItem>
              {canSend ? (
                <DropdownMenuItem onClick={() => (c.blocked ? setAskAllow(true) : void runAction(block(true), "Templates blocked for this customer", refresh))}>
                  {c.blocked ? <BellRing aria-hidden /> : <Ban aria-hidden />}
                  {c.blocked ? "Allow templates" : "Block templates"}
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Reversed, so the browser keeps the newest message in view without any scrolling code. */}
      <div ref={log} className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
        <div role="log" aria-label="Messages" className="flex flex-col p-4 sm:px-8 sm:py-5">
          {c.more ? <p className="self-center text-xs text-muted-foreground">Only the latest messages are shown.</p> : null}
          {c.items.map((item, i) => (
            <Fragment key={item.id}>
              {i === 0 || dayKey(item.at) !== dayKey(c.items[i - 1].at) ? (
                <p className="mt-4 self-center rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground first:mt-0">{formatDaySeparator(item.at, c.loadedAt)}</p>
              ) : null}
              <MessageBubble
                first={startsGroup(item, c.items[i - 1])}
                item={item}
                customer={name}
                currentUserId={currentUserId}
                actions={
                  canSend && !closedReason && onWhatsApp(item) ? (
                    <MessageActions
                      onQuote={() => setReplyTo({ id: item.id, from: senderOf(item, name, currentUserId), text: item.text || item.media?.name || "File" })}
                      onReact={(emoji) =>
                        void runAction(
                          () => replyWhatsAppFn({ data: { conversationId: c.id, content: { type: "reaction", messageId: item.id, emoji }, idempotencyKey: crypto.randomUUID() } }),
                          emoji ? "Reaction sent" : "Reaction removed",
                          refresh,
                        )
                      }
                    />
                  ) : null
                }
              >
                {canSend && item.repeatable && item === lastMessage && (!closedReason || (item.type === "template" && c.number.active && !c.blocked)) ? (
                  <Button
                    variant="outline"
                    onClick={() => (item.status === "unknown" ? setAskAgain(item) : void runAction(sendAgain(item), "Sending again", refresh))}
                  >
                    Send again
                  </Button>
                ) : null}
              </MessageBubble>
            </Fragment>
          ))}
        </div>
      </div>

      {canSend ? (
        <Composer
          conversationId={c.id}
          closedReason={closedReason}
          templatesOf={c.number.active && !c.blocked ? c.number.accountId : null}
          replyTo={replyTo}
          onReplyToClear={() => setReplyTo(null)}
          onSent={async () => {
            await refresh();
            // 0 is the newest message in a reversed list.
            log.current?.scrollTo({ top: 0 });
          }}
        />
      ) : (
        <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">Your role can read conversations but not reply.</p>
      )}
      {askAllow ? (
        <ConfirmDialog
          open
          onOpenChange={setAskAllow}
          destructive={false}
          title="Allow templates again?"
          description={`${name} asked for no more messages, or your team blocked them. Allow templates only if they agreed to get them.`}
          confirmLabel="Allow templates"
          onConfirm={() => confirmAction(block(false), "Templates allowed for this customer", refresh)}
        />
      ) : null}
      {askAgain ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => (open ? undefined : setAskAgain(null))}
          destructive={false}
          title="Send this message again?"
          description={`WhatsApp did not confirm the first one. If it did arrive, ${name} gets the message twice.`}
          confirmLabel="Send again"
          onConfirm={() => confirmAction(sendAgain(askAgain), "Sending again", refresh)}
        />
      ) : null}
    </main>
  );
}

function AssignMenu({ conversation: c, currentUserId, refresh }: { conversation: Conversation; currentUserId: string; refresh: () => Promise<void> }) {
  const people = [...c.people].sort((a, b) => Number(b.id === currentUserId) - Number(a.id === currentUserId) || a.name.localeCompare(b.name));
  const assign = (userId: string | null) =>
    void runAction(() => assignWhatsAppFn({ data: { conversationId: c.id, userId } }), userId ? "Conversation assigned" : "Conversation unassigned", refresh);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" aria-label={`Assigned to ${c.assignee?.name ?? "nobody"}`} suffix={<ChevronsUpDown aria-hidden className="text-muted-foreground" />} />}
      >
        <span className="max-w-32 truncate">{c.assignee ? c.assignee.name : "Assign to"}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        {people.map((p) => (
          <DropdownMenuItem key={p.id} onClick={() => assign(p.id)}>
            <Avatar size={20} username={p.name} className="shrink-0" />
            <span className="truncate">{p.id === currentUserId ? `${p.name} (you)` : p.name}</span>
            {p.id === c.assignee?.id ? <Check className="ml-auto" aria-hidden /> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onClick={() => assign(null)}>
          <span>Nobody</span>
          {c.assignee ? null : <Check className="ml-auto" aria-hidden />}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
