import { Button } from "@foundry/ui/admin/button";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Bold from "lucide-react/icons/bold";
import Italic from "lucide-react/icons/italic";
import Link2 from "lucide-react/icons/link-2";
import List from "lucide-react/icons/list";
import ListOrdered from "lucide-react/icons/list-ordered";
import Quote from "lucide-react/icons/quote";
import Strikethrough from "lucide-react/icons/strikethrough";
import { useRef, useState, type ComponentType } from "react";
import { htmlToPlain } from "./html";

export type EditorValue = { html: string; text: string; empty: boolean };
export type MergeField = { label: string; token: string };

// A merge field stands where an address would in a link: {{unsubscribe_url}}.
const MERGE_LINK = /^\{\{[\w.]+\}\}$/;

// The one writing box in Relay, for a reply and for a campaign or template alike: Markdown shortcuts as you type (`- `, `1. `, `> `, `**bold**`), a bar for the rest, merge fields where the email has them, and clean HTML plus a plain-text copy out.
export function RichEditor({
  initialHtml = "",
  fields,
  onChange,
  onSubmit,
  placeholder = "Write a reply",
  label = "Reply",
  disabled = false,
}: {
  initialHtml?: string;
  fields?: MergeField[];
  onChange: (value: EditorValue) => void;
  onSubmit?: () => void;
  placeholder?: string;
  label?: string;
  disabled?: boolean;
}) {
  const submit = useRef(onSubmit);
  submit.current = onSubmit;
  const editor = useEditor({
    // The editor builds on the client only; on the server the box is an empty frame, so the page markup matches after load.
    immediatelyRender: false,
    editable: !disabled,
    content: initialHtml,
    extensions: [
      StarterKit.configure({
        link: { openOnClick: false, autolink: true, isAllowedUri: (url, ctx) => MERGE_LINK.test(url) || ctx.defaultValidate(url) },
      }),
      Placeholder.configure({ placeholder }),
    ],
    editorProps: {
      attributes: { "aria-label": label, role: "textbox", "aria-multiline": "true" },
      handleKeyDown: (_view, e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          submit.current?.();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const html = ed.getHTML();
      onChange({ html, text: htmlToPlain(html), empty: ed.isEmpty });
    },
  });

  return (
    <div className="rich-editor overflow-hidden rounded-md border border-border bg-background focus-within:ring-2 focus-within:ring-ring/50">
      <Toolbar editor={editor} disabled={disabled} fields={fields} />
      <EditorContent editor={editor} className="px-3 py-2 text-sm" />
    </div>
  );
}

type Tool = { name: string; icon: ComponentType<{ className?: string }>; active: string; run: (e: Editor) => void };

const TOOLS: Tool[] = [
  { name: "Bold", icon: Bold, active: "bold", run: (e) => e.chain().focus().toggleBold().run() },
  { name: "Italic", icon: Italic, active: "italic", run: (e) => e.chain().focus().toggleItalic().run() },
  { name: "Strikethrough", icon: Strikethrough, active: "strike", run: (e) => e.chain().focus().toggleStrike().run() },
  { name: "Bulleted list", icon: List, active: "bulletList", run: (e) => e.chain().focus().toggleBulletList().run() },
  { name: "Numbered list", icon: ListOrdered, active: "orderedList", run: (e) => e.chain().focus().toggleOrderedList().run() },
  { name: "Quote", icon: Quote, active: "blockquote", run: (e) => e.chain().focus().toggleBlockquote().run() },
];

function Toolbar({ editor, disabled, fields }: { editor: Editor | null; disabled: boolean; fields?: MergeField[] }) {
  const [href, setHref] = useState<string | null>(null);
  if (!editor) return <div className="h-9 border-b border-border" aria-hidden />;

  function applyLink() {
    const url = (href ?? "").trim();
    if (!url) editor!.chain().focus().extendMarkRange("link").unsetLink().run();
    else editor!.chain().focus().extendMarkRange("link").setLink({ href: /^[a-z][a-z0-9+.-]*:/i.test(url) || MERGE_LINK.test(url) ? url : `https://${url}` }).run();
    setHref(null);
  }

  return (
    <div className="border-b border-border">
      <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 p-1">
        {TOOLS.map(({ name, icon: Icon, active, run }) => (
          <Button
            key={name}
            variant="tertiary"
            svgOnly
            size="small"
            aria-label={name}
            aria-pressed={editor.isActive(active)}
            disabled={disabled}
            className={editor.isActive(active) ? "bg-muted" : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => run(editor)}
          >
            <Icon className="size-4" />
          </Button>
        ))}
        <Button
          variant="tertiary"
          svgOnly
          size="small"
          aria-label="Link"
          aria-pressed={editor.isActive("link")}
          disabled={disabled}
          className={editor.isActive("link") ? "bg-muted" : undefined}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setHref(href === null ? (editor.getAttributes("link").href as string | undefined) ?? "" : null)}
        >
          <Link2 className="size-4" />
        </Button>
        {fields?.length ? (
          <select
            aria-label="Insert field"
            disabled={disabled}
            className="ml-1 h-8 rounded-md border border-border bg-background px-2 text-sm text-muted-foreground"
            value=""
            onChange={(e) => {
              if (e.target.value) editor.chain().focus().insertContent(e.target.value).run();
            }}
          >
            <option value="">Insert field</option>
            {fields.map((f) => (
              <option key={f.token} value={f.token}>
                {f.label}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {href !== null ? (
        <form
          className="flex items-center gap-2 border-t border-border p-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            applyLink();
          }}
        >
          <input
            autoFocus
            aria-label="Link address"
            className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-sm"
            placeholder="Paste a link"
            value={href}
            onChange={(e) => setHref(e.target.value)}
          />
          <Button type="submit" variant="secondary" size="small">
            Apply link
          </Button>
        </form>
      ) : null}
    </div>
  );
}
