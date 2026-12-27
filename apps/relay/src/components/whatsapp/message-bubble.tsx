import { Button } from "@foundry/ui/admin/button";
import { cn } from "@foundry/ui/cn";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@foundry/ui/dropdown-menu";
import Lock from "lucide-react/icons/lock";
import Reply from "lucide-react/icons/reply";
import SmilePlus from "lucide-react/icons/smile-plus";
import type { ReactNode } from "react";
import { failureText } from "../../shared/whatsapp";
import { LinkifiedText } from "../linkified-text";
import { dayKey, formatMessageTime } from "../mail/mail-dates";
import { IconAction } from "../page/icon-action";
import { MessageMedia } from "./message-media";
import { MessageQuote } from "./message-quote";
import { MessageTicks } from "./message-ticks";
import type { Conversation } from "./use-conversation";

export type Item = Conversation["items"][number];

const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

export const senderOf = (item: Item, customer: string, currentUserId: string) =>
  item.kind === "in" ? customer : item.by ? (item.by.id === currentUserId ? "You" : item.by.name) : "Sent by an app";

// Messages one person sends in a row read as one block, as in WhatsApp.
export const startsGroup = (item: Item, before: Item | undefined) =>
  !before || before.kind !== item.kind || before.by?.id !== item.by?.id || dayKey(before.at) !== dayKey(item.at);

export function MessageActions({ onQuote, onReact }: { onQuote: () => void; onReact: (emoji: string) => void }) {
  return (
    // Out of the way until wanted. A touch screen has no hover, so there they always show.
    <div className="flex shrink-0 items-center transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover/message:opacity-100 pointer-fine:focus-within:opacity-100 pointer-fine:has-[[aria-expanded=true]]:opacity-100">
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Add reaction" />}>
          <SmilePlus className="size-4" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-40">
          <div className="grid grid-cols-3">
            {REACTIONS.map((emoji) => (
              <DropdownMenuItem key={emoji} className="justify-center text-lg" onClick={() => onReact(emoji)}>
                {emoji}
              </DropdownMenuItem>
            ))}
          </div>
          <DropdownMenuItem onClick={() => onReact("")}>Remove reaction</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <IconAction icon={Reply} label="Quote message" onSelect={onQuote} />
    </div>
  );
}

type BubbleProps = { item: Item; customer: string; currentUserId: string; first: boolean; actions: ReactNode; children: ReactNode };

export function MessageBubble({ item, customer, currentUserId, first, actions, children }: BubbleProps) {
  const who = senderOf(item, customer, currentUserId);
  const time = formatMessageTime(item.at);
  if (item.kind === "note") {
    return (
      <div className="mt-3 flex w-full max-w-[35rem] flex-col gap-1.5 self-center rounded-md border border-dashed border-border px-3.5 py-2.5">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="size-3.5 shrink-0" aria-hidden />
          Note · {who} · {time}
        </p>
        <p className="text-sm wrap-anywhere whitespace-pre-wrap">{item.text}</p>
      </div>
    );
  }
  const out = item.kind === "out";
  const text = item.text || (item.media ? "" : "This kind of message cannot be shown yet.");
  // The customer is named in the header. Which teammate wrote is worth saying here.
  const label = [out && first && who !== "You" ? who : null, item.type === "template" ? "Template" : null].filter(Boolean).join(" · ");
  return (
    <div className={cn("flex w-full flex-col gap-1", out ? "items-end" : "items-start", first ? "mt-3" : "mt-0.5")}>
      <div className={cn("group/message flex max-w-[min(38rem,92%)] items-center gap-1", out && "flex-row-reverse")}>
        <div
          className={cn(
            "flex min-w-0 flex-col gap-1.5 rounded-xl border px-3 py-2 text-sm",
            out ? "border-transparent bg-muted" : "border-border bg-card",
            first && (out ? "rounded-tr-sm" : "rounded-tl-sm"),
          )}
        >
          <span className="sr-only">{who}</span>
          {label ? <p className="truncate text-xs font-medium text-muted-foreground">{label}</p> : null}
          {item.quote ? <MessageQuote from={item.quote.fromUs ? "Your team" : customer} text={item.quote.text} /> : null}
          {item.media ? <MessageMedia messageId={item.id} media={item.media} from={who} /> : null}
          <div className="wrap-anywhere whitespace-pre-wrap">
            {text ? <LinkifiedText text={text} linkClassName="text-info underline underline-offset-2 break-all" /> : null}
            <span className="float-right mt-1 ml-3 inline-flex items-center gap-1 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
              {time}
              {out ? <MessageTicks status={item.status} /> : null}
            </span>
          </div>
          {item.choices.length > 0 ? (
            <ul aria-label="Buttons" className="-mx-3 -mb-2 divide-y divide-border border-t border-border">
              {item.choices.map((choice, i) => (
                <li key={i} className="truncate px-3 py-2 text-center text-sm font-medium">
                  {choice}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {actions}
      </div>
      {item.reactions.length > 0 ? (
        <p aria-label={`Reactions: ${item.reactions.join(" ")}`} className="relative z-1 mx-2 -mt-2 rounded-full border border-border bg-card px-1.5 text-sm">
          {item.reactions.join(" ")}
        </p>
      ) : null}
      {item.status === "failed" ? <p className="text-xs text-destructive">{failureText(item.error)}</p> : null}
      {item.status === "unknown" ? <p className="text-xs text-muted-foreground">WhatsApp did not confirm this message. It may have arrived.</p> : null}
      {children}
    </div>
  );
}
