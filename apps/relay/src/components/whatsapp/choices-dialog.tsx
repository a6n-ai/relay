import { Button } from "@foundry/ui/admin/button";
import { Textarea } from "@foundry/ui/admin/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@foundry/ui/dialog";
import X from "lucide-react/icons/x";
import { type FormEvent, useRef, useState } from "react";
import { type ReplyContent, replyWhatsAppFn } from "../../console/whatsapp.fns";
import { buttonsSchema, CHOICE_LIMITS, linkSchema, listSchema, locationRequestSchema } from "../../shared/whatsapp-choices";
import { ChoiceField } from "../form/choice-field";
import { Field } from "../form/field";
import { FormActions, FormBody } from "../form/form-parts";
import { TextField } from "../form/text-field";
import { useSubmit } from "../lib/use-submit";
import { IconAction } from "../page/icon-action";
import { HEADERS, HeaderFileField, type HeaderKind } from "./header-file-field";
import { TemplatePreview } from "./template-preview";
import { uploadFile } from "./upload-file";

type Kind = "buttons" | "list" | "link" | "location_request";
const KINDS: { value: Kind; label: string; description: string }[] = [
  { value: "buttons", label: "Quick replies", description: "Up to 3 buttons. A tap sends the button's text back to you." },
  { value: "list", label: "List", description: "One button that opens up to 10 options." },
  { value: "link", label: "Link", description: "One button that opens a web page." },
  { value: "location_request", label: "Ask for location", description: "One button that lets the customer share where they are." },
];
const SCHEMA = { buttons: buttonsSchema, list: listSchema, link: linkSchema, location_request: locationRequestSchema };
// Stands in for the file until it is uploaded, so the rest can be checked first.
const NOT_UPLOADED = "wup_new";

type Option = { id: number; title: string; description: string };
type Props = { conversationId: string; replyTo?: string; onOpenChange: (open: boolean) => void; onSent: () => Promise<void> };

export function ChoicesDialog({ conversationId, replyTo, onOpenChange, onSent }: Props) {
  const [kind, setKind] = useState<Kind>("buttons");
  const [headerKind, setHeaderKind] = useState<HeaderKind>("none");
  const [headerText, setHeaderText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [body, setBody] = useState("");
  const [footer, setFooter] = useState("");
  const [button, setButton] = useState("");
  const [url, setUrl] = useState("");
  const [listTitle, setListTitle] = useState("");
  const [options, setOptions] = useState<Option[]>([{ id: 1, title: "", description: "" }]);
  const { pending, run } = useSubmit();
  // One key for this message: a second click, or a retry after a dropped connection, goes out once.
  const key = useRef(crypto.randomUUID());

  const isList = kind === "list";
  const hasOptions = isList || kind === "buttons";
  const fileKind = kind === "buttons" && headerKind !== "none" && headerKind !== "text" ? headerKind : null;
  const shownOptions = isList ? options : options.slice(0, CHOICE_LIMITS.buttons);
  const change = (id: number, set: Partial<Option>) => setOptions((all) => all.map((o) => (o.id === id ? { ...o, ...set } : o)));

  function build(mediaId: string) {
    const common = { body, footer: footer.trim() || undefined, header: headerText.trim() ? { text: headerText } : undefined };
    switch (kind) {
      case "buttons":
        return {
          ...common,
          header: fileKind ? { mediaId } : headerKind === "text" ? { text: headerText } : undefined,
          options: shownOptions.map((o) => ({ id: String(o.id), title: o.title })),
        };
      case "list":
        return { ...common, button, sections: [{ title: listTitle, rows: options.map((o) => ({ id: String(o.id), title: o.title, description: o.description.trim() || undefined })) }] };
      case "link": return { ...common, button, url: url.trim() };
      case "location_request": return { body };
    }
  }

  function problem(): string | null {
    if (fileKind && !file) return "Choose a file first.";
    const issues = SCHEMA[kind].safeParse(build(NOT_UPLOADED)).error?.issues ?? [];
    if (issues.length === 0) return null;
    // An empty field explains itself; only rules a person cannot see need their own words.
    const rule = issues.every((i) => i.code === "custom" || i.path.at(-1) === "url") ? issues[0].message : null;
    return rule ?? "Fill in the message and every button first.";
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(
      async () => {
        const mediaId = fileKind && file ? (await uploadFile(conversationId, file)).mediaId : "";
        const content = { type: kind, ...build(mediaId) } as ReplyContent;
        return replyWhatsAppFn({ data: { conversationId, content, replyTo, idempotencyKey: key.current } });
      },
      "Could not send the message.",
      {
        success: "Message sent",
        invalidate: false,
        after: async () => {
          onOpenChange(false);
          await onSent();
        },
      },
    );
  }

  const blocked = problem();
  const textHeaderShown = kind === "buttons" ? headerKind === "text" : kind !== "location_request";
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Send buttons</DialogTitle>
        </DialogHeader>
        <FormBody onSubmit={submit}>
          <ChoiceField id="choices-kind" label="Type" wide value={kind} onChange={(v) => setKind(v as Kind)} options={KINDS} />
          {kind === "buttons" ? (
            <ChoiceField
              id="choices-header-kind"
              label="Header"
              wide
              value={headerKind}
              onChange={(v) => {
                setHeaderKind(v as HeaderKind);
                setFile(null);
              }}
              options={HEADERS}
            />
          ) : null}
          {textHeaderShown ? (
            <TextField id="choices-header" label={kind === "buttons" ? "Header text" : "Header (optional)"} wide maxLength={CHOICE_LIMITS.header} value={headerText} onChange={(e) => setHeaderText(e.target.value)} />
          ) : null}
          {fileKind ? <HeaderFileField id="choices-file" kind={fileKind} file={file} onChange={setFile} disabled={pending} /> : null}
          <Field id="choices-body" label="Message">
            <Textarea id="choices-body" rows={4} maxLength={isList ? CHOICE_LIMITS.listBody : CHOICE_LIMITS.body} value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
          {kind === "location_request" ? null : (
            <TextField id="choices-footer" label="Footer (optional)" wide maxLength={CHOICE_LIMITS.footer} value={footer} onChange={(e) => setFooter(e.target.value)} />
          )}
          {isList || kind === "link" ? (
            <TextField id="choices-button" label="Button text" wide maxLength={CHOICE_LIMITS.button} placeholder={isList ? "See options" : "Open menu"} value={button} onChange={(e) => setButton(e.target.value)} />
          ) : null}
          {kind === "link" ? <TextField id="choices-url" label="Link" wide type="url" maxLength={CHOICE_LIMITS.url} placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} /> : null}
          {isList ? <TextField id="choices-list-title" label="List title" wide maxLength={CHOICE_LIMITS.row} value={listTitle} onChange={(e) => setListTitle(e.target.value)} /> : null}
          {hasOptions
            ? shownOptions.map((o, i) => (
                <div key={o.id} role="group" aria-label={`${isList ? "Option" : "Button"} ${i + 1}`} className="flex items-end gap-2">
                  <div className="grid min-w-0 flex-1 gap-3">
                    <TextField
                      id={`choices-option-${o.id}`}
                      label={`${isList ? "Option" : "Button"} ${i + 1}`}
                      wide
                      maxLength={isList ? CHOICE_LIMITS.row : CHOICE_LIMITS.button}
                      value={o.title}
                      onChange={(e) => change(o.id, { title: e.target.value })}
                    />
                    {isList ? (
                      <TextField id={`choices-description-${o.id}`} label="Description (optional)" wide maxLength={CHOICE_LIMITS.description} value={o.description} onChange={(e) => change(o.id, { description: e.target.value })} />
                    ) : null}
                  </div>
                  {shownOptions.length > 1 ? (
                    <IconAction icon={X} label={`Remove ${isList ? "option" : "button"} ${i + 1}`} onSelect={() => setOptions((all) => all.filter((x) => x.id !== o.id))} />
                  ) : null}
                </div>
              ))
            : null}
          {hasOptions && options.length < (isList ? CHOICE_LIMITS.rows : CHOICE_LIMITS.buttons) ? (
            <Button
              type="button"
              variant="outline"
              className="w-fit"
              onClick={() => setOptions((all) => [...all, { id: Math.max(...all.map((o) => o.id)) + 1, title: "", description: "" }])}
            >
              {isList ? "Add option" : "Add button"}
            </Button>
          ) : null}
          <TemplatePreview
            look={{
              header: fileKind ? { kind: fileKind } : textHeaderShown ? headerText : null,
              body,
              footer: kind === "location_request" ? null : footer,
              buttons: kind === "buttons" ? shownOptions.map((o) => o.title) : [kind === "location_request" ? "Send location" : button],
            }}
          />
          <FormActions cancel submitLabel="Send message" pending={pending} pendingLabel="Sending…" disabled={blocked !== null} disabledReason={blocked ?? undefined} />
        </FormBody>
      </DialogContent>
    </Dialog>
  );
}
