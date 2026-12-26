import type { EmailValue } from "@foundry/editor/protocol";
import type { Problem } from "@foundry/editor/validate";
import { clientFor } from "../do/client";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { BODY_MAX, HTML_WARN_BYTES } from "../shared/limits";
import { MERGE_FIELDS } from "../shared/merge";
import type { CampaignView } from "../shared/views";
import { getCampaign } from "./campaigns";
import { checkedEmail, fromHtmlColumns, renderEmailValue } from "./email-draft";
import type { Principal } from "./principal";

export type CampaignEditorState = { campaign: CampaignView; value: EmailValue; rev: number; canUndo: boolean };
export type CampaignWarning = "empty_link" | "missing_alt" | "missing_fallback" | "too_big";

export async function openCampaignEditor(env: Env, p: Principal, id: string): Promise<CampaignEditorState> {
  const campaign = await getCampaign(env, p, id);
  const { rev, value, canUndo } = await clientFor(env, p.workspaceId).campaignEditState(p.workspaceId, id);
  return { campaign, value: value ?? fromHtmlColumns(campaign.subject, campaign.html), rev, canUndo };
}

/** Saves and renders the draft. Unfinished work still saves; what stops a send is checked at review. */
export async function saveCampaignDraft(
  env: Env,
  p: Principal,
  id: string,
  input: { rev: number; value: EmailValue; keep?: "session" | "conversion" },
): Promise<{ rev: number }> {
  await getCampaign(env, p, id);
  const value = await checkedEmail(env, input.value);
  const rendered = await renderEmailValue(env, value);
  if (rendered.html.length > BODY_MAX || rendered.text.length > BODY_MAX) throw new RelayError("email too large");
  return clientFor(env, p.workspaceId).saveCampaignDraft(p.workspaceId, id, { rev: input.rev, value, rendered, converted: input.keep === "conversion" });
}

export async function undoCampaignConversion(env: Env, p: Principal, id: string, rev: number): Promise<{ rev: number; value: EmailValue }> {
  await getCampaign(env, p, id);
  await clientFor(env, p.workspaceId).undoCampaignConversion(p.workspaceId, id, rev);
  const state = await openCampaignEditor(env, p, id);
  return { rev: state.rev, value: state.value };
}

const WARNINGS: readonly Problem["code"][] = ["empty_link", "missing_alt", "missing_fallback", "too_big"];

/** Things worth a look before sending that do not stop the send. */
export async function campaignWarnings(env: Env, p: Principal, id: string): Promise<CampaignWarning[]> {
  const { campaign, value } = await openCampaignEditor(env, p, id);
  const found = await env.EDITOR.validate(value.content, MERGE_FIELDS.map((name) => ({ name, label: name, sample: "" })));
  const codes = new Set(found.filter((f) => WARNINGS.includes(f.code)).map((f) => f.code as CampaignWarning));
  // Measured on the email itself: a visual email grows when it is rendered.
  if (new TextEncoder().encode(campaign.html).byteLength > HTML_WARN_BYTES) codes.add("too_big");
  return [...codes];
}
