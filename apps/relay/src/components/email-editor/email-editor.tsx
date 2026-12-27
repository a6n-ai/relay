import { Editor } from "@foundry/editor/client";
import type { EmailValue, ShowTarget, TemplateChoice } from "@foundry/editor/protocol";
import { Button } from "@foundry/ui/admin/button";
import { showError } from "@foundry/ui/toast";
import { useEffect, useState } from "react";
import { fetchTemplates, openTemplateEditorFn, uploadImageFn } from "../../console/templates.fns";
import { MERGE_SAMPLES } from "../../shared/merge";
import { errorText } from "../lib/error-text";
import type { DraftStatus, useDraft } from "./use-draft";

const LABELS: Record<keyof typeof MERGE_SAMPLES, string> = {
  "contact.first_name": "First name",
  "contact.last_name": "Last name",
  "contact.name": "Full name",
  "contact.email": "Email address",
  postal_address: "Postal address",
};
const VARIABLES = [
  ...(Object.keys(LABELS) as (keyof typeof LABELS)[]).map((name) => ({ name, label: LABELS[name], sample: MERGE_SAMPLES[name] })),
  { name: "unsubscribe_url", label: "Unsubscribe link", sample: "https://example.com/unsubscribe" },
];

const STATUS: Record<DraftStatus, string> = {
  saved: "Saved",
  saving: "Saving…",
  unsaved: "Unsaved changes",
  failed: "Not saved",
  conflict: "Not saved",
};

async function upload(file: File): Promise<{ url: string }> {
  const data = new FormData();
  data.set("file", file);
  try {
    return await uploadImageFn({ data });
  } catch (err) {
    const text = errorText(err, "Could not upload this image.");
    showError(text);
    // The editor also keeps this message next to the image, with a Retry.
    throw new Error(text);
  }
}

const isBlank = ({ content }: EmailValue) =>
  content.mode === "visual" && content.blocks.every((b) => b.type === "paragraph" && Array.isArray(b.content) && b.content.length === 0);

/** The app's own templates, read only while the email is empty, when the editor offers them. */
function useTemplateChoices(appId: string, wanted: boolean, exclude?: string): TemplateChoice[] {
  const [choices, setChoices] = useState<TemplateChoice[]>([]);
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    fetchTemplates({ data: { appId } })
      // Without this list the ready-made templates are still offered.
      .catch(() => null)
      .then((page) => {
        if (!current || !page) return;
        // A template tied to an app event holds only the part around the app's own content.
        setChoices(page.rows.filter((t) => t.id !== exclude && t.event === null).map(({ id, name, subject }) => ({ id, name, subject })));
      });
    return () => void (current = false);
  }, [appId, wanted, exclude]);
  return choices;
}

async function loadTemplate(id: string): Promise<EmailValue> {
  const opened = await openTemplateEditorFn({ data: { id } }).catch((err) => {
    throw new Error(errorText(err, "Could not open this template."));
  });
  if (!opened) throw new Error("Could not open this template.");
  return opened.value;
}

type Props = { draft: ReturnType<typeof useDraft>; readOnly: boolean; appId: string; from: string; exclude?: string; show: ShowTarget | null };

export function EmailEditor({ draft, readOnly, appId, from, exclude, show }: Props) {
  const templates = useTemplateChoices(appId, !readOnly && isBlank(draft.value), exclude);
  return (
    <Editor
      surface="email"
      value={draft.value}
      variables={VARIABLES}
      from={from}
      canSetReplyTo
      show={show}
      templates={templates}
      readOnly={readOnly}
      onChange={draft.change}
      onUploadImage={upload}
      onLoadTemplate={loadTemplate}
      onBeforeConvert={draft.beforeConvert}
    />
  );
}

/** The same editor for a web page: no subject line and no fields to fill in. */
export function PageEditor({ draft, readOnly, show }: Pick<Props, "draft" | "readOnly" | "show">) {
  return <Editor surface="page" value={draft.value} variables={[]} show={show} readOnly={readOnly} onChange={draft.change} onUploadImage={upload} onBeforeConvert={draft.beforeConvert} />;
}

export function DraftStatusText({ status }: { status: DraftStatus }) {
  return (
    <span role="status" className="text-muted-foreground max-sm:sr-only text-sm">
      {STATUS[status]}
    </span>
  );
}

/** Shown only when typing is not being saved. */
export function DraftAlert({ what, status, onReload, onCopy, onRetry }: { what: "template" | "campaign" | "page"; status: DraftStatus; onReload: () => void; onCopy?: () => void; onRetry: () => void }) {
  const text =
    status === "conflict"
      ? `This ${what} was changed somewhere else. Reload to see that version${onCopy ? ", or save yours as a copy" : ""}.`
      : status === "failed"
        ? "Your last change isn't saved. Check your connection and try again."
        : null;
  // The toast goes away, so the line with its buttons stays until the save works.
  useEffect(() => showError(text), [text]);
  if (!text) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-sm">
      <span className="mr-auto">{text}</span>
      {status === "conflict" ? (
        <>
          <Button variant="secondary" onClick={onReload}>Reload {what}</Button>
          {onCopy ? <Button variant="secondary" onClick={onCopy}>Save as a copy</Button> : null}
        </>
      ) : (
        <Button variant="secondary" onClick={onRetry}>Save again</Button>
      )}
    </div>
  );
}
