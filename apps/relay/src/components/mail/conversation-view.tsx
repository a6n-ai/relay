import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Avatar } from "../kit/avatar";
import { Button } from "../kit/button";
import { EmptyState } from "../kit/empty-state";
import { cn } from "@foundry/ui/cn";
import { Skeleton } from "../kit/skeleton";
import { Link } from "@tanstack/react-router";
import { ChevronLeftIcon, MailOpenIcon, PaperclipIcon } from "lucide-react";
import { Fragment, useState } from "react";
import { messageText, splitQuotedText } from "../../shared/mail-display";
import type { MailDeliveryStatus, ThreadDetailView, ThreadMessageView } from "../../shared/views";
import { LetterFrame } from "../letter-view";
import { LinkifiedText } from "../linkified-text";
import { previewHint } from "../messages/preview-hint";
import { ReplyBox } from "./reply-box";
import { dayKey, formatDaySeparator, formatMessageTime } from "./mail-dates";
import type { MailSearch } from "./mail-search";
import type { MailViewMode } from "./mail-view-pref";

const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

const DELIVERY_LABEL: Record<MailDeliveryStatus, string> = {
  queued: "Queued",
  sent: "Sent",
  delivered: "Delivered",
  bounced: "Bounced",
  failed: "Failed",
  suppressed: "Suppressed",
};

type ImageOverride = { htmlSafe: string | null; blockedRemote: number };

export function ConversationView({
  thread,
  loading,
  missing,
  loadedAt,
  currentUserId,
  search,
  mode,
  onModeChange,
  onLoadImages,
}: {
  thread: ThreadDetailView | null;
  loading?: boolean;
  missing?: boolean;
  loadedAt: number;
  currentUserId: string;
  search: MailSearch;
  mode: MailViewMode;
  onModeChange: (mode: MailViewMode) => void;
  onLoadImages: (messageId: string) => Promise<ImageOverride | null>;
}) {
  const [imageOverrides, setImageOverrides] = useState<Record<string, ImageOverride>>({});
  const [loadingImages, setLoadingImages] = useState<Record<string, boolean>>({});
  const [originalOpen, setOriginalOpen] = useState<Record<string, boolean>>({});
  const [quotedOpen, setQuotedOpen] = useState<Record<string, boolean>>({});

  async function showImages(messageId: string) {
    setLoadingImages((prev) => ({ ...prev, [messageId]: true }));
    try {
      const next = await onLoadImages(messageId);
      if (next) setImageOverrides((prev) => ({ ...prev, [messageId]: next }));
    } finally {
      setLoadingImages((prev) => ({ ...prev, [messageId]: false }));
    }
  }

  if (missing) {
    return (
      <main className={cn("flex min-h-0 flex-col items-center justify-center p-6", !search.thread && "max-[699px]:hidden group-data-[layout=full]/mail:hidden")}>
        <EmptyState
          icon={MailOpenIcon}
          title="Conversation not found"
          description="It doesn't exist or isn't shared with you."
        />
      </main>
    );
  }

  if (loading) {
    return (
      <main aria-label="Conversation" aria-busy className={cn("grid min-h-0 content-start gap-4 p-5", !search.thread && "max-[699px]:hidden group-data-[layout=full]/mail:hidden")}>
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-24 w-3/4" />
        <Skeleton className="ml-auto h-20 w-2/3" />
      </main>
    );
  }

  if (!thread) {
    return (
      <main className={cn("flex min-h-0 flex-col items-center justify-center p-6", !search.thread && "max-[699px]:hidden group-data-[layout=full]/mail:hidden")}>
        <EmptyState
          icon={MailOpenIcon}
          title="Select a conversation"
          description="Choose a conversation from the list to read its messages."
        />
      </main>
    );
  }

  const counterpart = thread.counterpartName || thread.counterpartEmail || "Conversation";
  const metaParts = [
    thread.counterpartName,
    thread.counterpartEmail,
    thread.mailboxEmails.length > 0 ? `to ${thread.mailboxEmails.join(", ")}` : null,
  ].filter(Boolean);

  return (
    <main aria-label="Conversation" className={cn("flex min-h-0 flex-col", !search.thread && "max-[699px]:hidden group-data-[layout=full]/mail:hidden")}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-3">
        <Button
          variant="tertiary"
          size="icon"
          className="group-data-[layout=split]/mail:min-[700px]:hidden"
          aria-label="Back to Mail"
          render={
            <Link
              to="/mail"
              search={{
                tab: search.tab,
                appId: search.appId,
                addressId: search.addressId,
                cursor: search.cursor,
              }}
            />
          }
        >
          <ChevronLeftIcon className="size-4" aria-hidden />
        </Button>
        <Avatar size={32} username={counterpart} className="shrink-0" />
        <div className="min-w-0 flex-1 basis-32">
          <h2 className="truncate text-sm font-semibold">{thread.subject || "(no subject)"}</h2>
          {metaParts.length > 0 ? (
            <p className="truncate text-xs text-muted-foreground">{metaParts.join(" · ")}</p>
          ) : null}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <SegmentedControl label="Message view" value={mode} onChange={(next) => onModeChange(next as MailViewMode)}>
            <SegmentedControlItem value="text" label="Text" />
            <SegmentedControlItem value="mail" label="Mail view" />
          </SegmentedControl>
          <Button
            variant="secondary"
            render={<Link to="/messages/$messageId" params={{ messageId: thread.latestMessageId }} />}
          >
            Details
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4 sm:p-5">
        {thread.messages.map((m, idx) => {
          const prev = idx > 0 ? thread.messages[idx - 1] : null;
          const showDay = !prev || dayKey(m.createdAt) !== dayKey(prev.createdAt);
          const override = imageOverrides[m.id];
          const htmlSafe = override ? override.htmlSafe : m.htmlSafe;
          const blockedRemote = override ? override.blockedRemote : m.blockedRemote;
          const imagesAllowed = Boolean(override);
          const opened = Boolean(originalOpen[m.id]);
          const renderCard = (mode === "mail" || opened) && htmlSafe !== null;
          const showQuoted = Boolean(quotedOpen[m.id]);

          return (
            <Fragment key={m.id}>
              {showDay ? (
                <div className="self-center text-xs text-muted-foreground">
                  {formatDaySeparator(m.createdAt, loadedAt)}
                </div>
              ) : null}
              <MessageItem
                message={m}
                htmlSafe={htmlSafe}
                blockedRemote={blockedRemote}
                imagesAllowed={imagesAllowed}
                loadingImages={Boolean(loadingImages[m.id])}
                text={messageText({ text: m.text, htmlSafe })}
                renderCard={renderCard}
                showOriginal={opened && mode === "text"}
                showQuoted={showQuoted}
                currentUserId={currentUserId}
                onToggleOriginal={() => setOriginalOpen((prev) => ({ ...prev, [m.id]: !prev[m.id] }))}
                onToggleQuoted={() => setQuotedOpen((prev) => ({ ...prev, [m.id]: !prev[m.id] }))}
                onShowImages={() => void showImages(m.id)}
              />
            </Fragment>
          );
        })}
      </div>
      <ReplyBox threadId={thread.threadId} reply={thread.reply} />
    </main>
  );
}

function MessageItem({
  message: m,
  htmlSafe,
  blockedRemote,
  imagesAllowed,
  loadingImages,
  text,
  renderCard,
  showOriginal,
  showQuoted,
  currentUserId,
  onToggleOriginal,
  onToggleQuoted,
  onShowImages,
}: {
  message: ThreadMessageView;
  htmlSafe: string | null;
  blockedRemote: number;
  imagesAllowed: boolean;
  loadingImages: boolean;
  text: string;
  renderCard: boolean;
  showOriginal: boolean;
  showQuoted: boolean;
  currentUserId: string;
  onToggleOriginal: () => void;
  onToggleQuoted: () => void;
  onShowImages: () => void;
}) {
  const isOut = m.direction === "out";
  const senderLabel = isOut
    ? m.writtenBy === currentUserId
      ? "You"
      : m.writtenByName || m.fromName || m.fromEmail || "Sent"
    : m.fromName || m.fromEmail || "Unknown";

  const timeLabel = formatMessageTime(m.createdAt);
  const metaParts = isOut ? [senderLabel, timeLabel, DELIVERY_LABEL[m.deliveryStatus]] : [senderLabel, timeLabel];

  const { body, quoted } = splitQuotedText(text);
  const linkClass = isOut ? "underline underline-offset-2 break-all" : "text-info underline underline-offset-2 break-all";

  return (
    <div
      className={cn(
        "flex flex-col gap-1.5",
        renderCard ? "w-full max-w-[35rem]" : "max-w-[min(35rem,85%)]",
        isOut ? "items-end self-end" : "items-start self-start",
      )}
    >
      {renderCard && htmlSafe !== null ? (
          <div className="w-full overflow-hidden rounded-xl border border-border bg-card">
            <LetterFrame htmlSafe={htmlSafe} images={imagesAllowed} embedded />
            {blockedRemote > 0 ? (
              <div className="border-t border-border bg-card px-3 py-2">
                <Button variant="secondary" disabled={loadingImages} onClick={onShowImages}>
                  {loadingImages ? "Loading images…" : `Show images (${blockedRemote} blocked)`}
                </Button>
              </div>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-3 py-2 text-xs text-muted-foreground">
              <span>{metaParts.join(" · ")}</span>
              <div className="flex items-center gap-3">
                {showOriginal ? (
                  <button type="button" onClick={onToggleOriginal} className="underline hover:text-foreground">
                    Show text
                  </button>
                ) : null}
                <Link to="/messages/$messageId" params={{ messageId: m.id }} className="underline hover:text-foreground">
                  Open full message
                </Link>
              </div>
            </div>
          </div>
      ) : (
        <div
          className={cn(
            "rounded-xl px-3.5 py-2.5 text-sm break-words whitespace-pre-wrap",
            isOut ? "bg-primary text-primary-foreground" : "bg-muted text-foreground",
          )}
        >
          <LinkifiedText text={body || "(no content)"} linkClassName={linkClass} />
          {quoted !== null ? (
            <div className="mt-1.5">
              <button
                type="button"
                onClick={onToggleQuoted}
                className="text-xs underline opacity-80 hover:opacity-100"
              >
                {showQuoted ? "Hide quoted text" : "Show quoted text"}
              </button>
              {showQuoted ? (
                <div className="mt-2 border-l-2 border-current/25 pl-2.5 text-xs whitespace-pre-wrap opacity-85">
                  <LinkifiedText text={quoted} linkClassName={linkClass} />
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {m.attachments.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {m.attachments.map((a) => (
            <div
              key={a.id}
              className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1 text-xs"
            >
              <PaperclipIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <a href={`/api/console/messages/${m.id}/${a.id}`} className="font-medium hover:underline">
                {a.filename}
              </a>
              <span className="text-muted-foreground tabular-nums">{kb(a.sizeBytes)}</span>
              {previewHint(a.contentType, a.filename) ? (
                <a
                  href={`/api/console/messages/${m.id}/${a.id}?view=1`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-info hover:underline"
                >
                  Open
                </a>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {!renderCard ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{metaParts.join(" · ")}</span>
          {htmlSafe !== null ? (
            <button type="button" onClick={onToggleOriginal} className="underline hover:text-foreground">
              Show original
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
