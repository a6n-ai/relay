import { Button } from "@foundry/ui/admin/button";
import { Switch, SwitchControl } from "@foundry/ui/admin/switch";
import { Textarea } from "@foundry/ui/admin/textarea";
import { toast } from "@foundry/ui/admin/toast";
import { type FormEvent, useRef, useState } from "react";
import { addWhatsAppNoteFn, replyWhatsAppFn } from "../../console/whatsapp.fns";
import { WHATSAPP_TEXT_MAX } from "../../shared/whatsapp";
import { errorText } from "../lib/error-text";

type Mode = "reply" | "note";

export function Composer({ conversationId, closedReason, onSent }: { conversationId: string; closedReason: string | null; onSent: () => Promise<void> }) {
  const [mode, setMode] = useState<Mode>("reply");
  // Kept apart, so a private note never turns into a reply by switching over.
  const [drafts, setDrafts] = useState<Record<Mode, string>>({ reply: "", note: "" });
  const [busy, setBusy] = useState(false);
  // One key per reply: a second click, or a retry after a dropped connection, goes out once.
  const key = useRef(crypto.randomUUID());
  const text = drafts[mode];
  const blocked = mode === "reply" ? closedReason : null;

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (busy || blocked || !text.trim()) return;
    setBusy(true);
    try {
      if (mode === "note") {
        await addWhatsAppNoteFn({ data: { conversationId, text } });
      } else {
        await replyWhatsAppFn({ data: { conversationId, text, idempotencyKey: key.current } });
        key.current = crypto.randomUUID();
      }
      setDrafts((prev) => ({ ...prev, [mode]: "" }));
      await onSent();
    } catch (err) {
      toast.error(errorText(err, mode === "note" ? "Could not add the note. Try again." : "Could not send the reply. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={send} className="grid gap-2 border-t border-border p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Switch aria-label="Write a" value={mode} onChange={(next) => setMode(next as Mode)}>
          <SwitchControl value="reply" label="Reply" />
          <SwitchControl value="note" label="Note" />
        </Switch>
        {mode === "note" ? <p className="text-xs text-muted-foreground">Only your team sees notes.</p> : null}
      </div>
      {blocked ? (
        <p className="py-1 text-sm text-muted-foreground">{blocked}</p>
      ) : (
        <>
          <Textarea
            key={mode}
            aria-label={mode === "note" ? "Note" : "Reply"}
            rows={3}
            maxLength={WHATSAPP_TEXT_MAX}
            placeholder={mode === "note" ? "Write a note for your team" : "Write a reply"}
            value={text}
            readOnly={busy}
            onChange={(e) => setDrafts((prev) => ({ ...prev, [mode]: e.target.value }))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send(e);
            }}
          />
          <Button type="submit" className="justify-self-end" disabled={busy || !text.trim()}>
            {mode === "note" ? "Add note" : "Send reply"}
          </Button>
        </>
      )}
    </form>
  );
}
