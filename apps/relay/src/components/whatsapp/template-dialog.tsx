import { Button } from "@foundry/ui/admin/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@foundry/ui/dialog";
import { Skeleton } from "@foundry/ui/skeleton";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { fetchWhatsAppTemplates, replyWhatsAppFn, type TemplateContent } from "../../console/whatsapp.fns";
import { badTemplateValue, languageName, templateNote, templateParts } from "../../shared/whatsapp-template";
import { ChoiceField } from "../form/choice-field";
import { FormActions, FormBody } from "../form/form-parts";
import { TextField } from "../form/text-field";
import { Hint } from "../form/text";
import { useSubmit } from "../lib/use-submit";
import { HeaderFileField } from "./header-file-field";
import { filledLook, TemplatePreview } from "./template-preview";
import { uploadFile } from "./upload-file";

type Template = NonNullable<Awaited<ReturnType<typeof fetchWhatsAppTemplates>>>["templates"][number];
type Loaded = { kind: "loading" | "failed" } | { kind: "ready"; list: Template[] };
type Send<T> = {
  // Where a header file goes before the message is sent.
  upload: (file: File) => Promise<{ mediaId: string }>;
  send: (content: TemplateContent, idempotencyKey: string) => Promise<T>;
  onSent: (result: T) => Promise<void>;
};
type Props = { conversationId: string; accountId: string; onOpenChange: (open: boolean) => void; onSent: () => Promise<void> };

// Login codes come from the customer's own app, and marketing goes out as a campaign.
const sendable = (t: Template) => t.category === "UTILITY" && templateNote(t) === null && !templateParts(t.components).unsupported;

export function TemplateDialog({ conversationId, accountId, onOpenChange, onSent }: Props) {
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Send template</DialogTitle>
        </DialogHeader>
        <TemplateForm
          accountId={accountId}
          upload={(file) => uploadFile(conversationId, file)}
          send={(content, idempotencyKey) => replyWhatsAppFn({ data: { conversationId, content, idempotencyKey } })}
          onSent={async () => {
            onOpenChange(false);
            await onSent();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Choose an approved template, fill it in and send it. Goes inside a dialog. */
export function TemplateForm<T>({ accountId, ...sending }: Send<T> & { accountId: string }) {
  const [state, setState] = useState<Loaded>({ kind: "loading" });
  const [id, setId] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setState({ kind: "loading" });
    fetchWhatsAppTemplates({ data: { accountId } }).then(
      (found) => {
        if (!current) return;
        const list = found?.templates.filter(sendable) ?? [];
        setState({ kind: "ready", list });
        setId(list[0]?.id ?? "");
      },
      () => current && setState({ kind: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [accountId, attempt]);

  if (state.kind === "loading") {
    return (
      <div role="status" aria-label="Loading" className="grid gap-3">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }
  if (state.kind !== "ready") {
    return (
      <div className="grid justify-items-start gap-3">
        <Hint>Could not load the templates.</Hint>
        <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </Button>
      </div>
    );
  }
  const chosen = state.list.find((t) => t.id === id);
  if (!chosen) return <Hint>This number has no approved templates. An owner or admin can create one under WhatsApp, Templates.</Hint>;
  return (
    <>
      <ChoiceField
        id="send-template"
        label="Template"
        wide
        value={id}
        onChange={setId}
        options={state.list.map((t) => ({ value: t.id, label: t.name, description: languageName(t.language) }))}
      />
      <TemplateValuesForm key={chosen.id} template={chosen} {...sending} />
    </>
  );
}

function TemplateValuesForm<T>({ template, upload, send, onSent }: Send<T> & { template: Template }) {
  const parts = templateParts(template.components);
  const [header, setHeader] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [values, setValues] = useState<string[]>(parts.bodyNames.map(() => ""));
  // One per button that needs a value, in the order of the buttons.
  const asking = parts.buttons.filter((b) => b.needs);
  const [buttons, setButtons] = useState<string[]>(asking.map(() => ""));
  const { pending, run } = useSubmit();
  // One key for this message: a second click, or a retry after a dropped connection, goes out once.
  const key = useRef(crypto.randomUUID());
  const set = (list: string[], i: number, value: string) => list.map((v, at) => (at === i ? value : v));

  const textHeader = parts.header?.kind === "text" ? parts.header : null;
  const mediaHeader = parts.header && parts.header.kind !== "text" ? parts.header.kind : null;
  const asksHeader = textHeader !== null && textHeader.names.length > 0;
  const missing = (mediaHeader !== null && !file) || [...(asksHeader ? [header] : []), ...values, ...buttons].some(badTemplateValue);

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(
      async () => {
        const headerValue = asksHeader ? { text: header.trim() } : mediaHeader && file ? { mediaId: (await upload(file)).mediaId } : undefined;
        return send(
          {
            type: "template",
            name: template.name,
            language: template.language,
            variables: values.map((v) => v.trim()),
            header: headerValue,
            buttons: buttons.length > 0 ? buttons.map((v) => v.trim()) : undefined,
          },
          key.current,
        );
      },
      "Could not send the template.",
      {
        success: "Template sent",
        invalidate: false,
        after: onSent,
      },
    );
  }

  return (
    <FormBody onSubmit={submit}>
      {asksHeader ? <TextField id="template-header" label="Header" wide value={header} onChange={(e) => setHeader(e.target.value)} maxLength={60} /> : null}
      {mediaHeader ? <HeaderFileField id="template-file" kind={mediaHeader} file={file} onChange={setFile} disabled={pending} /> : null}
      {parts.bodyNames.map((name, i) => (
        <TextField key={name} id={`template-value-${name}`} label={`Value for {{${name}}}`} wide maxLength={1024} value={values[i]} onChange={(e) => setValues(set(values, i, e.target.value))} />
      ))}
      {asking.map((b, i) => (
        <TextField
          key={`${b.text}-${i}`}
          id={`template-button-${i}`}
          label={b.needs === "url" ? `End of the link for "${b.text}"` : `Code for "${b.text}"`}
          hint={b.needs === "url" ? b.url ?? undefined : undefined}
          wide
          maxLength={2000}
          value={buttons[i]}
          onChange={(e) => setButtons(set(buttons, i, e.target.value))}
        />
      ))}
      <TemplatePreview look={filledLook(parts, header, values)} />
      <FormActions cancel submitLabel="Send template" pending={pending} pendingLabel="Sending…" disabled={missing} disabledReason={mediaHeader && !file ? "Choose a file first." : "Fill in every value first."} />
    </FormBody>
  );
}
