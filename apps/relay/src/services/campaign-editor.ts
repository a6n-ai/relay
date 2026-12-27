import { listTopics } from "./topics";
import type { EmailValue } from "@foundry/editor/protocol";
import { clientFor } from "../do/client";
import type { Env } from "../env";
import type { EmailChecks } from "../shared/email-check";
import { RelayError } from "../shared/errors";
import { BODY_MAX } from "../shared/limits";
import type { CampaignView } from "../shared/views";
import { getCampaign } from "./campaigns";
import { checkEmail } from "./email-check";
import { checkedEmail, fromHtmlColumns, renderEmailValue } from "./email-draft";
import type { Principal } from "./principal";

export type CampaignEditorState = { campaign: CampaignView; value: EmailValue; rev: number; canUndo: boolean };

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

/** What the review shows besides the campaign's own problems, such as a missing list. */
export async function checkCampaign(env: Env, p: Principal, id: string): Promise<EmailChecks> {
  const { campaign, value } = await openCampaignEditor(env, p, id);
  const { checks, inbox } = await checkEmail(env, value, { from: campaign.fromEmail });
  // The campaign's own problems already name these two.
  const shown = checks.filter((c) => c.id !== "subject" && !c.id.startsWith("unknown:"));
  // Said only when the app has topics: without any, there is nothing to choose.
  if (campaign.topicId === null && (await listTopics(env, p, campaign.appId)).length > 0) {
    shown.push({ id: "topic", blocking: false, text: "No topic is chosen, so people can only unsubscribe from everything." });
  }
  return { inbox, checks: shown };
}
