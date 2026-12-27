import { Avatar } from "@foundry/ui/admin/avatar";
import { Button } from "@foundry/ui/admin/button";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { cn } from "@foundry/ui/cn";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@foundry/ui/dropdown-menu";
import { Skeleton } from "@foundry/ui/skeleton";
import { Link } from "@tanstack/react-router";
import Check from "lucide-react/icons/check";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronsUpDown from "lucide-react/icons/chevrons-up-down";
import Lock from "lucide-react/icons/lock";
import MailOpen from "lucide-react/icons/mail-open";
import MessageCircle from "lucide-react/icons/message-circle";
import { Fragment, type ReactNode, useEffect } from "react";
import { assignWhatsAppFn, markWhatsAppReadFn, replyWhatsAppFn, setWhatsAppStatusFn } from "../../console/whatsapp.fns";
import { customerHandle, customerName, failureText, replyTimeLeft } from "../../shared/whatsapp";
import { runAction } from "../lib/run-action";
import { useCan } from "../lib/use-can";
import { LinkifiedText } from "../linkified-text";
import { dayKey, formatDaySeparator, formatMessageTime } from "../mail/mail-dates";
import { IconAction } from "../page/icon-action";
import { Composer } from "./composer";
import { MessageMedia } from "./message-media";
import type { Conversation, ConversationState } from "./use-conversation";
import type { WhatsAppSearch } from "./whatsapp-search";

type Item = Conversation["items"][number];

const STATUS_LABEL: Record<string, string> = {
  queued: "Sending",
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
  failed: "Not sent",
  unknown: "May not have been sent",
};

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
  const timeLeft = replyTimeLeft(c.replyUntil, c.loadedAt);
  const solved = c.status === "solved";
  const lastMessage = c.items.filter((i) => i.kind !== "note").at(-1);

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
      : "WhatsApp allows free replies for 24 hours after a customer's last message. You can reply when they write again.";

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
        <Avatar size={32} username={name} className="shrink-0" />
        <div className="min-w-0 flex-1 basis-32">
          <h2 className="truncate text-sm font-semibold">{name}</h2>
          <p className="truncate text-xs text-muted-foreground tabular-nums">
            {[timeLeft, handle === name ? null : handle, `to ${c.number.phone}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <IconAction
            icon={MailOpen}
            label="Mark unread"
            onSelect={() =>
              void runAction(() => markWhatsAppReadFn({ data: { conversationId: c.id, readTo: null } }), "Marked unread", async () => {
                onClose();
                await refresh();
              })
            }
          />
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
        </div>
      </header>

      {/* Reversed, so the browser keeps the newest message in view without any scrolling code. */}
      <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
        <div role="log" aria-label="Messages" className="flex flex-col gap-3.5 p-4 sm:p-5">
          {c.more ? <p className="self-center text-xs text-muted-foreground">Only the latest messages are shown.</p> : null}
          {c.items.map((item, i) => (
            <Fragment key={item.id}>
              {i === 0 || dayKey(item.at) !== dayKey(c.items[i - 1].at) ? (
                <p className="self-center text-xs text-muted-foreground">{formatDaySeparator(item.at, c.loadedAt)}</p>
              ) : null}
              <MessageRow item={item} customer={name} currentUserId={currentUserId}>
                {/* Only a message WhatsApp refused: one with an unclear result may have arrived. */}
                {canSend && !closedReason && item === lastMessage && item.status === "failed" && item.type === "text" ? (
                  <Button
                    variant="outline"
                    onClick={() =>
                      void runAction(
                        () => replyWhatsAppFn({ data: { conversationId: c.id, text: item.text, idempotencyKey: `again:${item.id}` } }),
                        "Sending again",
                        refresh,
                      )
                    }
                  >
                    Send again
                  </Button>
                ) : null}
              </MessageRow>
            </Fragment>
          ))}
        </div>
      </div>

      {canSend ? (
        <Composer conversationId={c.id} closedReason={closedReason} onSent={refresh} />
      ) : (
        <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">Your role can read conversations but not reply.</p>
      )}
    </main>
  );
}

function MessageRow({ item, customer, currentUserId, children }: { item: Item; customer: string; currentUserId: string; children: ReactNode }) {
  const who = item.kind === "in" ? customer : item.by ? (item.by.id === currentUserId ? "You" : item.by.name) : "Sent by an app";
  const meta = [who, formatMessageTime(item.at), item.status ? STATUS_LABEL[item.status] : null].filter(Boolean).join(" · ");
  const text = item.type === "template" ? `Template: ${item.text}` : item.text || (item.media ? "" : "This kind of message cannot be shown yet.");
  if (item.kind === "note") {
    return (
      <div className="flex w-full max-w-[35rem] flex-col gap-1.5 self-center rounded-md border border-dashed border-border px-3.5 py-2.5">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="size-3.5 shrink-0" aria-hidden />
          Note · {meta}
        </p>
        <p className="text-sm wrap-anywhere whitespace-pre-wrap">{item.text}</p>
      </div>
    );
  }
  const out = item.kind === "out";
  return (
    <div className={cn("flex max-w-[min(35rem,85%)] flex-col gap-1.5", out ? "items-end self-end" : "items-start self-start")}>
      {item.media ? <MessageMedia messageId={item.id} media={item.media} from={who} /> : null}
      {text ? (
        <div className={cn("max-w-full rounded-xl px-3.5 py-2.5 text-sm wrap-anywhere whitespace-pre-wrap", out ? "bg-primary text-primary-foreground" : "bg-muted text-foreground")}>
          <LinkifiedText text={text} linkClassName={cn("underline underline-offset-2 break-all", !out && "text-info")} />
        </div>
      ) : null}
      {item.reactions.length > 0 ? (
        <p aria-label={`Reactions: ${item.reactions.join(" ")}`} className="rounded-full border border-border px-2 py-0.5 text-sm">
          {item.reactions.join(" ")}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">{meta}</p>
      {item.status === "failed" ? <p className="text-xs text-destructive">{failureText(item.error)}</p> : null}
      {item.status === "unknown" ? (
        <p className="text-xs text-muted-foreground">WhatsApp did not confirm this message. Check with the customer before you write it again.</p>
      ) : null}
      {children}
    </div>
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
