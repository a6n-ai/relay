import { Button } from "@foundry/ui/admin/button";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import Paperclip from "lucide-react/icons/paperclip";
import { type FormEvent, useRef, useState } from "react";
import { replyFn } from "../../console/mail.fns";
import type { ReplyView } from "../../shared/views";
import { AttachedFile } from "../attached-file";
import { errorText } from "../lib/error-text";
import { attachProblem, readAttachment } from "../editor/attach";
import { type EditorValue, RichEditor } from "../editor/rich-editor";

// The box under a conversation. A reader who cannot answer sees why, rather than no box at all.
export function ReplyBox({ threadId, reply }: { threadId: string; reply: ReplyView }) {
  const router = useRouter();
  const [value, setValue] = useState<EditorValue>({ html: "", text: "", empty: true });
  // A new editor after each send: it starts empty without clearing it by hand.
  const [compose, setCompose] = useState(0);
  const [files, setFiles] = useState<File[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  // One key per compose: a second click on Send, or a retry after a dropped connection, is the same reply and goes out once.
  const key = useRef(crypto.randomUUID());

  if (!reply.allowed) {
    return <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">{reply.reason}</p>;
  }

  function addFiles(list: FileList | null) {
    const added = Array.from(list ?? []);
    if (picker.current) picker.current.value = "";
    if (added.length === 0) return;
    const problem = attachProblem(files, added);
    if (problem) toast.error(problem);
    else setFiles([...files, ...added]);
  }

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (busy || value.empty || !value.text.trim()) return;
    setBusy(true);
    try {
      const res = await replyFn({ data: { threadId, text: value.text, html: value.html, attachments: await Promise.all(files.map(readAttachment)), idempotencyKey: key.current } });
      if (res.status === "suppressed") {
        toast.error("Not sent. That address asked not to get mail from you.");
      } else {
        toast.success("Reply sent");
      }
      setValue({ html: "", text: "", empty: true });
      setCompose((n) => n + 1);
      setFiles([]);
      key.current = crypto.randomUUID();
      await router.invalidate();
    } catch (err) {
      toast.error(errorText(err, "Could not send the reply. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={send} className="grid gap-2 border-t border-border p-3 sm:p-4">
      <p className="truncate text-xs text-muted-foreground">
        Reply to {reply.to} from {reply.from}
      </p>
      <RichEditor key={compose} disabled={busy} onChange={setValue} onSubmit={() => void send()} />
      {files.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {files.map((f) => (
            <li key={f.name}>
              <AttachedFile name={f.name} disabled={busy} onRemove={() => setFiles(files.filter((x) => x !== f))} />
            </li>
          ))}
        </ul>
      ) : null}
      <input ref={picker} type="file" multiple hidden onChange={(e) => addFiles(e.target.files)} />
      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="outline" disabled={busy || files.length >= 3} prefix={<Paperclip className="size-4" aria-hidden />} onClick={() => picker.current?.click()}>
          Attach
        </Button>
        <Button type="submit" disabled={busy || value.empty}>
          Send reply
        </Button>
      </div>
    </form>
  );
}
