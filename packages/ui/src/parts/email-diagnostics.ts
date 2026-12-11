import { lintEmailHtml } from "@relay/email/compat";
import { variableTokens } from "@relay/email/variables";

export type EditorDiagnostic = { from: number; to: number; severity: "error" | "warning"; message: string };

/** Inline problems for the code pane: unknown merge fields (error) and css email clients drop (warning). */
export function emailDiagnostics(doc: string, known: readonly string[]): EditorDiagnostic[] {
  const ok = new Set(known);
  const out: EditorDiagnostic[] = variableTokens(doc)
    .filter((t) => !ok.has(t.key))
    .map((t) => ({ from: t.from, to: t.to, severity: "error" as const, message: `Unknown merge field {{${t.key}}}` }));
  const lineStarts = [0];
  for (let i = 0; i < doc.length; i++) if (doc[i] === "\n") lineStarts.push(i + 1);
  for (const w of lintEmailHtml(doc)) {
    const from = lineStarts[w.line - 1] ?? 0;
    const end = doc.indexOf("\n", from);
    out.push({ from, to: end < 0 ? doc.length : end, severity: "warning", message: `${w.property} isn't supported in ${w.clients}` });
  }
  return out;
}
