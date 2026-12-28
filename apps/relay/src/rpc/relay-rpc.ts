import { fromOldNames, withOldNames } from "./old-names";
import { WorkerEntrypoint } from "cloudflare:workers";
import { z } from "zod";
import { resolveApiKey, withinRateLimit } from "../services/api-keys";
import type { KeyPrincipal } from "../services/principal";
import { logFailure } from "../core/log";
import { deleteAudienceHook, getAudienceHook, setAudienceHook } from "../services/audience-hook";
import {
  campaignFooter,
  campaignSenders,
  campaignStats,
  cancelCampaign,
  createCampaign,
  deleteCampaign,
  getCampaign,
  listCampaigns,
  pauseCampaign,
  resumeCampaign,
  scheduleCampaign,
  testSendCampaignTo,
  updateCampaign,
} from "../services/campaigns";
import { blockSummary, importBlocks, listBlocks, messagesByKeys, removeBlock, resubscribe, suppress, suppressionStatus } from "../services/lookups";
import type { BlockImportRow, BlockQuery } from "../shared/views";
import type { SuppressionReason } from "../shared/mail";
import {
  addMember,
  createSegment,
  deleteSegment,
  getSegment,
  importMembers,
  listSegments,
  listMembers,
  removeMember,
  replaceMembers,
  updateSegment,
} from "../services/segments";
import {
  getMessage,
  isSuppressed,
  sendMessage,
  sendTemplateMessage,
} from "../services/messages";
import { sendWhatsAppMessage, whatsappSendSchema } from "../services/whatsapp-messages";
import { emailSchema, memberInput, sendBody, templateSendSchema } from "../shared/schemas";
import { checkCampaign, openCampaignEditor, saveCampaignDraft, undoCampaignConversion } from "../services/campaign-editor";
import { openTemplateEditor } from "../services/template-editor";
import { uploadImage } from "../services/images";
import {
  createTemplate,
  deleteTemplate,
  getTemplate,
  listTemplates,
  templateOverrides,
  updateTemplate,
} from "../services/templates";
import { campaignCreateInput, campaignDraftInput, campaignPatch, segmentInput, segmentPatch, memberSearch, membersImportInput, membersReplaceInput, templateInput, templatePatch } from "../services/schemas";
import type { Env } from "../env";
import { RelayError, statusOf } from "../shared/errors";
import { STREAMS } from "../shared/mail";

// Module-level, not a method: WorkerEntrypoint exposes every method over RPC, private or not.
async function principalOf(env: Env, apiKey: string): Promise<KeyPrincipal> {
  const p = await resolveApiKey(env, apiKey);
  if (!p) throw new RelayError("unauthorized");
  if (!(await withinRateLimit(env, p.keyId))) throw new RelayError("rate limited");
  return p;
}

// Every scoped method runs through here: a RelayError reaches the caller as a plain Error with the same message.
async function withPrincipal<T>(env: Env, apiKey: string, call: (p: KeyPrincipal) => Promise<T>): Promise<T> {
  const p = await principalOf(env, apiKey);
  try {
    return await call(p);
  } catch (err) {
    logFailure(`rpc key=${p.keyId}`, statusOf(err) ?? 500, err);
    if (err instanceof RelayError) throw new Error(err.message);
    throw err;
  }
}

const streamName = z.enum(STREAMS);

export class RelayRpc extends WorkerEntrypoint<Env> {
  async send(apiKey: string, input: unknown) {
    return withPrincipal(this.env, apiKey, (p) => sendMessage(this.env, p, sendBody.parse(input)));
  }

  async sendTemplate(apiKey: string, input: unknown) {
    return withPrincipal(this.env, apiKey, (p) => sendTemplateMessage(this.env, p, templateSendSchema.parse(input)));
  }

  async sendWhatsApp(apiKey: string, input: unknown) {
    return withPrincipal(this.env, apiKey, (p) => sendWhatsAppMessage(this.env, p, whatsappSendSchema.parse(input)));
  }

  async getMessage(apiKey: string, id: string) {
    return withPrincipal(this.env, apiKey, (p) => getMessage(this.env, p, id));
  }

  async campaignFooter(apiKey: string) {
    return withPrincipal(this.env, apiKey, (p) => campaignFooter(this.env, p));
  }

  async campaignSenders(apiKey: string) {
    return withPrincipal(this.env, apiKey, (p) => campaignSenders(this.env, p));
  }

  async listSegments(apiKey: string) {
    return withPrincipal(this.env, apiKey, (p) => listSegments(this.env, p, p.appId));
  }

  // The old name, for the deployed Gharka. It goes with old-names.ts.
  async listLists(apiKey: string) {
    return this.listSegments(apiKey);
  }

  async createSegment(apiKey: string, input: unknown) {
    return withPrincipal(this.env, apiKey, (p) => createSegment(this.env, p, p.appId, segmentInput.parse(input)));
  }

  async updateSegment(apiKey: string, id: string, patch: unknown) {
    return withPrincipal(this.env, apiKey, (p) => updateSegment(this.env, p, id, segmentPatch.parse(patch)));
  }

  async deleteSegment(apiKey: string, id: string) {
    return withPrincipal(this.env, apiKey, (p) => deleteSegment(this.env, p, id));
  }

  async getSegment(apiKey: string, id: string) {
    return withPrincipal(this.env, apiKey, (p) => getSegment(this.env, p, id));
  }

  async listMembers(apiKey: string, segmentId: string, cursor?: string, q?: string) {
    return withPrincipal(this.env, apiKey, (p) => listMembers(this.env, p, segmentId, cursor, memberSearch.parse(q)));
  }

  async addMember(apiKey: string, segmentId: string, input: unknown) {
    return withPrincipal(this.env, apiKey, (p) => addMember(this.env, p, segmentId, memberInput.parse(input)));
  }

  async removeMember(apiKey: string, segmentId: string, memberId: string) {
    return withPrincipal(this.env, apiKey, (p) => removeMember(this.env, p, segmentId, memberId));
  }

  async replaceMembers(apiKey: string, segmentId: string, rows: unknown) {
    return withPrincipal(this.env, apiKey, (p) => replaceMembers(this.env, p, segmentId, membersReplaceInput.parse({ rows }).rows));
  }

  async importMembers(apiKey: string, segmentId: string, rows: unknown) {
    return withPrincipal(this.env, apiKey, (p) => importMembers(this.env, p, segmentId, membersImportInput.parse({ rows }).rows));
  }

  async listCampaigns(apiKey: string, cursor?: string, filter?: unknown) {
    return withPrincipal(this.env, apiKey, async (p) => {
      const page = await listCampaigns(this.env, p, p.appId, cursor, filter);
      return { ...page, rows: page.rows.map(withOldNames) };
    });
  }

  async getCampaign(apiKey: string, id: string) {
    return withPrincipal(this.env, apiKey, async (p) => withOldNames(await getCampaign(this.env, p, id)));
  }

  async createCampaign(apiKey: string, input: unknown) {
    return withPrincipal(this.env, apiKey, (p) => createCampaign(this.env, p, p.appId, campaignCreateInput.parse(fromOldNames(input))));
  }

  async updateCampaign(apiKey: string, id: string, patch: unknown) {
    return withPrincipal(this.env, apiKey, (p) => updateCampaign(this.env, p, id, campaignPatch.parse(fromOldNames(patch))));
  }

  async deleteCampaign(apiKey: string, id: string) {
    return withPrincipal(this.env, apiKey, (p) => deleteCampaign(this.env, p, id));
  }

  async scheduleCampaign(apiKey: string, id: string, at: number) {
    return withPrincipal(this.env, apiKey, (p) => scheduleCampaign(this.env, p, id, z.number().int().parse(at)));
  }

  async pauseCampaign(apiKey: string, id: string) {
    return withPrincipal(this.env, apiKey, (p) => pauseCampaign(this.env, p, id));
  }

  async resumeCampaign(apiKey: string, id: string) {
    return withPrincipal(this.env, apiKey, (p) => resumeCampaign(this.env, p, id));
  }

  async cancelCampaign(apiKey: string, id: string) {
    return withPrincipal(this.env, apiKey, (p) => cancelCampaign(this.env, p, id));
  }

  async openCampaignEditor(apiKey: string, id: string) {
    return withPrincipal(this.env, apiKey, async (p) => {
      const opened = await openCampaignEditor(this.env, p, id);
      return { ...opened, campaign: withOldNames(opened.campaign) };
    });
  }

  async saveCampaignDraft(apiKey: string, id: string, input: unknown) {
    return withPrincipal(this.env, apiKey, (p) => saveCampaignDraft(this.env, p, id, campaignDraftInput.parse(input)));
  }

  async undoCampaignConversion(apiKey: string, id: string, rev: number) {
    return withPrincipal(this.env, apiKey, (p) => undoCampaignConversion(this.env, p, id, campaignDraftInput.shape.rev.parse(rev)));
  }

  async checkCampaign(apiKey: string, id: string) {
    return withPrincipal(this.env, apiKey, (p) => checkCampaign(this.env, p, id));
  }

  async testCampaign(apiKey: string, id: string, to: string) {
    return withPrincipal(this.env, apiKey, (p) => testSendCampaignTo(this.env, p, id, emailSchema.parse(to)));
  }

  /** A template's email, to start a campaign from. */
  async templateEmail(apiKey: string, id: string) {
    return withPrincipal(this.env, apiKey, async (p) => (await openTemplateEditor(this.env, p, id)).value);
  }

  async uploadImage(apiKey: string, bytes: ArrayBuffer) {
    return withPrincipal(this.env, apiKey, (p) => uploadImage(this.env, p, new Blob([bytes])));
  }

  async campaignStats(apiKey: string, id: string) {
    return withPrincipal(this.env, apiKey, (p) => campaignStats(this.env, p, id));
  }

  async listTemplates(apiKey: string, cursor?: string) {
    return withPrincipal(this.env, apiKey, (p) => listTemplates(this.env, p, p.appId, cursor));
  }

  async getTemplate(apiKey: string, id: string) {
    return withPrincipal(this.env, apiKey, (p) => getTemplate(this.env, p, id));
  }

  async createTemplate(apiKey: string, input: unknown) {
    return withPrincipal(this.env, apiKey, (p) => createTemplate(this.env, p, p.appId, templateInput.parse(input)));
  }

  async updateTemplate(apiKey: string, id: string, patch: unknown) {
    return withPrincipal(this.env, apiKey, (p) => updateTemplate(this.env, p, id, templatePatch.parse(patch)));
  }

  async deleteTemplate(apiKey: string, id: string) {
    return withPrincipal(this.env, apiKey, (p) => deleteTemplate(this.env, p, id));
  }

  async templateOverrides(apiKey: string) {
    return withPrincipal(this.env, apiKey, (p) => templateOverrides(this.env, p));
  }

  async setAudienceHook(apiKey: string, input: unknown) {
    return withPrincipal(this.env, apiKey, (p) => setAudienceHook(this.env, p, p.appId, input));
  }

  async getAudienceHook(apiKey: string) {
    return withPrincipal(this.env, apiKey, (p) => getAudienceHook(this.env, p, p.appId));
  }

  async deleteAudienceHook(apiKey: string) {
    return withPrincipal(this.env, apiKey, (p) => deleteAudienceHook(this.env, p, p.appId));
  }

  async isSuppressed(apiKey: string, email: string, stream: string, from?: string) {
    return withPrincipal(this.env, apiKey, (p) => isSuppressed(this.env, p, email, streamName.parse(stream), from));
  }

  async messagesByKeys(apiKey: string, keys: unknown) {
    return withPrincipal(this.env, apiKey, (p) => messagesByKeys(this.env, p, keys));
  }

  async suppressionStatus(apiKey: string, emails: unknown, from?: unknown) {
    return withPrincipal(this.env, apiKey, (p) => suppressionStatus(this.env, p, emails, from));
  }

  async suppress(apiKey: string, input: unknown) {
    return withPrincipal(this.env, apiKey, (p) => suppress(this.env, p, input));
  }

  async listSuppressions(apiKey: string, query: BlockQuery) {
    return withPrincipal(this.env, apiKey, (p) => listBlocks(this.env, p, query));
  }

  async suppressionSummary(apiKey: string) {
    return withPrincipal(this.env, apiKey, (p) => blockSummary(this.env, p));
  }

  async removeSuppression(apiKey: string, input: { email: string; reason: SuppressionReason }) {
    return withPrincipal(this.env, apiKey, (p) => removeBlock(this.env, p, input));
  }

  async resubscribe(apiKey: string, input: { email: string; from: string }) {
    return withPrincipal(this.env, apiKey, (p) => resubscribe(this.env, p, input));
  }

  async importSuppressions(apiKey: string, rows: BlockImportRow[]) {
    return withPrincipal(this.env, apiKey, (p) => importBlocks(this.env, p, rows));
  }
}
