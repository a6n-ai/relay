import type { TopicView } from "../shared/topics";
import { loadWorkspaceLimits } from "../core/limits";
import { describeError } from "../core/log";
import { z } from "zod";
import { decodeCursor } from "../core/cursor";
import { getWorkspaceProfile, updateWorkspaceProfile } from "../core/workspace-profile";
import type { CampaignPatch, CampaignSummary } from "../do/campaigns";
import { clientFor } from "../do/client";
import type { SendResult } from "../do/types";
import type { Env } from "../env";
import { hasDataToken } from "../shared/campaign-problems";
import { RelayError } from "../shared/errors";
import { DAY_MS } from "../shared/limits";
import { unknownMergeFields } from "../shared/merge";
import { type AudiencePreview, type CampaignStats, type CampaignView, type SegmentView } from "../shared/views";
import { startCampaignRun, stopRun, verifiedSenders } from "./campaign-run";
import { replyToIsValid } from "./email-draft";
import { refreshWorkspaceLimits } from "./limits";
import { defaultSender, ownEmail } from "./messages";
import { audit, owned, type KeyPrincipal, type Principal } from "./principal";
import { ownApp, ownWritableApp } from "./apps";
import { campaignListInput, type campaignCreateInput } from "./schemas";

type CampaignResult = CampaignView & { consoleUrl?: string };

// Lets TiffinGrab send staff straight to the editor for a campaign it created or changed. A console user is already in it.
const resultFor = (env: Env, p: Principal, campaign: CampaignView): CampaignResult =>
  p.keyId ? { ...campaign, consoleUrl: `${env.BETTER_AUTH_URL}/campaigns/${campaign.id}?appId=${campaign.appId}` } : campaign;

export async function getCampaign(env: Env, p: Principal, id: string): Promise<CampaignView> {
  return owned(p, await clientFor(env, p.workspaceId).getCampaign(p.workspaceId, id));
}

export async function listCampaigns(
  env: Env,
  p: Principal,
  appId: string,
  cursor?: string,
  filter?: unknown,
  archived?: boolean,
): Promise<{ rows: CampaignSummary[]; nextCursor: string | null }> {
  await ownApp(env, p, appId);
  if (cursor !== undefined && !decodeCursor(cursor)) throw new RelayError("invalid cursor");
  const { q, status } = campaignListInput.parse(filter ?? {});
  return clientFor(env, p.workspaceId).listCampaigns(p.workspaceId, cursor, appId, { q, status, archived });
}

export async function campaignStats(env: Env, p: Principal, id: string): Promise<CampaignStats> {
  await getCampaign(env, p, id);
  const stats = await clientFor(env, p.workspaceId).campaignStats(p.workspaceId, id);
  if (!stats) throw new RelayError("not found");
  return stats;
}

export async function createCampaign(env: Env, p: Principal, appId: string, input: z.infer<typeof campaignCreateInput>): Promise<CampaignResult> {
  await ownWritableApp(env, p, appId);
  const audience = input.audienceKind ? { audienceKind: input.audienceKind, audienceQuery: input.audienceQuery ?? null } : undefined;
  const campaign = await clientFor(env, p.workspaceId).createCampaign(p.workspaceId, appId, input.name, input.templateId, audience);
  if (campaign === "template_missing") throw new RelayError("not found");
  await audit(env, p, "campaign.create", campaign.id, { appId });
  return resultFor(env, p, campaign);
}

// Merge fields and the sender are checked here; the DO checks draft status and segment ownership in its own transaction.
export async function updateCampaign(env: Env, p: Principal, id: string, patch: CampaignPatch): Promise<CampaignResult> {
  const current = await getCampaign(env, p, id);
  if (patch.audienceQuery && patch.audienceQuery.length > 1000) throw new RelayError("invalid input");
  // {{data.*}} is only valid where a hook supplies the data.
  const data = (patch.audienceKind ?? current.audienceKind) === "hook";
  for (const body of [patch.subject, patch.html, patch.text]) {
    if (body !== undefined && unknownMergeFields(body, { data }).length > 0) throw new RelayError("unknown merge field");
  }
  // A hook-to-segments switch keeps the saved bodies, so they are re-checked against the new audience.
  if (patch.audienceKind === "segments" && current.audienceKind === "hook" && [current.html, current.text].some(hasDataToken)) {
    throw new RelayError("campaign not ready", 409, "campaign not ready: data_fields_need_hook");
  }
  if (patch.fromEmail && !(await verifiedSenders(env, p.workspaceId, current.appId)).includes(patch.fromEmail)) {
    throw new RelayError("sender not verified");
  }
  const updated = await clientFor(env, p.workspaceId).updateCampaign(p.workspaceId, id, patch);
  await audit(env, p, "campaign.update", id);
  return resultFor(env, p, updated);
}

export async function archiveCampaign(env: Env, p: Principal, id: string, archived: boolean): Promise<void> {
  await getCampaign(env, p, id);
  await clientFor(env, p.workspaceId).archiveCampaign(p.workspaceId, id, archived);
  await audit(env, p, archived ? "campaign.archive" : "campaign.restore", id);
}

export async function deleteCampaign(env: Env, p: Principal, id: string): Promise<void> {
  await getCampaign(env, p, id);
  await clientFor(env, p.workspaceId).deleteCampaign(p.workspaceId, id);
  await audit(env, p, "campaign.delete", id);
}

// A hook audience is resolved at send time, so there is no count to preview.
export async function previewAudience(env: Env, p: Principal, id: string): Promise<AudiencePreview | null> {
  const campaign = await getCampaign(env, p, id);
  if (campaign.audienceKind === "hook") return null;
  return clientFor(env, p.workspaceId).previewAudience(p.workspaceId, campaign.appId, campaign.segmentIds, campaign.fromEmail, campaign.topicId);
}

/** The app's verified senders, its marketing default first: what a host's campaign screen offers as From. */
/** What the footer of a campaign from this app will say: the workspace's postal address and each sender's name. */
export async function campaignFooter(env: Env, p: KeyPrincipal): Promise<{ address: string | null; names: Record<string, string> }> {
  const { postalAddress, senders } = await loadWorkspaceLimits(env, p.workspaceId);
  const names = Object.fromEntries(Object.entries(senders).flatMap(([email, s]) => (s.appId === p.appId && s.name ? [[email, s.name]] : [])));
  return { address: postalAddress ?? null, names };
}

export async function campaignSenders(env: Env, p: KeyPrincipal): Promise<string[]> {
  const [senders, preferred] = await Promise.all([
    verifiedSenders(env, p.workspaceId, p.appId),
    defaultSender(env, p, "marketing").catch((e: unknown) => {
      if (e instanceof Error && e.message === "no_default_sender") return null;
      throw e;
    }),
  ]);
  return senders.sort((a, b) => Number(b === preferred) - Number(a === preferred) || a.localeCompare(b));
}

export async function campaignOptions(
  env: Env,
  p: Principal,
  appId: string,
): Promise<{ senders: string[]; segments: SegmentView[]; topics: TopicView[]; postalAddress: string | null }> {
  await ownApp(env, p, appId);
  const [senders, segments, topics, profile] = await Promise.all([
    verifiedSenders(env, p.workspaceId, appId),
    clientFor(env, p.workspaceId).listSegments(p.workspaceId, appId),
    clientFor(env, p.workspaceId).listTopics(p.workspaceId, appId),
    getWorkspaceProfile(env, p.workspaceId),
  ]);
  return { senders, segments, topics, postalAddress: profile.physicalAddress ?? null };
}

// Settings write: the address reaches every campaign body, so the limits snapshot is refreshed at once.
export async function setPostalAddress(env: Env, p: Principal, value: string): Promise<void> {
  await updateWorkspaceProfile(env, p.workspaceId, { physicalAddress: value });
  await refreshWorkspaceLimits(env, p.workspaceId);
  await audit(env, p, "workspace.postal_address", p.workspaceId);
}

// Renders with the sample contact; unsubscribe links point at "#" and the HTML is sanitized as the recipient would see it.
export async function scheduleCampaign(env: Env, p: Principal, id: string, at: number): Promise<{ runSeq: number }> {
  const now = Date.now();
  // Same window for both transports; the console shows its own copy for it, the API keeps the generic one.
  if (at < now - 60_000 || at > now + 365 * DAY_MS) throw new RelayError(p.keyId ? "invalid input" : "invalid schedule");
  await getCampaign(env, p, id);
  const { value } = await clientFor(env, p.workspaceId).campaignEditState(p.workspaceId, id);
  if (value && !replyToIsValid(value)) throw new RelayError("reply-to not valid");
  const outcome = await startCampaignRun(env, p.workspaceId, id, at);
  if (outcome === "could_not_schedule") throw new RelayError("could not schedule");
  if ("problems" in outcome) throw new RelayError("campaign not ready", 409, `campaign not ready: ${outcome.problems.join(", ")}`);
  await audit(env, p, "campaign.schedule", id);
  return { runSeq: outcome.runSeq };
}

export async function unscheduleCampaign(env: Env, p: Principal, id: string): Promise<void> {
  const campaign = await getCampaign(env, p, id);
  await clientFor(env, p.workspaceId).unscheduleCampaign(p.workspaceId, id);
  await stopRun(env, id, campaign.runSeq);
  await audit(env, p, "campaign.unschedule", id);
}

export async function pauseCampaign(env: Env, p: Principal, id: string): Promise<void> {
  const campaign = await getCampaign(env, p, id);
  await clientFor(env, p.workspaceId).pauseCampaign(p.workspaceId, id);
  await stopRun(env, id, campaign.runSeq);
  await audit(env, p, "campaign.pause", id);
}

export async function resumeCampaign(env: Env, p: Principal, id: string): Promise<{ runSeq: number }> {
  await getCampaign(env, p, id);
  const client = clientFor(env, p.workspaceId);
  const outcome = await client.resumeCampaign(p.workspaceId, id);
  try {
    await env.CAMPAIGNS.create({
      id: `${id}-${outcome.runSeq}`,
      params: { workspaceId: p.workspaceId, campaignId: id, runSeq: outcome.runSeq, at: 0 },
    });
  } catch (err) {
    console.error("campaign run create failed", id, describeError(err));
    await client.pauseRunning(p.workspaceId, id, outcome.runSeq, null);
    throw new RelayError("could not resume");
  }
  await audit(env, p, "campaign.resume", id);
  return { runSeq: outcome.runSeq };
}

export async function cancelCampaign(env: Env, p: Principal, id: string): Promise<{ dropped: number }> {
  const campaign = await getCampaign(env, p, id);
  const outcome = await clientFor(env, p.workspaceId).cancelCampaign(p.workspaceId, id);
  await stopRun(env, id, campaign.runSeq);
  await audit(env, p, "campaign.cancel", id, { dropped: outcome.dropped });
  return outcome;
}

// The test goes only to the signed-in user's own address; the request names no recipient.
export async function testSendCampaign(env: Env, p: Principal, id: string): Promise<SendResult> {
  return testSendTo(env, p, id, await ownEmail(env, p));
}

/** For a connected app, which knows who is signed in to it and passes that person's address. */
export async function testSendCampaignTo(env: Env, p: KeyPrincipal, id: string, to: string): Promise<SendResult> {
  await getCampaign(env, p, id);
  return testSendTo(env, p, id, to);
}

async function testSendTo(env: Env, p: Principal, id: string, to: string): Promise<SendResult> {
  const profile = await getWorkspaceProfile(env, p.workspaceId);
  const result = await clientFor(env, p.workspaceId).testSendCampaign(p.workspaceId, id, to, profile.physicalAddress ?? null);
  await audit(env, p, "campaign.test", id);
  return result;
}
