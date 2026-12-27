import { Button } from "@foundry/ui/admin/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@foundry/ui/dialog";
import { Skeleton } from "@foundry/ui/skeleton";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { fetchWhatsAppTemplates, replyWhatsAppFn } from "../../console/whatsapp.fns";
import { badTemplateValue, fillText, languageName, templateNote, templateParts } from "../../shared/whatsapp-template";
import { ChoiceField } from "../form/choice-field";
import { FormActions, FormBody, FormError } from "../form/form-parts";
import { TextField } from "../form/text-field";
import { Hint } from "../form/text";
import { useSubmit } from "../lib/use-submit";
import { HeaderFileField } from "./header-file-field";
import { TemplatePreview } from "./template-preview";
import { uploadFile } from "./upload-file";

type Template = NonNullable<Awaited<ReturnType<typeof fetchWhatsAppTemplates>>>["templates"][number];
type Loaded = { kind: "loading" | "failed" } | { kind: "ready"; list: Template[] };
type Props = { conversationId: string; accountId: string; onOpenChange: (open: boolean) => void; onSent: () => Promise<void> };

// Login codes come from the customer's own app, never from a person.
const sendable = (t: Template) => t.category !== "AUTHENTICATION" && templateNote(t) === null && !templateParts(t.components).unsupported;

export function TemplateDialog({ conversationId, accountId, onOpenChange, onSent }: Props) {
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

  const chosen = state.kind === "ready" ? state.list.find((t) => t.id === id) : undefined;
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Send template</DialogTitle>
        </DialogHeader>
        {state.kind === "loading" ? (
          <div role="status" aria-label="Loading" className="grid gap-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : state.kind === "failed" ? (
          <div className="grid justify-items-start gap-3">
            <Hint>Could not load the templates.</Hint>
            <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        ) : state.kind !== "ready" || !chosen ? (
          <Hint>This number has no approved templates. An owner or admin can create one under WhatsApp, Templates.</Hint>
        ) : (
          <>
            <ChoiceField
              id="send-template"
              label="Template"
              wide
              value={id}
              onChange={setId}
              options={state.list.map((t) => ({ value: t.id, label: t.name, description: languageName(t.language) }))}
            />
            <TemplateValuesForm key={chosen.id} template={chosen} conversationId={conversationId} onOpenChange={onOpenChange} onSent={onSent} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TemplateValuesForm({ template, conversationId, onOpenChange, onSent }: Omit<Props, "accountId"> & { template: Template }) {
  const parts = templateParts(template.components);
  const [header, setHeader] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [values, setValues] = useState<string[]>(parts.bodyNames.map(() => ""));
  // One per button that needs a value, in the order of the buttons.
  const asking = parts.buttons.filter((b) => b.needs);
  const [buttons, setButtons] = useState<string[]>(asking.map(() => ""));
  const { pending, error, run } = useSubmit();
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
        const headerValue = asksHeader ? { text: header.trim() } : mediaHeader && file ? { mediaId: (await uploadFile(conversationId, file)).mediaId } : undefined;
        return replyWhatsAppFn({
          data: {
            conversationId,
            content: {
              type: "template",
              name: template.name,
              language: template.language,
              variables: values.map((v) => v.trim()),
              header: headerValue,
              buttons: buttons.length > 0 ? buttons.map((v) => v.trim()) : undefined,
            },
            idempotencyKey: key.current,
          },
        });
      },
      "Could not send the template.",
      {
        success: "Template sent",
        invalidate: false,
        after: async () => {
          onOpenChange(false);
          await onSent();
        },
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
      <TemplatePreview
        look={{
          header: textHeader ? fillText(textHeader.text, textHeader.names, [header]) : mediaHeader ? { kind: mediaHeader } : null,
          body: fillText(parts.body, parts.bodyNames, values),
          footer: parts.footer,
          buttons: parts.buttons.map((b) => b.text),
        }}
      />
      <FormError message={error} />
      <FormActions cancel submitLabel="Send template" pending={pending} pendingLabel="Sending…" disabled={missing} disabledReason={mediaHeader && !file ? "Choose a file first." : "Fill in every value first."} />
    </FormBody>
  );
}
