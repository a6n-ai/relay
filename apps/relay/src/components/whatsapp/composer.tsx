import { Button } from "@foundry/ui/admin/button";
import { Switch, SwitchControl } from "@foundry/ui/admin/switch";
import { Textarea } from "@foundry/ui/admin/textarea";
import { toast } from "@foundry/ui/admin/toast";
import FileText from "lucide-react/icons/file-text";
import Paperclip from "lucide-react/icons/paperclip";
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

  const templateButton =
    mode === "reply" && templatesOf ? (
      <Button type="button" variant="outline" disabled={busy} prefix={<FileText className="size-4" aria-hidden />} onClick={() => setChoosing(true)}>
        Send template
      </Button>
    ) : null;

  return (
    <>
    <form onSubmit={send} className="grid gap-2 border-t border-border p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Switch aria-label="Write a" value={mode} onChange={(next) => setMode(next as Mode)}>
          <SwitchControl value="reply" label="Reply" />
          <SwitchControl value="note" label="Note" />
        </Switch>
        {mode === "note" ? <p className="text-xs text-muted-foreground">Only your team sees notes.</p> : null}
      </div>
      {blocked ? (
        <div className="grid justify-items-start gap-3 py-1">
          <p className="text-sm text-muted-foreground">{blocked}</p>
          {templateButton}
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
          <Textarea
            key={mode}
            aria-label={mode === "note" ? "Note" : "Reply"}
            rows={3}
            maxLength={WHATSAPP_TEXT_MAX}
            placeholder={mode === "note" ? "Write a note for your team" : attached ? "Add a caption" : "Write a reply"}
            value={text}
            readOnly={busy}
            onChange={(e) => setDrafts((prev) => ({ ...prev, [mode]: e.target.value }))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send(e);
            }}
          />
          {problem ? <p role="alert" className="text-xs text-destructive">{problem}</p> : null}
          <input ref={picker} type="file" accept={WHATSAPP_FILE_ACCEPT} hidden onChange={(e) => choose(e.target.files)} />
          <div className="flex flex-wrap items-center gap-2">
            {mode === "reply" ? (
              <Button type="button" variant="outline" disabled={busy} prefix={<Paperclip className="size-4" aria-hidden />} onClick={() => picker.current?.click()}>
                Attach file
              </Button>
            ) : null}
            {mode === "reply" ? (
              <Button type="button" variant="outline" disabled={busy} prefix={<SquareMousePointer className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
                Send buttons
              </Button>
            ) : null}
            {templateButton}
            <Button type="submit" className="ml-auto" disabled={!ready}>
              {mode === "note" ? "Add note" : "Send reply"}
            </Button>
          </div>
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
