import type { EditorContent } from "@foundry/editor/content";
import type { EmailValue } from "@foundry/editor/protocol";
import { defaultTheme } from "@foundry/editor/theme";
import { readPreheader, withPreheader } from "@relay/email/preheader";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { emailSchema } from "../shared/schemas";

const blank: EditorContent = { v: 1, surface: "email", mode: "visual", blocks: [], theme: defaultTheme };

/** An email written before the editor, or through the API, opens as HTML. */
export function fromHtmlColumns(subject: string, html: string): EmailValue {
  const content: EditorContent = html.trim() === "" ? blank : { v: 1, surface: "email", mode: "code", source: html, theme: defaultTheme };
  return { subject, previewText: readPreheader(html), content };
}

export async function checkedEmail(env: Env, value: EmailValue): Promise<EmailValue> {
  const parsed = await env.EDITOR.parse(value.content);
  if (parsed.ok) return { subject: value.subject, previewText: value.previewText, ...(value.replyTo ? { replyTo: value.replyTo } : {}), content: parsed.content };
  if (parsed.reason === "too_large") throw new RelayError("email too large");
  throw new RelayError(parsed.reason === "newer" ? "made in a newer editor" : "email not readable");
}

export const replyToIsValid = (value: EmailValue) => !value.replyTo || emailSchema.safeParse(value.replyTo).success;

export async function renderEmailValue(env: Env, value: EmailValue): Promise<{ html: string; text: string }> {
  const { html, text } = await env.EDITOR.render(value.content);
  return { html: withPreheader(html, value.previewText), text };
}
