import Paperclip from "lucide-react/icons/paperclip";
import type { Conversation } from "./use-conversation";

type Media = NonNullable<Conversation["items"][number]["media"]>;

const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

export function MessageMedia({ messageId, media, from }: { messageId: string; media: Media; from: string }) {
  if (media.status !== "ready") {
    return (
      <p className="rounded-md border border-border px-3 py-2 text-sm text-muted-foreground">
        {media.status === "pending" ? "Getting the file from WhatsApp…" : "File unavailable"}
      </p>
    );
  }
  const src = `/api/console/whatsapp/${messageId}`;
  if (media.inline && (media.kind === "image" || media.kind === "sticker")) {
    const label = `${media.kind === "sticker" ? "Sticker" : "Photo"} from ${from}`;
    return (
      <a href={src} target="_blank" rel="noopener noreferrer" className="max-w-full">
        <img src={src} alt={label} className={media.kind === "sticker" ? "size-32 object-contain" : "max-h-80 max-w-full rounded-md border border-border object-contain"} />
      </a>
    );
  }
  if (media.inline && media.kind === "video") {
    return <video controls preload="metadata" src={src} aria-label={`Video from ${from}`} className="max-h-80 max-w-full rounded-md border border-border" />;
  }
  if (media.inline && media.kind === "audio") {
    return <audio controls preload="metadata" src={src} aria-label={`Audio from ${from}`} className="w-72 max-w-full" />;
  }
  return (
    <a href={src} className="inline-flex max-w-full items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm hover:bg-muted">
      <Paperclip className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="truncate font-medium">{media.name ?? "File"}</span>
      {media.size ? <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{fileSize(media.size)}</span> : null}
    </a>
  );
}
