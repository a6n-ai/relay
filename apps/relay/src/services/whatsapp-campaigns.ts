import { z } from "zod";
import type { CampaignRunParams } from "../core/campaign-run";
import { describeError } from "../core/log";
import { readDailyLimit } from "../core/whatsapp/connect";
import { uploadMedia } from "../core/whatsapp/meta";
import { clientFor } from "../do/client";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { ID_MAX } from "../shared/limits";
import { whatsappFileRule } from "../shared/whatsapp";
import type { WhatsAppCampaignInput } from "../shared/whatsapp-campaign";
import { audit, type Principal } from "./principal";
import { visibleNumbers } from "./whatsapp-inbox";
import { loadWhatsAppSender } from "./whatsapp-numbers";

// What Meta gives a new business. Used when Meta does not answer: sending less is safe, sending more is refused.
const LOWEST_LIMIT = 250;

export const whatsappAudienceSchema = z.object({ numberId: z.string().min(1).max(ID_MAX), segmentIds: z.array(z.string().min(1).max(ID_MAX)).max(50) });

/** Null when the number can no longer send. */
export async function whatsappDailyLimit(env: Env, workspaceId: string, numberId: string, fetchImpl: typeof fetch = fetch): Promise<number | null> {
  const sender = await loadWhatsAppSender(env, workspaceId, numberId);
  if (!sender) return null;
  const limit = (await readDailyLimit(sender, fetchImpl)) ?? LOWEST_LIMIT;
  // Infinity does not survive the trip to the Durable Object as JSON.
  return Math.min(limit, Number.MAX_SAFE_INTEGER);
}

async function ownNumber(env: Env, p: Principal, numberId: string) {
  const number = (await visibleNumbers(env, p)).find((n) => n.id === numberId);
  if (!number) throw new RelayError("not found");
  return number;
}

async function ownCampaign(env: Env, p: Principal, id: string) {
  const campaign = await clientFor(env, p.workspaceId).getWhatsAppCampaign(p.workspaceId, id);
  if (!campaign) throw new RelayError("not found");
  const number = await ownNumber(env, p, campaign.numberId);
  return { campaign, phone: number.phone };
}

// Answers are built field by field: one from the Durable Object carries a disposer, which cannot go to the browser.
export async function previewWhatsAppAudience(env: Env, p: Principal, input: z.infer<typeof whatsappAudienceSchema>) {
  const { appId } = await ownNumber(env, p, input.numberId);
  const { members, reachable, optedOut } = await clientFor(env, p.workspaceId).whatsappAudience(p.workspaceId, appId, input.segmentIds);
  return { members, reachable, optedOut };
}

export async function whatsappCampaignOptions(env: Env, p: Principal) {
  const numbers = (await visibleNumbers(env, p)).filter((n) => n.active);
  const stub = clientFor(env, p.workspaceId);
  const [segments, templates] = await Promise.all([
    Promise.all([...new Set(numbers.map((n) => n.appId))].map((appId) => stub.listSegments(p.workspaceId, appId))),
    stub.listWhatsAppTemplates(p.workspaceId, [...new Set(numbers.map((n) => n.accountId))]),
  ]);
  return {
    numbers: numbers.map(({ id, phone, appId, accountId }) => ({ id, phone, appId, accountId })),
    segments: segments.flat().map(({ id, name, appId }) => ({ id, name, appId })),
    templates: templates.map(({ id, accountId, name, language, category, status, reason, components }) => ({ id, accountId, name, language, category, status, reason, components })),
  };
}

export async function listCampaigns(env: Env, p: Principal, q: { numberId?: string; cursor?: string; appId?: string } = {}) {
  const numbers = await visibleNumbers(env, p);
  if (q.numberId && !numbers.some((n) => n.id === q.numberId)) throw new RelayError("not found");
  const { rows, nextCursor } = await clientFor(env, p.workspaceId).listWhatsAppCampaigns(
    p.workspaceId,
    q.numberId ? [q.numberId] : numbers.map((n) => n.id),
    q.cursor,
    q.appId,
  );
  return { campaigns: rows, nextCursor, numbers: numbers.map(({ id, phone, active, accountId }) => ({ id, phone, active, accountId })), loadedAt: Date.now() };
}

export async function getCampaign(env: Env, p: Principal, id: string) {
  const { campaign: c, phone } = await ownCampaign(env, p, id);
  const segments = await clientFor(env, p.workspaceId).listSegments(p.workspaceId, c.appId);
  return {
    id: c.id,
    name: c.name,
    numberId: c.numberId,
    phone,
    status: c.status,
    templateName: c.templateName,
    preview: c.preview,
    segmentIds: c.segmentIds,
    segmentNames: segments.filter((s) => c.segmentIds.includes(s.id)).map((s) => s.name),
    waiting: c.waiting,
    error: c.error,
    scheduledAt: c.scheduledAt,
    startedAt: c.startedAt,
    finishedAt: c.finishedAt,
    counts: c.counts,
    failures: c.failures,
  };
}

const createRun = (env: Env, params: CampaignRunParams) => env.CAMPAIGNS.create({ id: `${params.campaignId}-${params.runSeq}`, params: { ...params, channel: "whatsapp" } });

/** Keeps the header's file at Meta and returns its id there. */
export async function uploadCampaignFile(env: Env, p: Principal, numberId: string, request: Request, fetchImpl: typeof fetch = fetch): Promise<{ mediaId: string }> {
  const number = await ownNumber(env, p, numberId);
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const size = Number(request.headers.get("content-length"));
  const rule = whatsappFileRule(contentType);
  if (!rule || !["image", "video", "document"].includes(rule.kind)) throw new RelayError("whatsapp_file_type");
  if (!request.body || !Number.isSafeInteger(size) || size <= 0) throw new RelayError("invalid input");
  if (size > rule.max) throw new RelayError("whatsapp_file_too_large");
  const sender = await loadWhatsAppSender(env, p.workspaceId, number.id);
  if (!sender) throw new RelayError("whatsapp_number_not_found");
  const uploaded = await uploadMedia(sender, { body: request.body, size, contentType }, fetchImpl);
  if (uploaded.kind !== "uploaded") {
    console.error("whatsapp: campaign file refused", uploaded.error);
    throw new RelayError("whatsapp_file_type");
  }
  return { mediaId: uploaded.metaMediaId };
}

export async function createCampaign(env: Env, p: Principal, input: WhatsAppCampaignInput): Promise<{ id: string }> {
  const number = await ownNumber(env, p, input.numberId);
  if (!number.active) throw new RelayError("whatsapp_number_not_found");
  const { at: chosen, mediaId, ...rest } = input;
  const at = Math.max(chosen ?? 0, Date.now());
  const stub = clientFor(env, p.workspaceId);
  const { id } = await stub.createWhatsAppCampaign(p.workspaceId, {
    ...rest,
    appId: number.appId,
    accountId: number.accountId,
    metaMediaId: mediaId ?? null,
    at,
    createdBy: p.userId ?? "",
  });
  try {
    await createRun(env, { workspaceId: p.workspaceId, campaignId: id, runSeq: 1, at });
  } catch (err) {
    console.error("whatsapp: campaign run create failed", id, describeError(err));
    await stub.dropWhatsAppCampaign(p.workspaceId, id);
    throw new RelayError("could not schedule");
  }
  await audit(env, p, "whatsapp_campaign.create", id, { name: input.name });
  return { id };
}

export async function pauseCampaign(env: Env, p: Principal, id: string): Promise<void> {
  await ownCampaign(env, p, id);
  if (!(await clientFor(env, p.workspaceId).pauseWhatsAppCampaign(p.workspaceId, id))) throw new RelayError("whatsapp_campaign_state");
  await audit(env, p, "whatsapp_campaign.pause", id);
}

export async function resumeCampaign(env: Env, p: Principal, id: string): Promise<void> {
  await ownCampaign(env, p, id);
  const stub = clientFor(env, p.workspaceId);
  const runSeq = await stub.resumeWhatsAppCampaign(p.workspaceId, id);
  if (runSeq === null) throw new RelayError("whatsapp_campaign_state");
  try {
    await createRun(env, { workspaceId: p.workspaceId, campaignId: id, runSeq, at: 0 });
  } catch (err) {
    console.error("whatsapp: campaign run create failed", id, describeError(err));
    await stub.pauseWhatsAppRun(p.workspaceId, id, runSeq, null);
    throw new RelayError("could not resume");
  }
  await audit(env, p, "whatsapp_campaign.resume", id);
}

export async function cancelCampaign(env: Env, p: Principal, id: string): Promise<void> {
  await ownCampaign(env, p, id);
  if (!(await clientFor(env, p.workspaceId).cancelWhatsAppCampaign(p.workspaceId, id))) throw new RelayError("whatsapp_campaign_state");
  await audit(env, p, "whatsapp_campaign.cancel", id);
}
