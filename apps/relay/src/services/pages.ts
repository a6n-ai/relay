import type { Block, EditorContent } from "@foundry/editor/content";
import { hasPreferences, type PreferenceView, preferencesBlock } from "@foundry/editor/page";
import { defaultTheme } from "@foundry/editor/theme";
import type { Problem } from "@foundry/editor/validate";
import { wrapPublished } from "../core/unsubscribe-page";
import { clientFor } from "../do/client";
import type { Env } from "../env";
import type { EmailCheck, EmailChecks } from "../shared/email-check";
import { RelayError } from "../shared/errors";
import type { PageKind, PageStatus, PageSummary } from "../shared/pages";
import { getApp } from "./apps";
import { audit, type Principal } from "./principal";

export type OpenPage = { kind: PageKind; content: EditorContent; rev: number; status: PageStatus };

const VIEW: Record<PageKind, PreferenceView> = { unsubscribe: "choices", success: "result" };

const text = (id: string, type: "heading" | "paragraph", value: string): Block => ({
  id,
  type,
  props: type === "heading" ? { level: 1 } : {},
  content: [{ type: "text", text: value, styles: {} }],
  children: [],
});
const START: Record<PageKind, Block[]> = {
  unsubscribe: [
    text("title", "heading", "Email preferences"),
    text("intro", "paragraph", "You will still get receipts and account emails."),
    preferencesBlock("choices"),
  ],
  success: [preferencesBlock("result"), text("later", "paragraph", "To change this later, open the unsubscribe link in the email again.")],
};
const startOf = (kind: PageKind): EditorContent => ({ v: 1, surface: "page", mode: "visual", theme: defaultTheme, blocks: START[kind] });

export async function listPages(env: Env, p: Principal, appId: string): Promise<PageSummary[]> {
  await getApp(env, p, appId);
  return clientFor(env, p.workspaceId).listPages(p.workspaceId, appId);
}

export async function openPage(env: Env, p: Principal, appId: string, kind: PageKind): Promise<OpenPage> {
  await getApp(env, p, appId);
  const { content, rev, status } = await clientFor(env, p.workspaceId).getPage(p.workspaceId, appId, kind);
  return { kind, content: content ?? startOf(kind), rev, status };
}

async function checkedPage(env: Env, kind: PageKind, input: unknown): Promise<EditorContent> {
  const parsed = await env.EDITOR.parse(input);
  if (!parsed.ok) {
    if (parsed.reason === "too_large") throw new RelayError("page too large");
    throw new RelayError(parsed.reason === "newer" ? "made in a newer editor" : "page not readable");
  }
  const { content } = parsed;
  if (content.surface !== "page") throw new RelayError("page not readable");
  // People must always find a way out, whatever was sent here.
  return hasPreferences(content.blocks) ? content : { ...content, blocks: [...content.blocks, preferencesBlock(VIEW[kind])] };
}

export async function savePage(env: Env, p: Principal, appId: string, kind: PageKind, input: { rev: number; content: unknown }): Promise<{ rev: number }> {
  await getApp(env, p, appId);
  const content = await checkedPage(env, kind, input.content);
  return clientFor(env, p.workspaceId).savePage(p.workspaceId, appId, kind, input.rev, content);
}

const BLOCKING: Partial<Record<Problem["code"], (p: Problem) => string>> = {
  bad_link: () => "A link does not start with https://, so it won't open",
  unknown_variable: (p) => `{{${p.detail}}} can't be filled in on a page`,
};
const WARNING: Partial<Record<Problem["code"], string>> = {
  empty_link: "A button or link goes nowhere",
  missing_alt: "An image has no description",
};

const pictures = (blocks: Block[]): Block[] => blocks.flatMap((b) => [...(b.type === "picture" ? [b] : []), ...pictures(b.children)]);

async function problemsOf(env: Env, content: EditorContent): Promise<EmailCheck[]> {
  const found = await env.EDITOR.validate(content, []);
  const checks = found.flatMap((p, i): EmailCheck[] => {
    const blocking = BLOCKING[p.code]?.(p);
    const label = blocking ?? WARNING[p.code];
    return label ? [{ id: `${p.code}:${i}`, blocking: blocking !== undefined, text: label, target: p.blockId ? { blockId: p.blockId } : undefined }] : [];
  });
  // The page loads images only from Relay, so opening it tells no other site who is unsubscribing.
  const ours = new URL("/i/", env.BETTER_AUTH_URL).href;
  const outside = (src: unknown) => typeof src === "string" && src !== "" && !src.startsWith(ours);
  for (const b of content.mode === "visual" ? pictures(content.blocks) : []) {
    if (outside(b.props.src)) checks.push({ id: `image:${b.id}`, blocking: true, text: "An image is on another website. Upload it here instead", target: { blockId: b.id } });
  }
  if (outside(content.theme.logo)) checks.push({ id: "logo", blocking: true, text: "The logo is on another website, so this page can't show it" });
  return checks;
}

export async function checkPage(env: Env, p: Principal, appId: string, kind: PageKind): Promise<EmailChecks> {
  const { content } = await openPage(env, p, appId, kind);
  return { checks: await problemsOf(env, content), inbox: null };
}

export async function publishPage(env: Env, p: Principal, appId: string, kind: PageKind, rev: number): Promise<void> {
  await getApp(env, p, appId);
  const client = clientFor(env, p.workspaceId);
  const page = await client.getPage(p.workspaceId, appId, kind);
  if (page.rev !== rev) throw new RelayError("page changed");
  if (!page.content) throw new RelayError("nothing to publish");
  if ((await problemsOf(env, page.content)).some((c) => c.blocking)) throw new RelayError("page not ready");
  const { html } = await env.EDITOR.render(page.content);
  await client.publishPage(p.workspaceId, appId, kind, rev, wrapPublished(html, page.content.theme));
  await audit(env, p, "page.publish", appId, { kind });
}

/** Back to Relay's own page, for people and in the editor. */
export async function resetPage(env: Env, p: Principal, appId: string, kind: PageKind, rev: number): Promise<void> {
  await getApp(env, p, appId);
  await clientFor(env, p.workspaceId).resetPage(p.workspaceId, appId, kind, rev);
  await audit(env, p, "page.reset", appId, { kind });
}
