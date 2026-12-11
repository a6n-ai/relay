import { autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { indentWithTab } from "@codemirror/commands";
import { html } from "@codemirror/lang-html";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { linter, type Diagnostic } from "@codemirror/lint";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { basicSetup } from "codemirror";
import { useEffect, useRef } from "react";
import { emailDiagnostics } from "./email-diagnostics";

// The look comes from the host's tokens, so the pane follows light and dark themes.
const highlight = HighlightStyle.define([
  { tag: [tags.tagName, tags.keyword], color: "var(--primary)" },
  { tag: [tags.attributeName, tags.propertyName], color: "var(--chart-2, var(--foreground))" },
  { tag: [tags.string, tags.attributeValue], color: "var(--chart-3, var(--foreground))" },
  { tag: tags.comment, color: "var(--muted-foreground)", fontStyle: "italic" },
]);

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "13px", backgroundColor: "transparent", color: "var(--foreground)" },
  ".cm-scroller": { fontFamily: "var(--font-mono, ui-monospace, monospace)", lineHeight: "1.6" },
  ".cm-gutters": { backgroundColor: "transparent", color: "var(--muted-foreground)", border: "none" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "color-mix(in oklch, var(--foreground) 5%, transparent)" },
  ".cm-content": { caretColor: "var(--foreground)" },
  "&.cm-focused": { outline: "none" },
  ".cm-tooltip": { backgroundColor: "var(--popover)", color: "var(--popover-foreground)", border: "1px solid var(--border)", borderRadius: "8px", overflow: "hidden" },
  ".cm-tooltip-autocomplete > ul > li": { padding: "2px 8px" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--accent)", color: "var(--accent-foreground)" },
});

// `{{` offers the merge fields the host provides.
const completion = (vars: readonly string[]) =>
  autocompletion({
    override: [
      (ctx: CompletionContext) => {
        const m = ctx.matchBefore(/\{\{[\w.]*/);
        if (!m) return null;
        return { from: m.from + 2, options: vars.map((v) => ({ label: v, type: "variable", apply: `${v}}}` })), validFor: /^[\w.]*$/ };
      },
    ],
  });

const diagnostics = (vars: readonly string[]) => linter((v) => emailDiagnostics(v.state.doc.toString(), vars) as Diagnostic[], { delay: 400 });

/** CodeMirror pane for email html. Uncontrolled inside; a `value` that differs from the document replaces it. */
export default function EmailCodePane({ value, variables, onChange, label, readOnly }: { value: string; variables: readonly string[]; onChange: (v: string) => void; label: string; readOnly?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const merge = useRef(new Compartment());
  const lint = useRef(new Compartment());
  const lock = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    view.current = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          keymap.of([indentWithTab]),
          theme,
          syntaxHighlighting(highlight),
          html(),
          merge.current.of(completion(variables)),
          lint.current.of(diagnostics(variables)),
          lock.current.of(EditorState.readOnly.of(Boolean(readOnly))),
          EditorView.contentAttributes.of({ "aria-label": label }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) onChangeRef.current(u.state.doc.toString());
          }),
        ],
      }),
    });
    return () => {
      view.current?.destroy();
      view.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount once; the effects below reconfigure
  }, []);

  useEffect(() => {
    view.current?.dispatch({ effects: [merge.current.reconfigure(completion(variables)), lint.current.reconfigure(diagnostics(variables))] });
  }, [variables]);

  useEffect(() => {
    view.current?.dispatch({ effects: lock.current.reconfigure(EditorState.readOnly.of(Boolean(readOnly))) });
  }, [readOnly]);

  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  return <div ref={host} className="h-full overflow-hidden" />;
}
