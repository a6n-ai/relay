import { Button } from "@foundry/ui/admin/button";
import { Textarea } from "@foundry/ui/admin/textarea";
import { toast } from "@foundry/ui/admin/toast";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@foundry/ui/dropdown-menu";
import FileText from "lucide-react/icons/file-text";
import Lock from "lucide-react/icons/lock";
import Paperclip from "lucide-react/icons/paperclip";
import Plus from "lucide-react/icons/plus";
import SendHorizontal from "lucide-react/icons/send-horizontal";
import SquareMousePointer from "lucide-react/icons/square-mouse-pointer";
import X from "lucide-react/icons/x";
import { type FormEvent, useRef, useState } from "react";
import { addWhatsAppNoteFn, type ReplyContent, replyWhatsAppFn } from "../../console/whatsapp.fns";
import { takesCaption, WHATSAPP_CAPTION_MAX, WHATSAPP_FILE_ACCEPT, WHATSAPP_TEXT_MAX, whatsappFileRule } from "../../shared/whatsapp";
import { AttachedFile } from "../attached-file";
import { errorText } from "../lib/error-text";
import { IconAction } from "../page/icon-action";
import { ChoicesDialog } from "./choices-dialog";
import { MessageQuote } from "./message-quote";
import { TemplateDialog } from "./template-dialog";
import { fileProblem, uploadFile } from "./upload-file";

type Mode = "reply" | "note";
export type ReplyTarget = { id: string; from: string; text: string };

type ComposerProps = {
  conversationId: string;
  closedReason: string | null;
  // The WhatsApp account whose templates can go to this customer now.
  templatesOf: string | null;
  replyTo: ReplyTarget | null;
  onReplyToClear: () => void;
  onSent: () => Promise<void>;
};

export function Composer({ conversationId, closedReason, templatesOf, replyTo, onReplyToClear, onSent }: ComposerProps) {
  const [mode, setMode] = useState<Mode>("reply");
  // Kept apart, so a private note never turns into a reply by switching over.
  const [drafts, setDrafts] = useState<Record<Mode, string>>({ reply: "", note: "" });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [adding, setAdding] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  // One key per reply: a second click, or a retry after a dropped connection, goes out once.
  const key = useRef(crypto.randomUUID());
  const blocked = mode === "reply" ? closedReason : null;
  const attached = mode === "reply" ? file : null;
  const rule = attached && whatsappFileRule(attached.type);
  const wordless = rule ? !takesCaption(rule.kind) : false;
  const text = drafts[mode];
  const max = attached ? WHATSAPP_CAPTION_MAX : WHATSAPP_TEXT_MAX;
  // Words that would not go out with the file are never dropped in silence.
  const problem = wordless && text.trim() ? "WhatsApp sends this file without words. Send your text on its own." : text.length > max ? `Text with a file can be up to ${max} characters.` : null;
  const ready = !busy && !blocked && !problem && (attached !== null || text.trim() !== "");

  function choose(list: FileList | null) {
    const next = list?.[0];
    if (picker.current) picker.current.value = "";
    if (!next) return;
    const wrong = fileProblem(next);
    if (wrong) toast.error(wrong);
    else setFile(next);
  }

  async function sendReply() {
    let content: ReplyContent = { type: "text", body: text };
    if (attached) {
      const { mediaId, type } = await uploadFile(conversationId, attached);
      content = { type, mediaId, caption: text.trim() || undefined };
    }
    await replyWhatsAppFn({ data: { conversationId, content, replyTo: replyTo?.id, idempotencyKey: key.current } });
    key.current = crypto.randomUUID();
    setFile(null);
    onReplyToClear();
  }

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (!ready) return;
    setBusy(true);
    try {
      if (mode === "note") await addWhatsAppNoteFn({ data: { conversationId, text } });
      else await sendReply();
      setDrafts((prev) => ({ ...prev, [mode]: "" }));
      await onSent();
    } catch (err) {
      toast.error(errorText(err, mode === "note" ? "Could not add the note. Try again." : "Could not send the reply. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const hint = mode === "note" ? "Write a note for your team" : attached ? "Add a caption" : "Type a message";

  return (
    <>
    <form onSubmit={send} className="grid gap-2 border-t border-border p-3">
      {mode === "note" ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Lock className="size-3.5 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1">Only your team sees notes.</p>
          <IconAction icon={X} label="Back to replying" onSelect={() => setMode("reply")} />
        </div>
      ) : null}
      {blocked ? (
        <div className="grid justify-items-start gap-3 py-1">
          <p className="text-sm text-muted-foreground">{blocked}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" prefix={<Lock className="size-4" aria-hidden />} onClick={() => setMode("note")}>
              Write a note
            </Button>
            {templatesOf ? (
              <Button type="button" prefix={<FileText className="size-4" aria-hidden />} onClick={() => setChoosing(true)}>
                Send template
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <>
          {mode === "reply" && replyTo ? (
            <div className="flex items-center gap-2">
              <MessageQuote from={replyTo.from} text={replyTo.text} />
              <IconAction icon={X} label="Remove quote" onSelect={onReplyToClear} />
            </div>
          ) : null}
          {attached ? <AttachedFile name={attached.name} disabled={busy} onRemove={() => setFile(null)} /> : null}
          <input ref={picker} type="file" accept={WHATSAPP_FILE_ACCEPT} hidden onChange={(e) => choose(e.target.files)} />
          <div className="flex items-end gap-2">
            {mode === "reply" ? (
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon" disabled={busy} aria-label="Add to conversation" />}>
                  <Plus className="size-5" aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="top" className="min-w-48">
                  <DropdownMenuItem onClick={() => picker.current?.click()}>
                    <Paperclip aria-hidden />
                    Attach file
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setAdding(true)}>
                    <SquareMousePointer aria-hidden />
                    Send buttons
                  </DropdownMenuItem>
                  {templatesOf ? (
                    <DropdownMenuItem onClick={() => setChoosing(true)}>
                      <FileText aria-hidden />
                      Send template
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuItem onClick={() => setMode("note")}>
                    <Lock aria-hidden />
                    Write a note
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <div className="min-w-0 flex-1">
              <Textarea
                key={mode}
                aria-label={mode === "note" ? "Note" : "Message"}
                rows={1}
                className="field-sizing-content max-h-40 min-h-9 resize-none"
                maxLength={WHATSAPP_TEXT_MAX}
                placeholder={hint}
                value={text}
                readOnly={busy}
                onChange={(e) => setDrafts((prev) => ({ ...prev, [mode]: e.target.value }))}
                onKeyDown={(e) => {
                  // Enter also picks a word in some keyboards, and starts a new line on a phone.
                  if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                  if (!e.metaKey && !e.ctrlKey && window.matchMedia("(pointer: coarse)").matches) return;
                  void send(e);
                }}
              />
            </div>
            <Button type="submit" size="icon" disabled={!ready} aria-label={mode === "note" ? "Add note" : "Send message"}>
              <SendHorizontal className="size-4" aria-hidden />
            </Button>
          </div>
          {problem ? <p role="alert" className="text-xs text-destructive">{problem}</p> : null}
        </>
      )}
    </form>
    {adding ? (
      <ChoicesDialog
        conversationId={conversationId}
        replyTo={replyTo?.id}
        onOpenChange={setAdding}
        onSent={async () => {
          onReplyToClear();
          await onSent();
        }}
      />
    ) : null}
    {choosing && templatesOf ? <TemplateDialog conversationId={conversationId} accountId={templatesOf} onOpenChange={setChoosing} onSent={onSent} /> : null}
    </>
  );
}
