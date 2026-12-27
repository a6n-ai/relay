import type { EmailValue } from "@foundry/editor/protocol";
import { clientFor } from "../do/client";
import type { PublishResult, TemplateVersion, TemplateVersionSummary } from "../do/template-drafts";
import { loadWorkspaceLimits } from "../core/limits";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { hasMergeToken, MERGE_SAMPLES, renderMerge, sampleValues, unknownMergeFields } from "../shared/merge";
import type { EmailChecks } from "../shared/email-check";
import type { TemplateView } from "../shared/views";
import type { SendResult } from "../do/types";
import { checkEmail } from "./email-check";
import { checkedEmail, fromHtmlColumns, renderEmailValue, replyToIsValid } from "./email-draft";
import { defaultSender, ownEmail } from "./messages";
import { audit, type Principal } from "./principal";
import { getTemplate } from "./templates";

export type TemplateEditorState = { template: TemplateView; value: EmailValue; rev: number; publishedAt: number | null; unpublished: boolean };

const by = (p: Principal) => p.userId ?? "api";

export async function openTemplateEditor(env: Env, p: Principal, id: string): Promise<TemplateEditorState> {
  const template = await getTemplate(env, p, id);
  const state = await clientFor(env, p.workspaceId).templateEditState(p.workspaceId, id);
  const value = state.draft ?? state.published;
  return {
    template,
    value: value ?? fromHtmlColumns(template.subject, template.html),
    rev: state.rev,
    publishedAt: state.publishedAt,
    unpublished: state.draft !== null,
  };
}

export async function saveTemplateDraft(
  env: Env,
  p: Principal,
  id: string,
  input: { rev: number; value: EmailValue; keep?: "session" | "conversion" },
): Promise<{ rev: number }> {
  await getTemplate(env, p, id);
  const draft = await checkedEmail(env, input.value);
  return clientFor(env, p.workspaceId).saveTemplateDraft(p.workspaceId, id, { rev: input.rev, draft, keep: input.keep, by: by(p) });
}

async function renderValue(env: Env, value: EmailValue): Promise<{ subject: string; html: string; text: string }> {
  if (!replyToIsValid(value)) throw new RelayError("reply-to not valid");
  const email = { subject: value.subject, ...(await renderEmailValue(env, value)) };
  for (const body of Object.values(email)) {
    if (unknownMergeFields(body, { data: true }).length > 0) throw new RelayError("unknown merge field");
  }
  return email;
}

/** Sends the draft, or the live email when there is no draft, to the signed-in user with sample values. */
export async function testSendTemplate(env: Env, p: Principal, id: string): Promise<SendResult> {
  const to = await ownEmail(env, p);
  const { template, value } = await openTemplateEditor(env, p, id);
  const { subject, html, text } = await renderValue(env, value);
  const stream = hasMergeToken(html, "unsubscribe_url") && hasMergeToken(text, "unsubscribe_url") ? "marketing" : "transactional";
  const app = { ...p, appId: template.appId };
  const { postalAddress } = await loadWorkspaceLimits(env, p.workspaceId);
  const values = { ...sampleValues(subject, html, text), "contact.email": to, postal_address: postalAddress ?? MERGE_SAMPLES.postal_address };
  const result = await clientFor(env, p.workspaceId).send(p.workspaceId, {
    appId: template.appId,
    stream,
    from: await defaultSender(env, app, stream),
    ...(value.replyTo ? { replyTo: value.replyTo } : {}),
    to,
    subject: `[Test] ${renderMerge(subject, values, "subject")}`,
    html: renderMerge(html, values, "html"),
    text: renderMerge(text, values, "text"),
  });
  await audit(env, p, "template.test", id);
  return result;
}

/** What the Publish panel shows about the draft. */
export async function checkTemplate(env: Env, p: Principal, id: string): Promise<EmailChecks> {
  return checkEmail(env, (await openTemplateEditor(env, p, id)).value, { from: null });
}

export async function publishTemplate(env: Env, p: Principal, id: string, input: { rev: number; confirmed: string[] }): Promise<PublishResult> {
  await getTemplate(env, p, id);
  const client = clientFor(env, p.workspaceId);
  const { draft } = await client.templateEditState(p.workspaceId, id);
  if (!draft) throw new RelayError("nothing to publish");
  const rendered = await renderValue(env, await checkedEmail(env, draft));
  const { postalAddress } = await loadWorkspaceLimits(env, p.workspaceId);
  // The store refuses this if the draft changed after it was read above.
  const result = await client.publishTemplateDraft(
    p.workspaceId,
    id,
    { rev: input.rev, rendered: { html: rendered.html, text: rendered.text }, confirmed: input.confirmed, by: by(p) },
    postalAddress ?? null,
  );
  if (result.status === "published") await audit(env, p, "template.publish", id);
  return result;
}

export async function listTemplateVersions(env: Env, p: Principal, id: string): Promise<TemplateVersionSummary[]> {
  await getTemplate(env, p, id);
  return clientFor(env, p.workspaceId).listTemplateVersions(p.workspaceId, id);
}

const valueOf = (version: TemplateVersion): EmailValue => version.value ?? fromHtmlColumns(version.subject, version.html ?? "");

/** Puts an old version back as a draft. The live email does not change until it is published. */
export async function restoreTemplateVersion(env: Env, p: Principal, id: string, input: { rev: number; versionId: string }): Promise<{ rev: number; value: EmailValue }> {
  await getTemplate(env, p, id);
  const client = clientFor(env, p.workspaceId);
  const value = valueOf(await client.getTemplateVersion(p.workspaceId, id, input.versionId));
  const { rev } = await client.saveTemplateDraft(p.workspaceId, id, { rev: input.rev, draft: value, keep: "restore", by: by(p) });
  await audit(env, p, "template.restore", id, { versionId: input.versionId });
  return { rev, value };
}
