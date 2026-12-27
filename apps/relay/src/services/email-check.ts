import type { EmailValue, ShowTarget } from "@foundry/editor/protocol";
import type { Block, EditorContent } from "@foundry/editor/content";
import type { Problem } from "@foundry/editor/validate";
import { lintEmailHtml } from "@relay/email/compat";
import type { Env } from "../env";
import type { EmailCheck, EmailChecks } from "../shared/email-check";
import { HTML_WARN_BYTES } from "../shared/limits";
import { MERGE_FIELDS, renderMerge, sampleValues, unknownMergeFields } from "../shared/merge";
import { renderEmailValue, replyToIsValid } from "./email-draft";

// What an inbox has room for next to the subject.
const PREVIEW_MAX = 140;

const several = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
const WARNINGS: Partial<Record<Problem["code"], (n: number) => string>> = {
  bad_link: (n) => several(n, "A link does not start with https://, so it may not open", "links do not start with https://, so they may not open"),
  empty_link: (n) => several(n, "A button or link goes nowhere", "buttons or links go nowhere"),
  missing_alt: (n) => several(n, "An image has no description", "images have no description"),
  missing_fallback: (n) =>
    several(n, "A field has no fallback, so it is blank for contacts without that detail", "fields have no fallback, so they are blank for contacts without those details"),
};

const htmlBlocks = (blocks: Block[]): Block[] => blocks.flatMap((b) => [...(b.type === "html" ? [b] : []), ...htmlBlocks(b.children)]);

/** Only HTML someone wrote or pasted: the editor's own blocks are built from what email apps support. */
function appChecks(content: EditorContent): EmailCheck[] {
  const found: { property: string; clients: string; where: string; target: ShowTarget }[] =
    content.mode === "code"
      ? lintEmailHtml(content.source).map((w) => ({ ...w, target: { line: w.line }, where: ` (line ${w.line})` }))
      : htmlBlocks(content.blocks).flatMap((b) => lintEmailHtml(String(b.props.code ?? "")).map((w) => ({ ...w, target: { blockId: b.id }, where: "" })));
  const first = new Map<string, EmailCheck>();
  for (const { property, clients, target, where } of found) {
    if (first.has(property)) continue;
    first.set(property, { id: `app:${property}`, blocking: false, apps: true, text: `${property}: not in ${clients}${where}`, target });
  }
  return [...first.values()];
}

/** Problems of the same kind are one line that leads to the first of them. */
export async function checkEmail(env: Env, value: EmailValue, opts: { from: string | null }): Promise<EmailChecks> {
  const [found, rendered] = await Promise.all([
    env.EDITOR.validate(
      value.content,
      MERGE_FIELDS.map((name) => ({ name, label: name, sample: "" })),
    ),
    renderEmailValue(env, value),
  ]);
  const checks: EmailCheck[] = [];
  const at = (p: Problem | undefined): ShowTarget | undefined => (p?.blockId ? { blockId: p.blockId } : undefined);
  const unknown = (name: string, where: string, target: ShowTarget | undefined) =>
    checks.push({ id: `unknown:${where}:${name}`, blocking: true, text: `{{${name}}} is not a field Relay knows`, target });

  if (!replyToIsValid(value)) checks.push({ id: "reply-to", blocking: true, text: "Reply-To is not an email address", target: { field: "replyTo" } });
  for (const name of unknownMergeFields(value.subject, { data: true })) unknown(name, "subject", { field: "subject" });
  // Read from what will be sent, because that is what publishing refuses.
  for (const name of unknownMergeFields(rendered.html, { data: true })) {
    const inBody = at(found.find((p) => p.code === "unknown_variable" && p.detail === name));
    unknown(name, "body", inBody ?? (value.previewText.includes(name) ? { field: "previewText" } : undefined));
  }
  if (!value.subject.trim()) checks.push({ id: "subject", blocking: false, text: "There is no subject", target: { field: "subject" } });
  for (const [code, text] of Object.entries(WARNINGS)) {
    const same = found.filter((p) => p.code === code && !p.detail?.startsWith("data."));
    if (same.length > 0) checks.push({ id: code, blocking: false, text: text(same.length), target: at(same[0]) });
  }
  if (new TextEncoder().encode(rendered.html).byteLength > HTML_WARN_BYTES) {
    checks.push({ id: "too_big", blocking: false, text: "The email is over 102 KB, so Gmail may cut off the end" });
  }

  checks.push(...appChecks(value.content));

  const samples = sampleValues(value.subject, value.previewText, rendered.text);
  // Without preview text an inbox shows the start of the email.
  const preview = renderMerge(value.previewText.trim() || rendered.text, samples, "text").replace(/\s+/g, " ").trim();
  return { checks, inbox: { from: opts.from, subject: renderMerge(value.subject, samples, "subject"), preview: preview.slice(0, PREVIEW_MAX) } };
}
