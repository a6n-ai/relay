import Paperclip from "lucide-react/icons/paperclip";
import X from "lucide-react/icons/x";

// A file chosen but not sent yet.
export function AttachedFile({ name, disabled, onRemove }: { name: string; disabled: boolean; onRemove: () => void }) {
  return (
    <span className="inline-flex w-fit max-w-full items-center gap-1.5 rounded-md border border-border bg-card py-1 pl-2.5 pr-1 text-xs">
      <Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <span className="max-w-48 truncate font-medium">{name}</span>
      <button
        type="button"
        aria-label={`Remove ${name}`}
        disabled={disabled}
        className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        onClick={onRemove}
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </span>
  );
}
