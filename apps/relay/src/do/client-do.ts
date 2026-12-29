import { fromBase64 } from "../core/crypto";
import { DurableObject } from "cloudflare:workers";
import { ownedBy, ownedRaw, r2Keys } from "../core/r2-keys";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql, type SQLWrapper } from "drizzle-orm";
import { drizzle, type DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import { brandDomain } from "../core/campaigns";
import { consentPolicy } from "../shared/countries";
import {
  HEALTH_CHECK_MS,
  HEALTH_CHECKED_KEY,
  HEALTH_NOTICE_KEY,
  HEALTH_OVERRIDE_KEY,
  HEALTH_OVERRIDE_MS,
  HEALTH_REVIEW_KEY,
  HEALTH_REVIEW_MS,
  HEALTH_WINDOW_MS,
  type HealthAlert,
  type HealthNotice,
  healthVerdict,
  holdReason,
  nextNotice,
  type PauseReason,
  type SendTotals,
  worstRates,
} from "../core/reputation";
import { withFooter } from "@relay/email/footer";
import type { EditorContent } from "@foundry/editor/content";
import type { EmailValue } from "@foundry/editor/protocol";
import { type CampaignEditState, campaignEditState, saveCampaignDraftRow, undoCampaignConversionRow } from "./campaign-drafts";
import { campaignProblems, type CampaignProblem } from "../shared/campaign-problems";
import { CHUNK_SIZE, ENQUEUE_BATCH } from "../core/campaign-run";
import { contactValues, fillUnsubscribe, hasMergeToken, MERGE_SAMPLES, renderMerge, type MergeData } from "../shared/merge";
import { sesSendRate } from "../core/send-rate";
import type { SesAttachment, SesSendRequest } from "../core/ses";
import { LIMITS_KEY, LIMITS_TTL_MS, loadWorkspaceLimits, SENDER_RETRY_MS, addressIds, sendingStop, type WorkspaceLimits } from "../core/limits";
import { resolvedSendSchema, type MemberInput, type ResolvedSendInput } from "../shared/schemas";
import type { SesEventJob } from "../core/ses-events";
import type { SendOutcome } from "../core/whatsapp/meta";
import type { WhatsAppEvent } from "../core/whatsapp/events";
import type { LiveTopic } from "../shared/live";
import {
  cancelWhatsAppCampaign,
  createWhatsAppCampaign,
  dropWhatsAppCampaign,
  getWhatsAppCampaign,
  listWhatsAppCampaigns,
  moveWhatsAppCursor,
  type NewWhatsAppCampaign,
  nextWhatsAppBatch,
  pauseWhatsAppCampaign,
  resumeWhatsAppCampaign,
  startWhatsAppRun,
  whatsappAudience,
} from "./whatsapp-campaigns";
import { applyEvent, type WhatsAppNumberRef } from "./whatsapp-inbound";
import { contactChats, linkCustomers, findPeople } from "./whatsapp-people";
import { addPastMailContacts, contactMail, ensureMailContact, pastMailLeft } from "./mail-people";
import {
  addNote, addUpload, dropUpload, expireUploads, findConversation, findMedia, listConversations, markRead, pendingMedia, readConversation, settleMedia,
  updateConversation,
} from "./whatsapp-inbox";
import { whatsappPayload } from "./whatsapp-notify";
import { whatsappNumberPhone } from "../services/whatsapp-numbers";
import { dropTemplate, listTemplates, replaceTemplates, saveTemplate } from "./whatsapp-template";
import type { StoredTemplate } from "../core/whatsapp/templates";
import { acceptMessage, block, claimNext, dropUnqueued, recordOutcome, unblock, type WhatsAppAccept, type WhatsAppClaim } from "./whatsapp";
import { listUnsubscribeHeaders, unsubscribeToken, unsubscribeUrl } from "../core/unsubscribe";
import { recordDoState } from "../core/workspace-profile";
import { utcDay } from "../core/usage";
import { decryptSecret, encryptSecret, newWebhookSecret, signBody } from "../core/webhook-crypto";
import { webhookBody, webhookHeaders } from "../core/mailbox-received";
import { deleteFailureRows, deleteHistoryRows, detachDomainSenders, domainUsage, failureBatch, historyBatch, rawKeyInUse } from "./domain-cleanup";
import { type WebhookClaim, type WebhookOutcome } from "../core/webhook-retry";
import { isPublicWebhookUrl, type WebhookInput, type WebhookPatch, type WebhookView } from "../core/webhooks";
import type { Env } from "../env";
import type { InboundJob } from "../core/jobs";
import { newId } from "../shared/ids";
import { readReplyContext, type ReplyContext, attachmentViews, getInboundFailureRow, listDeliveryRows, listInboundFailureRows, listMessageRows, listSuppressionRows, listThreadRows, markThreadReadRow, markThreadUnreadRow, unreadCounts, messagesByKeyRows, readThreadDetail, type MessageByKey, type FailureView, type SuppressionView, type ThreadDetailRaw, type ThreadQuery, type ThreadRow, messageBody, readMessageDetail, readMessageFile, type MessageAccess, type MessageBody, type MessageFile, type MessageDetail, type MessageQuery, type MessageSummary } from "./console-reads";
import { backfillThreads } from "./threads";
import { contactDetailRow, type ContactInput, type ContactQuery, createContactRow, listContactRows, updateContactRow } from "./contacts";
import type { ContactChatView, ContactMailView } from "../shared/views";
import { deleteContactMail, deleteContactRow, stopContact } from "./contact-delete";
import { rebuildThreadSummaries, refreshThreadSummary } from "./thread-summary";
import { storeInbound, writeInboundFailure, type InboundDeps, type InboundResult } from "./inbound";
import * as schema from "./client-schema";
import { blockSummaryRows, listBlockRows } from "./blocks";
import type { PageKind, PageSummary } from "../shared/pages";
import type { PreferenceChange, PreferenceView, TopicInput, TopicPatch, TopicView } from "../shared/topics";
import { listPageRows, type PageState, pageState, publishedPageOf, publishPageRow, resetPageRow, savePageRow } from "./pages";
import { createTopicRow, deleteTopicRow, getTopicRow, listTopicRows, preferencesOf, savePreferences, topicRefuses, undoPreferences, updateTopicRow } from "./topics";
import { senderUses } from "./sender-uses";
import { appHistory, deleteAppData, type AppHistory } from "./app-history";
import { describeError } from "../core/log";
import { bumpCampaign, campaignStatsRow, statsOf, archiveCampaignRow, createCampaignRow, deleteCampaignRow, getCampaignRow, listCampaignRows, listSentCampaignRows, previewAudienceRows, recipientQuery, consentParams, updateCampaignRow, type CampaignListFilter, type CampaignPatch, type CampaignSummary } from "./campaigns";
import { CLIENT_MIGRATIONS, migrate } from "./migrations";
import { addMemberRow, createSegmentRow, deleteSegmentRow, listSegmentRows, listMemberRows, segmentRow, exportMemberRows, IMPORT_CHUNK, importMemberRow, removeMemberRow, moveConsentForward, removeOtherMembers, updateSegmentRow, type ImportResult, type SegmentInput } from "./segments";
import { maskEmails } from "../core/mask-emails";
import { savedReplyTo } from "./reply-to";
import { createTemplateRow, deleteTemplateRow, getTemplateRow, listTemplateRows, templateOverrideRows, updateTemplateRow, type TemplateInput, type RenderedTemplate, type TemplateOverride } from "./templates";
import {
  getVersionRow,
  listVersionRows,
  publishDraftRow,
  saveDraftRow,
  saveVersionRow,
  templateEditState,
  type EmailDraft,
  type PublishResult,
  type RenderedDraft,
  type TemplateEditState,
  type TemplateVersion,
  type TemplateVersionSummary,
  type VersionReason,
} from "./template-drafts";
import { deleteWebhookRow, failDeliveryRow, listWebhookRows, toWebhookView, updateWebhookRow, type WebhookRow } from "./webhooks";
import {
  audienceCallFor,
  audienceHookView,
  deleteAudienceHookRow,
  encodeHookCursor,
  parseHookCursor,
  setAudienceHookRow,
  type AudienceHookInput,
  type AudienceHookView,
} from "./audience-hook";
import type { MessageView, ReplyExtra, SendResult } from "./types";
import type { AudiencePage, HookCall } from "../core/audience-protocol";
import { createAutomationRow, deleteAutomationRow, earliestDue, enrolAutomations, listAutomationRows, nextAutomationAlarm, runDueAutomationRows, setAutomationEnabledRow, updateAutomationRow, type AutomationInput, type AutomationPatch } from "./automations";
import { RelayError, codeOf, fail } from "../shared/errors";
import { type DeliveryView, type CampaignStats, type AudiencePreview, type CampaignView, type SegmentView, type ContactDetailView, type MemberView, type TemplateView, type AutomationView, type BlockSummary, type BlockImportRow } from "../shared/views";
import { MESSAGE_BOUNCED, MESSAGE_COMPLAINED, WHATSAPP_RECEIVED, WHATSAPP_STATUS, type Stream, type SuppressionReason } from "../shared/mail";
import { bouncesByDomain, listBounceRows } from "./bounces";
import type { BounceView, DomainBounces } from "../shared/bounces";
import { DAY_MS, WEBHOOK_ATTEMPTS_DEFAULT, webhookRetryDelaySeconds } from "../shared/limits";

// failed: indexes into the input whose transaction threw. They rolled back alone and must be retried.
type SesEventResult = {
  applied: number;
  ignored: number;
  failed: number[];
  usage: { day: string; delivered: number; bounced: number; sent?: number }[];
  // Set when the workspace's sending health got worse; the caller tells people.
  alert?: HealthAlert;
};

type SendClaim =
  | { kind: "skip"; reason: "missing" | "sent" | "failed" | "suppressed" }
  | { kind: "busy"; retryInSeconds: number }
  | { kind: "send"; attempt: number; request: SesSendRequest };

const CLAIM_LEASE_MS = 60_000;
const SWEEP_INTERVAL_MS = 600_000;
// A campaign stopped by the daily limit carries on once the next UTC day has begun; the minute is slack for clock skew.
const DAILY_RESUME_SLACK_MS = 60_000;
const utcDayStart = (now: number): number => now - (now % DAY_MS);
// Longer than the largest message retry backoff, so a row still waiting on a retry is never re-sent.
const STALE_MS = 1_200_000;
const EXPIRE_MS = DAY_MS;
const ATTACHMENT_TTL_MS = 7 * DAY_MS;
const SWEEP_BATCH = 500;
const SWEEP_CHUNK = 100;

// Lookup order for one address: the strongest reason comes first.
const reasonRank = (column: SQLWrapper) =>
  sql`CASE ${column} WHEN 'complaint' THEN 4 WHEN 'bounce' THEN 3 WHEN 'unsubscribe' THEN 2 ELSE 1 END`;

// The one pre-send check: a row that is gone, already settled or leased by another job never reaches a send.
// Stored bare, sent in angle brackets: the headers a mail client threads by.
function replyHeaders(row: { inReplyTo: string | null; rfcReferences: string | null }): { name: string; value: string }[] {
  const bracket = (ids: string) => ids.split(/\s+/).filter(Boolean).map((id) => `<${id}>`).join(" ");
  return [
    ...(row.inReplyTo ? [{ name: "In-Reply-To", value: bracket(row.inReplyTo) }] : []),
    ...(row.rfcReferences ? [{ name: "References", value: bracket(row.rfcReferences) }] : []),
  ];
}

function claimGate<R extends { status: string; sesMessageId: string | null; claimedUntil: number | null }>(row: R | undefined, now: number): { gate: SendClaim } | { row: R } {
  if (!row) return { gate: { kind: "skip", reason: "missing" } };
  if (row.status !== "queued" || row.sesMessageId) {
    return { gate: { kind: "skip", reason: row.status === "queued" ? "sent" : (row.status as "sent" | "failed" | "suppressed") } };
  }
  if (row.claimedUntil != null && row.claimedUntil > now) return { gate: { kind: "busy", retryInSeconds: Math.ceil((row.claimedUntil - now) / 1000) } };
  return { row };
}

const suppressionKey = (email: string, reason: SuppressionReason) => and(eq(schema.suppression.email, email), eq(schema.suppression.reason, reason));

type Totals = SendTotals;
type EventNotice = { event: string; webhookIds: string[]; appId: string; payloadKey: string };

type WhatsAppSendResult = { messageId: string; conversationId: string; status: "queued"; duplicate: boolean };

const CAMPAIGN_SIGNAL_MS = 1_000;
// Below the 80 a second Meta allows a number, so replies still get through.
const WHATSAPP_PER_SECOND = 50;

export class ClientDO extends DurableObject<Env> {
  private campaignSignal: ReturnType<typeof setTimeout> | undefined;
  private whatsappSignal: { timer: ReturnType<typeof setTimeout>; again: boolean } | undefined;
  readonly db: DrizzleSqliteDODatabase<typeof schema>;
  // Public so tests can force the failure path; a failed migration must never serve data.
  migrateError: Error | undefined;
  // Same-key sends share one in-flight promise, so a second caller never sees a row that is about to be rolled back.
  private readonly inFlight = new Map<string, Promise<SendResult>>();
  private readonly whatsappInFlight = new Map<string, Promise<WhatsAppSendResult>>();
  // shortcut: in memory, so an evicted DO forgets it and a run gets one more sender retry; persist on the run row if that matters.
  private readonly senderRetried = new Set<string>();
  private readonly unknownFailures = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.db = drizzle(ctx.storage, { schema });
    // Answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    ctx.blockConcurrencyWhile(async () => {
      try {
        migrate(ctx.storage);
      } catch (err) {
        this.migrateError = err instanceof Error ? err : new Error(String(err));
      }
    });
  }

  // Open pages, one kind each. The route has checked the user; sockets stay open while the object sleeps.
  async fetch(request: Request): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [new URL(request.url).pathname.slice(1)]);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(): void {}

  // Says only what kind of thing changed: each page then loads what its user may see.
  private changed(what: LiveTopic, pages: LiveTopic[] = [what]): void {
    for (const socket of pages.flatMap((page) => this.ctx.getWebSockets(page))) {
      try {
        socket.send(what);
      } catch {
        // Closing. The page connects again and reloads.
      }
    }
  }

  // At once, then at most once a second: a campaign changes many messages a second.
  private whatsappChanged(): void {
    if (this.whatsappSignal) {
      this.whatsappSignal.again = true;
      return;
    }
    this.changed("whatsapp");
    const timer = setTimeout(() => {
      const again = this.whatsappSignal?.again;
      this.whatsappSignal = undefined;
      if (again) this.whatsappChanged();
    }, CAMPAIGN_SIGNAL_MS);
    this.whatsappSignal = { timer, again: false };
  }

  // Most messages are campaign or app mail that no mailbox lists, so only a message of a listed conversation counts.
  private mailChanged(messageIds: string[]): void {
    if (messageIds.length === 0 || this.ctx.getWebSockets("mail").length === 0) return;
    const listed = this.ctx.storage.sql
      .exec(
        "SELECT 1 FROM thread_summary WHERE thread_id IN (SELECT thread_id FROM message WHERE id IN (SELECT value FROM json_each(?))) LIMIT 1",
        JSON.stringify(messageIds),
      )
      .toArray();
    if (listed.length > 0) this.changed("mail");
  }

  // A sending campaign changes many times a second; open pages hear of it once a second. Mail lists campaigns too.
  private campaignsChanged(): void {
    this.campaignSignal ??= setTimeout(() => {
      this.campaignSignal = undefined;
      this.changed("campaigns", ["campaigns", "mail"]);
    }, CAMPAIGN_SIGNAL_MS);
  }

  private bump(campaignId: string | null, delta: Parameters<typeof bumpCampaign>[2]): void {
    bumpCampaign(this.ctx.storage.sql, campaignId, delta);
    if (campaignId) this.campaignsChanged();
  }

  async ping(workspaceId: string): Promise<{ version: number }> {
    await this.ready(workspaceId);
    return { version: CLIENT_MIGRATIONS.length };
  }

  async replyContext(workspaceId: string, threadId: string, access: MessageAccess): Promise<ReplyContext | null> {
    await this.ready(workspaceId);
    return readReplyContext(this.db, threadId, access);
  }

  async send(workspaceId: string, input: ResolvedSendInput, reply?: ReplyExtra): Promise<SendResult> {
    await this.ready(workspaceId);
    const data = resolvedSendSchema.parse(input);
    if (!data.idempotencyKey) return this.create(workspaceId, data, reply);

    const key = `${data.appId}:${data.idempotencyKey}`;
    // No await between this check and the set, so a same-key caller always finds the entry.
    const pending = this.inFlight.get(key);
    if (pending) return { ...(await pending), duplicate: true };
    const existing = this.findByKey(data.appId, data.idempotencyKey);
    if (existing) return existing;

    const created = this.create(workspaceId, data, reply).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, created);
    return created;
  }

  async sendWhatsApp(workspaceId: string, input: WhatsAppAccept): Promise<WhatsAppSendResult> {
    await this.ready(workspaceId);
    if (!input.idempotencyKey) return this.acceptWhatsApp(workspaceId, input);
    const key = JSON.stringify([input.appId, input.idempotencyKey]);
    const pending = this.whatsappInFlight.get(key);
    if (pending) return { ...(await pending), duplicate: true };
    const run = this.acceptWhatsApp(workspaceId, input).finally(() => this.whatsappInFlight.delete(key));
    this.whatsappInFlight.set(key, run);
    return run;
  }

  private async acceptWhatsApp(workspaceId: string, input: WhatsAppAccept): Promise<WhatsAppSendResult> {
    const stopped = sendingStop(await this.limitsOrThrow(workspaceId));
    if (stopped) throw new RelayError(stopped);
    const accepted = acceptMessage(this.db, input, this.optoutKey(), Date.now());
    const { messageId, conversationId, duplicate } = accepted;
    if (duplicate) return { messageId, conversationId, status: "queued", duplicate };
    this.linkWhatsAppCustomers();
    try {
      await this.env.WHATSAPP_SEND.send({ workspaceId, numberId: input.numberId, conversationId });
    } catch (err) {
      if (dropUnqueued(this.db, accepted)) throw new RelayError("queue_failed", undefined, undefined, { cause: err });
    }
    this.whatsappChanged();
    return { messageId, conversationId, status: "queued", duplicate };
  }

  async whatsappAudience(workspaceId: string, appId: string, segmentIds: string[]) {
    await this.ready(workspaceId);
    return whatsappAudience(this.db, this.ctx.storage.sql, appId, segmentIds, this.optoutKey());
  }

  async createWhatsAppCampaign(workspaceId: string, input: NewWhatsAppCampaign): Promise<{ id: string }> {
    await this.ready(workspaceId);
    const stopped = sendingStop(await this.limitsOrThrow(workspaceId));
    if (stopped) throw new RelayError(stopped);
    const created = createWhatsAppCampaign(this.db, this.ctx.storage.sql, input, Date.now());
    this.whatsappChanged();
    return created;
  }

  async dropWhatsAppCampaign(workspaceId: string, id: string): Promise<void> {
    await this.ready(workspaceId);
    dropWhatsAppCampaign(this.ctx.storage.sql, id);
    this.whatsappChanged();
  }

  async listWhatsAppCampaigns(workspaceId: string, numberIds: string[], cursor?: string, appId?: string) {
    await this.ready(workspaceId);
    return listWhatsAppCampaigns(this.ctx.storage.sql, numberIds, cursor, appId);
  }

  async getWhatsAppCampaign(workspaceId: string, id: string) {
    await this.ready(workspaceId);
    return getWhatsAppCampaign(this.ctx.storage.sql, id);
  }

  /** The number to send from, or null when this run is out of date. */
  async startWhatsAppCampaign(workspaceId: string, id: string, runSeq: number): Promise<string | null> {
    await this.ready(workspaceId);
    const live = startWhatsAppRun(this.ctx.storage.sql, id, runSeq, Date.now());
    this.whatsappChanged();
    return live ? (getWhatsAppCampaign(this.ctx.storage.sql, id)?.numberId ?? null) : null;
  }

  // `dailyLimit` is null when the number can no longer send.
  async whatsappCampaignStep(
    workspaceId: string,
    id: string,
    runSeq: number,
    dailyLimit: number | null,
  ): Promise<{ state: "done" | "stopped" | "limit" | "more"; paceMs: number }> {
    await this.ready(workspaceId);
    const sql = this.ctx.storage.sql;
    const problem = sendingStop(await this.limitsOrThrow(workspaceId)) ?? (dailyLimit === null ? "whatsapp_number_not_found" : null);
    if (problem || dailyLimit === null) {
      pauseWhatsAppCampaign(sql, id, problem, Date.now(), runSeq);
      this.whatsappChanged();
      return { state: "stopped", paceMs: 0 };
    }
    let queued = 0;
    let state: "done" | "stopped" | "limit" | "more" = "more";
    for (let i = 0; i < 5 && state === "more"; i++) {
      const batch = this.ctx.storage.transactionSync(() => nextWhatsAppBatch(this.db, sql, id, runSeq, dailyLimit, this.optoutKey(), Date.now()));
      state = batch.state;
      if (batch.state !== "more") break;
      const { numberId, conversationIds } = batch;
      if (conversationIds.length > 0) await this.env.WHATSAPP_SEND.sendBatch(conversationIds.map((conversationId) => ({ body: { workspaceId, numberId, conversationId } })));
      moveWhatsAppCursor(sql, id, runSeq, batch.cursor);
      queued += conversationIds.length;
    }
    this.linkWhatsAppCustomers();
    this.whatsappChanged();
    return { state, paceMs: Math.max(1, Math.ceil(queued / WHATSAPP_PER_SECOND)) * 1000 };
  }

  async pauseWhatsAppCampaign(workspaceId: string, id: string): Promise<boolean> {
    await this.ready(workspaceId);
    const paused = pauseWhatsAppCampaign(this.ctx.storage.sql, id, null, Date.now());
    this.whatsappChanged();
    return paused;
  }

  // A stale run pauses nothing, so its step does not retry.
  async pauseWhatsAppRun(workspaceId: string, id: string, runSeq: number, error: string | null): Promise<void> {
    await this.ready(workspaceId);
    pauseWhatsAppCampaign(this.ctx.storage.sql, id, error, Date.now(), runSeq);
    this.whatsappChanged();
  }

  async resumeWhatsAppCampaign(workspaceId: string, id: string): Promise<number | null> {
    await this.ready(workspaceId);
    const stopped = sendingStop(await this.limitsOrThrow(workspaceId));
    if (stopped) throw new RelayError(stopped);
    const runSeq = resumeWhatsAppCampaign(this.ctx.storage.sql, id, Date.now());
    this.whatsappChanged();
    return runSeq;
  }

  async cancelWhatsAppCampaign(workspaceId: string, id: string): Promise<boolean> {
    await this.ready(workspaceId);
    const cancelled = this.ctx.storage.transactionSync(() => cancelWhatsAppCampaign(this.ctx.storage.sql, id, Date.now()));
    this.whatsappChanged();
    return cancelled;
  }

  // Not the token key: replacing that key must never forget who said STOP.
  private optoutKey(): string {
    if (!this.env.UNSUBSCRIBE_SECRET) throw new RelayError("whatsapp key not configured");
    return this.env.UNSUBSCRIBE_SECRET;
  }

  // A failed link must not lose or repeat a message. The row stays unlinked, so the next message tries again.
  private linkWhatsAppCustomers(): void {
    try {
      this.ctx.storage.transactionSync(() => linkCustomers(this.ctx.storage.sql, Date.now()));
    } catch (err) {
      console.error("ClientDO: linking WhatsApp customers failed", describeError(err));
    }
  }

  // Safe to repeat: every event is recognised by Meta's message ID.
  async applyWhatsAppEvents(workspaceId: string, number: WhatsAppNumberRef, events: WhatsAppEvent[]): Promise<void> {
    await this.ready(workspaceId);
    const key = this.optoutKey();
    const started = Date.now();
    const waiting = new Map<string, string>();
    for (const event of events) {
      for (const w of applyEvent(this.db, number, event, key, Date.now())) waiting.set(w.conversationId, w.numberId);
    }
    this.linkWhatsAppCustomers();
    this.whatsappChanged();
    await this.enqueueWhatsAppDeliveries(workspaceId, started);
    for (const [conversationId, numberId] of waiting) await this.env.WHATSAPP_SEND.send({ workspaceId, numberId, conversationId });
    // Found by status, so a repeated event queues a file again only while it is still missing.
    for (const messageId of pendingMedia(this.db, number.numberId, events.map((e) => e.metaMessageId))) {
      await this.env.WHATSAPP_EVENTS.send({ kind: "media", workspaceId, messageId });
    }
  }

  async claimWhatsApp(workspaceId: string, conversationId: string, hasSender: boolean): Promise<WhatsAppClaim> {
    await this.ready(workspaceId);
    const stopped = sendingStop(await this.limitsOrThrow(workspaceId));
    const refusal = stopped ?? (hasSender ? null : "whatsapp_number_not_found");
    const now = Date.now();
    const claim = claimNext(this.db, conversationId, refusal, this.optoutKey(), now);
    // It may have failed messages that could no longer go out.
    this.whatsappChanged();
    await this.enqueueWhatsAppDeliveries(workspaceId, now);
    return claim;
  }

  async recordWhatsApp(workspaceId: string, messageId: string, attempt: number, outcome: SendOutcome): Promise<{ retryInSeconds: number | null }> {
    await this.ready(workspaceId);
    const now = Date.now();
    const result = recordOutcome(this.db, messageId, attempt, outcome, now);
    this.whatsappChanged();
    await this.enqueueWhatsAppDeliveries(workspaceId, now);
    return result;
  }

  // The rows are committed; a failed enqueue is picked up by the sweep, as for inbound mail.
  private async enqueueWhatsAppDeliveries(workspaceId: string, since: number): Promise<void> {
    const { id, event, status, attempts, createdAt } = schema.webhookDelivery;
    const ids = this.db
      .select({ id })
      .from(schema.webhookDelivery)
      .where(and(eq(status, "pending"), gte(createdAt, since), eq(attempts, 0), inArray(event, [WHATSAPP_RECEIVED, WHATSAPP_STATUS])))
      .all()
      .map((r) => r.id);
    if (ids.length === 0) return;
    try {
      if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + SWEEP_INTERVAL_MS);
      for (let i = 0; i < ids.length; i += 100) {
        await this.env.WEBHOOKS.sendBatch(ids.slice(i, i + 100).map((deliveryId) => ({ body: { workspaceId, deliveryId } })));
      }
    } catch (err) {
      // Not thrown: a claimed message must still go to Meta.
      console.error("ClientDO: WhatsApp webhook enqueue failed", ids.length, describeError(err));
    }
  }

  private async deliveryPayload(row: typeof schema.webhookDelivery.$inferSelect): Promise<string | null> {
    if (row.event !== WHATSAPP_RECEIVED && row.event !== WHATSAPP_STATUS) return (await this.env.MAIL.get(row.payloadKey))?.text() ?? null;
    const built = whatsappPayload(this.db, row);
    return built && JSON.stringify({ number: await whatsappNumberPhone(this.env, built.numberId), ...built.data });
  }

  // The inbox. services/whatsapp-inbox.ts checks who may see the number before each of these.
  async listWhatsApp(workspaceId: string, q: Parameters<typeof listConversations>[1]) {
    await this.ready(workspaceId);
    return listConversations(this.db, q);
  }

  async findWhatsAppPeople(workspaceId: string, q: string) {
    await this.ready(workspaceId);
    return findPeople(this.db, this.ctx.storage.sql, this.optoutKey(), q);
  }

  async findWhatsApp(workspaceId: string, conversationId: string) {
    await this.ready(workspaceId);
    return findConversation(this.db, conversationId);
  }

  async readWhatsApp(workspaceId: string, conversationId: string) {
    await this.ready(workspaceId);
    return readConversation(this.db, conversationId, this.optoutKey());
  }

  async setWhatsAppBlocked(workspaceId: string, conversationId: string, blocked: boolean): Promise<void> {
    await this.ready(workspaceId);
    const found = findConversation(this.db, conversationId);
    if (!found) throw new RelayError("not found");
    const customer = { phone: found.customer.phone, bsuid: found.bsuid };
    if (blocked) block(this.db, this.optoutKey(), customer, "team", Date.now());
    else unblock(this.db, this.optoutKey(), customer);
    this.whatsappChanged();
  }

  async listWhatsAppTemplates(workspaceId: string, accountIds: string[]) {
    await this.ready(workspaceId);
    return listTemplates(this.db, accountIds);
  }

  async replaceWhatsAppTemplates(workspaceId: string, accountId: string, list: StoredTemplate[], startedAt: number): Promise<void> {
    await this.ready(workspaceId);
    replaceTemplates(this.db, accountId, list, startedAt);
  }

  async saveWhatsAppTemplate(workspaceId: string, accountId: string, template: StoredTemplate): Promise<void> {
    await this.ready(workspaceId);
    saveTemplate(this.db, accountId, template, Date.now());
  }

  async dropWhatsAppTemplate(workspaceId: string, id: string): Promise<void> {
    await this.ready(workspaceId);
    dropTemplate(this.db, id);
  }

  async addWhatsAppUpload(workspaceId: string, upload: Parameters<typeof addUpload>[1]): Promise<void> {
    await this.ready(workspaceId);
    const stopped = sendingStop(await this.limitsOrThrow(workspaceId));
    if (stopped) throw new RelayError(stopped);
    addUpload(this.db, upload, Date.now());
  }

  async dropWhatsAppUpload(workspaceId: string, id: string): Promise<void> {
    await this.ready(workspaceId);
    dropUpload(this.db, id);
  }

  async findWhatsAppMedia(workspaceId: string, messageId: string) {
    await this.ready(workspaceId);
    return findMedia(this.db, messageId);
  }

  async settleWhatsAppMedia(workspaceId: string, messageId: string, stored: { key: string; size: number } | null): Promise<void> {
    await this.ready(workspaceId);
    settleMedia(this.db, messageId, stored, Date.now());
    this.whatsappChanged();
  }

  async updateWhatsApp(workspaceId: string, conversationId: string, set: Parameters<typeof updateConversation>[2]): Promise<void> {
    await this.ready(workspaceId);
    updateConversation(this.db, conversationId, set, Date.now());
    this.whatsappChanged();
  }

  async noteWhatsApp(workspaceId: string, conversationId: string, userId: string, body: string): Promise<string> {
    await this.ready(workspaceId);
    const noteId = addNote(this.db, conversationId, userId, body, Date.now());
    this.whatsappChanged();
    return noteId;
  }

  async markWhatsAppRead(workspaceId: string, conversationId: string, userId: string, readTo: number | null): Promise<void> {
    await this.ready(workspaceId);
    markRead(this.db, conversationId, userId, readTo);
  }

  private async create(workspaceId: string, data: ResolvedSendInput, reply?: ReplyExtra): Promise<SendResult> {
    const limits = await this.limitsOrThrow(workspaceId, { forSender: data.from });
    const stopped = sendingStop(limits);
    if (stopped) throw new RelayError(stopped);
    const sender = limits.senders[data.from];
    // An address belongs to one app: another app's key in the same workspace may not send from it.
    if (!sender || sender.appId !== data.appId) throw new RelayError("sender_not_verified");
    // Transactional and tracked mail keeps flowing: a hold must not stop sign-in codes or receipts.
    const held = data.stream === "marketing" ? this.healthBlock(null) : null;
    if (held) throw new RelayError(held);
    const id = newId("msg");
    const preSuppressed = this.suppressed(data.to, data.stream, data.from, data.topicId);
    // shortcut: an R2 object orphaned by a crash between the put and the insert is never swept, add a sweeper when storage cost shows up.
    const htmlKey = preSuppressed ? null : r2Keys.msgHtml(workspaceId, id);
    if (htmlKey) await this.env.MAIL.put(htmlKey, data.html);
    // Stored with the message, not in D1: a 5 MB file would not fit a SQLite row.
    const files = preSuppressed
      ? []
      : (data.attachments ?? []).map((a, position) => ({
          position,
          filename: a.filename,
          contentType: a.contentType,
          r2Key: r2Keys.attachment(workspaceId, id, position, a.filename),
          bytes: fromBase64(a.content),
        }));
    for (const f of files) await this.env.MAIL.put(f.r2Key, f.bytes, { httpMetadata: { contentType: f.contentType } });
    const fileKeys = files.map((f) => f.r2Key);
    const now = Date.now();
    // Set before the insert: a crash between insert and enqueue must still leave an alarm to sweep the row.
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(now + SWEEP_INTERVAL_MS);
    let suppressed = preSuppressed;
    try {
      this.ctx.storage.transactionSync(() => {
        // Counted in the same synchronous transaction as the insert, so concurrent sends cannot both take the last slot.
        if (limits.monthlyQuota > 0 && this.monthUsed(now) >= limits.monthlyQuota) throw new RelayError("quota_exceeded");
        if ((limits.dailyQuota ?? 0) > 0 && this.dayUsed(now) >= (limits.dailyQuota ?? 0)) throw new RelayError("daily_limit");
        // Re-checked here: an unsubscribe can land during the R2 put above.
        suppressed = this.suppressed(data.to, data.stream, data.from, data.topicId);
        this.db
          .insert(schema.message)
          .values({
            id,
            appId: data.appId,
            direction: "out",
            stream: data.stream,
            status: suppressed ? "suppressed" : "queued",
            idempotencyKey: data.idempotencyKey ?? null,
            event: data.event ?? null,
            campaignId: data.campaignId ?? null,
            topicId: data.topicId ?? null,
            fromEmail: data.from,
            fromName: data.fromName ?? sender.name,
            replyTo: data.replyTo ?? sender.replyTo ?? null,
            sesRegion: sender.sesRegion,
            toEmail: data.to,
            subject: data.subject,
            text: data.text,
            htmlKey: suppressed ? null : htmlKey,
            threadId: reply?.threadId ?? newId("thr"),
            ...(reply
              ? { writtenBy: reply.writtenBy, addressId: reply.addressId, inReplyTo: reply.inReplyTo, rfcReferences: reply.rfcReferences }
              : {}),
            createdAt: now,
            updatedAt: now,
          })
          .run();
        if (reply) {
          this.db.insert(schema.messageMailbox).values({ messageId: id, addressId: reply.addressId, createdAt: now }).onConflictDoNothing().run();
          refreshThreadSummary(this.ctx.storage.sql, [reply.threadId]);
          this.ctx.storage.sql.exec(
            `INSERT INTO thread_read (thread_id, user_id, read_at) VALUES (?, ?, ?)
             ON CONFLICT (thread_id, user_id) DO UPDATE SET read_at = max(thread_read.read_at, excluded.read_at)`,
            reply.threadId,
            reply.writtenBy,
            now,
          );
        }
        if (files.length && !suppressed) {
          this.db
            .insert(schema.attachment)
            .values(files.map((f) => ({ messageId: id, appId: data.appId, position: f.position, filename: f.filename, contentType: f.contentType, sizeBytes: f.bytes.byteLength, r2Key: f.r2Key, createdAt: now })))
            .run();
        }
      });
    } catch (err) {
      await this.dropObjects([htmlKey, ...fileKeys]);
      throw err;
    }
    if (suppressed) {
      await this.dropObjects([htmlKey, ...fileKeys]);
      if (reply) this.changed("mail");
      return { messageId: id, status: "suppressed", duplicate: false };
    }
    try {
      await this.env.SEND.send({ workspaceId, messageId: id });
    } catch (err) {
      // Keep no row: a same-key retry would otherwise return duplicate and never enqueue.
      this.ctx.storage.transactionSync(() => {
        this.db.delete(schema.message).where(eq(schema.message.id, id)).run();
        this.db.delete(schema.attachment).where(eq(schema.attachment.messageId, id)).run();
        if (reply) refreshThreadSummary(this.ctx.storage.sql, [reply.threadId]);
      });
      await this.dropObjects([htmlKey, ...fileKeys]);
      throw new RelayError("queue_failed", undefined, undefined, { cause: err });
    }
    if (reply) this.changed("mail");
    return { messageId: id, status: "queued", duplicate: false };
  }

  // A failed delete must not replace the error that caused the rollback.
  private async dropObjects(keys: (string | null)[]): Promise<void> {
    const live = keys.filter((k): k is string => !!k);
    for (let i = 0; i < live.length; i += 1000) {
      const part = live.slice(i, i + 1000);
      try {
        await this.env.MAIL.delete(part);
      } catch (err) {
        console.error("ClientDO: failed to delete objects", part.length, describeError(err));
      }
    }
  }

  async getMessage(workspaceId: string, id: string): Promise<MessageView | null> {
    await this.ready(workspaceId);
    const row = this.db.select().from(schema.message).where(eq(schema.message.id, id)).get();
    if (!row) return null;
    const body = messageBody(this.db, row);
    const object = row.htmlKey ? await this.env.MAIL.get(row.htmlKey) : null;
    return {
      ...row,
      html: body?.html ?? (object ? await object.text() : null),
      text: body?.text ?? row.text,
      attachments: attachmentViews(this.db, id),
    };
  }

  async listMessages(
    workspaceId: string,
    q: MessageQuery,
    access: MessageAccess,
  ): Promise<{ rows: MessageSummary[]; nextCursor: string | null }> {
    await this.ready(workspaceId);
    return listMessageRows(this.db, q, access);
  }

  async listBounces(
    workspaceId: string,
    q: { domain?: string; q?: string; cursor?: string },
    access: MessageAccess,
  ): Promise<{ rows: BounceView[]; nextCursor: string | null; domains: DomainBounces[] }> {
    await this.ready(workspaceId);
    return { ...listBounceRows(this.db, q, access), domains: bouncesByDomain(this.db, access) };
  }

  async getMessageDetail(workspaceId: string, id: string, access: MessageAccess): Promise<MessageDetail | null> {
    await this.ready(workspaceId);
    return readMessageDetail(this.db, this.env, id, access);
  }

  async getMessageFile(
    workspaceId: string,
    id: string,
    part: string,
    access: MessageAccess,
  ): Promise<MessageFile> {
    await this.ready(workspaceId);
    return readMessageFile(this.db, id, part, access) ?? fail("not found");
  }

  async listSentCampaigns(workspaceId: string, appId?: string): Promise<ReturnType<typeof listSentCampaignRows>> {
    await this.ready(workspaceId);
    return listSentCampaignRows(this.ctx.storage.sql, appId);
  }

  async listThreads(
    workspaceId: string,
    userId: string | null,
    q: ThreadQuery,
    access: MessageAccess,
  ): Promise<{ rows: ThreadRow[]; nextCursor: string | null; unreadCount: number }> {
    await this.ready(workspaceId);
    return listThreadRows(this.ctx.storage, userId, q, access);
  }

  async listContacts(workspaceId: string, q: ContactQuery) {
    await this.ready(workspaceId);
    const sql = this.ctx.storage.sql;
    return { ...listContactRows(sql, q), segments: listSegmentRows(sql).map(({ id, name, appId }) => ({ id, name, appId })) };
  }

  async getContact(workspaceId: string, id: string): Promise<ContactDetailView | null> {
    await this.ready(workspaceId);
    return contactDetailRow(this.ctx.storage.sql, id);
  }

  // Mail goes in batches, and the contact goes last, so a deletion that stops halfway can be run again.
  async deleteContact(workspaceId: string, id: string, personalIds: string[]): Promise<boolean> {
    await this.ready(workspaceId);
    const { storage } = this.ctx;
    const contact = storage.sql.exec<{ id: string; email: string | null }>("SELECT id, email FROM contact WHERE id = ?", id).toArray()[0];
    if (!contact) return false;
    const { email } = contact;
    storage.transactionSync(() => stopContact(storage.sql, contact));
    while (email) {
      const gone = storage.transactionSync(() => deleteContactMail(storage.sql, email, personalIds));
      if (!gone) break;
      await this.dropHistory(workspaceId, gone);
    }
    const keys = storage.transactionSync(() => deleteContactRow(storage.sql, id));
    this.whatsappChanged();
    this.changed("mail");
    await this.dropHistory(workspaceId, { keys, rawKeys: [] });
    return true;
  }

  // Files of rows that are already deleted. Returns how many.
  private async dropHistory(workspaceId: string, { keys, rawKeys }: { keys: string[]; rawKeys: string[] }): Promise<number> {
    const gone = [...keys, ...rawKeys.filter((k) => !rawKeyInUse(this.ctx.storage.sql, k))].filter((k) => ownedBy(workspaceId, k));
    await this.dropObjects(gone);
    return gone.length;
  }

  async createContact(workspaceId: string, input: ContactInput): Promise<string> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => createContactRow(this.ctx.storage.sql, input, Date.now()));
  }

  async updateContact(workspaceId: string, id: string, input: ContactInput): Promise<void> {
    await this.ready(workspaceId);
    this.ctx.storage.transactionSync(() => updateContactRow(this.ctx.storage.sql, id, input, Date.now()));
  }

  async contactHistory(
    workspaceId: string,
    contact: { id: string; email: string | null },
    access: MessageAccess,
    numberIds: string[],
  ): Promise<{ mail: ContactMailView[]; chats: Omit<ContactChatView, "phone">[] }> {
    await this.ready(workspaceId);
    const sql = this.ctx.storage.sql;
    return { mail: contact.email ? contactMail(sql, contact.email, access) : [], chats: contactChats(sql, contact.id, numberIds) };
  }

  async unreadByAddress(
    workspaceId: string,
    userId: string | null,
    addressIds: string[],
    access: MessageAccess,
    appId?: string,
  ): Promise<{ total: number; byAddress: Record<string, number> }> {
    await this.ready(workspaceId);
    return unreadCounts(this.ctx.storage, userId, addressIds, access, appId);
  }
  async getThreadDetail(
    workspaceId: string,
    threadId: string,
    userId: string | null,
    access: MessageAccess,
    opts?: { markRead?: boolean },
  ): Promise<ThreadDetailRaw | null> {
    await this.ready(workspaceId);
    return readThreadDetail(this.db, this.env, this.ctx.storage, threadId, userId, access, opts);
  }

  async markThreadRead(
    workspaceId: string,
    threadId: string,
    userId: string,
    access: MessageAccess,
  ): Promise<boolean> {
    await this.ready(workspaceId);
    return markThreadReadRow(this.ctx.storage, threadId, userId, access);
  }

  async markThreadUnread(workspaceId: string, threadId: string, userId: string, access: MessageAccess): Promise<boolean> {
    await this.ready(workspaceId);
    return markThreadUnreadRow(this.ctx.storage, threadId, userId, access);
  }

  // The one-off data fix after the thread_summary table is added: the migration only defines it.
  async rebuildMailSummaries(workspaceId: string): Promise<number> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => {
      rebuildThreadSummaries(this.ctx.storage.sql);
      return this.ctx.storage.sql.exec<{ n: number }>("SELECT count(*) AS n FROM thread_summary").one().n;
    });
  }

  async backfillThreads(workspaceId: string): Promise<number> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => {
      const updated = backfillThreads(this.ctx.storage.sql);
      // It also links messages to their mailbox, so the rows can change even when no conversation did.
      rebuildThreadSummaries(this.ctx.storage.sql);
      return updated;
    });
  }

  // The letter is already in R2 under job.rawKey. Idempotent on the raw key and on the app's Message-ID.
  async ingestInbound(workspaceId: string, job: InboundJob): Promise<InboundResult> {
    await this.ready(workspaceId);
    // Armed so the sweep re-enqueues any delivery whose enqueue below fails.
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + SWEEP_INTERVAL_MS);
    const stored = await storeInbound(this.inboundDeps(), workspaceId, job);
    this.changed("mail");
    return stored;
  }

  async recordInboundFailure(workspaceId: string, job: InboundJob, error: string): Promise<void> {
    await this.ready(workspaceId);
    writeInboundFailure(this.inboundDeps(), workspaceId, job, error);
  }
  async listInboundFailures(
    workspaceId: string,
    access: MessageAccess,
    q: { cursor?: string; appId?: string; q?: string } = {},
  ): Promise<{ rows: FailureView[]; nextCursor: string | null }> {
    await this.ready(workspaceId);
    return listInboundFailureRows(this.db, access, q);
  }
  // Server only: the console never returns rawKey or authResults.
  async getInboundFailure(workspaceId: string, id: string) {
    await this.ready(workspaceId);
    return getInboundFailureRow(this.db, id);
  }
  // The raw letter is removed only when no message still points at it.
  async deleteInboundFailure(workspaceId: string, id: string): Promise<boolean> {
    await this.ready(workspaceId);
    const removed = this.ctx.storage.transactionSync(() => {
      const row = this.db
        .select({ rawKey: schema.inboundFailure.rawKey })
        .from(schema.inboundFailure)
        .where(eq(schema.inboundFailure.id, id))
        .get();
      if (!row) return null;
      this.db.delete(schema.inboundFailure).where(eq(schema.inboundFailure.id, id)).run();
      const shared = this.db
        .select({ id: schema.message.id })
        .from(schema.message)
        .where(eq(schema.message.rawKey, row.rawKey))
        .get();
      return { rawKey: row.rawKey, shared: shared !== undefined };
    });
    if (!removed) return false;
    if (!removed.shared && ownedRaw(workspaceId, removed.rawKey)) await this.env.MAIL.delete(removed.rawKey);
    return true;
  }

  private inboundDeps(): InboundDeps {
    return { storage: this.ctx.storage, db: this.db, env: this.env };
  }

  // The plaintext secret leaves here once; only its ciphertext is stored, bound to this webhook id by the AAD.
  async createWebhook(workspaceId: string, appId: string, input: WebhookInput): Promise<{ webhook: WebhookView; secret: string }> {
    await this.ready(workspaceId);
    const id = newId("whk");
    const secret = input.secret ?? newWebhookSecret();
    const now = Date.now();
    const row: WebhookRow = {
      id,
      appId,
      url: input.url,
      secretEnc: await encryptSecret(this.env.WEBHOOK_SECRET_KEY, secret, `${workspaceId}:${id}`),
      events: JSON.stringify(input.events),
      enabled: input.enabled === false ? 0 : 1,
      maxAttempts: input.maxAttempts ?? WEBHOOK_ATTEMPTS_DEFAULT,
      createdAt: now,
      updatedAt: now,
    };
    this.ctx.storage.transactionSync(() => {
      this.db.insert(schema.webhook).values(row).run();
    });
    return { webhook: toWebhookView(row), secret };
  }

  async listWebhooks(workspaceId: string, appId: string): Promise<WebhookView[]> {
    await this.ready(workspaceId);
    return listWebhookRows(this.db, appId).map(toWebhookView);
  }

  async senderUses(workspaceId: string, appId: string, email: string): Promise<{ campaigns: string[]; automations: string[] }> {
    await this.ready(workspaceId);
    return senderUses(this.db, appId, email);
  }

  async appHistory(workspaceId: string, appId: string): Promise<AppHistory> {
    await this.ready(workspaceId);
    return appHistory(this.db, appId);
  }

  // The history check repeats inside the transaction: mail can land between the caller's check and this delete.
  async deleteAppData(workspaceId: string, appId: string): Promise<void> {
    await this.ready(workspaceId);
    this.ctx.storage.transactionSync(() => {
      const h = appHistory(this.db, appId);
      if (h.messages || h.campaigns || h.members) throw new RelayError("app has history");
      deleteAppData(this.db, appId);
    });
  }

  async updateWebhook(workspaceId: string, appId: string, id: string, patch: WebhookPatch): Promise<WebhookView | null> {
    await this.ready(workspaceId);
    const row = this.ctx.storage.transactionSync(() =>
      updateWebhookRow(this.db, appId, id, {
        ...(patch.url !== undefined ? { url: patch.url } : {}),
        ...(patch.events !== undefined ? { events: JSON.stringify(patch.events) } : {}),
        ...(patch.enabled !== undefined ? { enabled: patch.enabled ? 1 : 0 } : {}),
        ...(patch.maxAttempts !== undefined ? { maxAttempts: patch.maxAttempts } : {}),
        updatedAt: Date.now(),
      }),
    );
    return row ? toWebhookView(row) : null;
  }

  async deleteWebhook(workspaceId: string, appId: string, id: string): Promise<boolean> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => deleteWebhookRow(this.db, appId, id));
  }

  async createSegment(workspaceId: string, appId: string, input: SegmentInput): Promise<SegmentView> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => createSegmentRow(this.ctx.storage.sql, appId, input));
  }

  // shortcut: unpaged and counts every member in one join; paginate and count per page once segments grow past a screen.
  async listSegments(workspaceId: string, appId?: string): Promise<SegmentView[]> {
    await this.ready(workspaceId);
    return listSegmentRows(this.ctx.storage.sql, appId);
  }

  async getSegment(workspaceId: string, id: string): Promise<SegmentView | null> {
    await this.ready(workspaceId);
    return segmentRow(this.ctx.storage.sql, id);
  }

  async updateSegment(workspaceId: string, id: string, patch: Partial<SegmentInput>): Promise<SegmentView> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => updateSegmentRow(this.ctx.storage.sql, id, patch) ?? fail("not found"));
  }

  async deleteSegment(workspaceId: string, id: string): Promise<void> {
    await this.ready(workspaceId);
    this.ctx.storage.transactionSync(() => deleteSegmentRow(this.ctx.storage.sql, id));
  }

  async listMembers(workspaceId: string, segmentId: string, cursor?: string, q?: string): Promise<{ rows: MemberView[]; nextCursor: string | null }> {
    await this.ready(workspaceId);
    return listMemberRows(this.ctx.storage.sql, segmentId, (email) => this.suppressed(email, "marketing"), cursor, q) ?? fail("not found");
  }

  async addMember(workspaceId: string, segmentId: string, input: MemberInput): Promise<"added" | "existing"> {
    await this.ready(workspaceId);
    const outcome = this.ctx.storage.transactionSync(() => {
      const result = addMemberRow(this.ctx.storage.sql, segmentId, input, (email) => this.suppressed(email, "marketing"));
      if (result === "added" && input.email) enrolAutomations(this.ctx.storage.sql, segmentId, input.email.trim().toLowerCase(), Date.now());
      return result;
    });
    if (outcome === "added") await this.scheduleAlarmAt(earliestDue(this.ctx.storage.sql));
    return outcome;
  }

  async importMembers(workspaceId: string, segmentId: string, rows: MemberInput[]): Promise<ImportResult> {
    await this.ready(workspaceId);
    const total: ImportResult = { added: 0, existing: 0, suppressed: 0, conflicts: 0 };
    for (let start = 0; start < Math.max(rows.length, 1); start += IMPORT_CHUNK) {
      this.ctx.storage.transactionSync(() => this.putMembers(segmentId, rows.slice(start, start + IMPORT_CHUNK), total));
    }
    if (total.added > 0) await this.scheduleAlarmAt(earliestDue(this.ctx.storage.sql));
    return total;
  }

  // One transaction, so a campaign never sees a half-updated group.
  async replaceMembers(workspaceId: string, segmentId: string, rows: MemberInput[]): Promise<ImportResult & { removed: number }> {
    await this.ready(workspaceId);
    const total: ImportResult = { added: 0, existing: 0, suppressed: 0, conflicts: 0 };
    const removed = this.ctx.storage.transactionSync(() => {
      this.putMembers(segmentId, rows, total);
      moveConsentForward(this.ctx.storage.sql, segmentId, rows);
      return removeOtherMembers(this.ctx.storage.sql, segmentId, rows);
    });
    if (total.added > 0) await this.scheduleAlarmAt(earliestDue(this.ctx.storage.sql));
    return { ...total, removed };
  }

  private putMembers(segmentId: string, rows: MemberInput[], total: ImportResult): void {
    const sql = this.ctx.storage.sql;
    const list = sql.exec<{ app_id: string }>("SELECT app_id FROM segment WHERE id = ?", segmentId).toArray()[0];
    if (!list) return fail("not found");
    for (const row of rows) {
      const outcome = importMemberRow(sql, segmentId, list.app_id, row, (email) => this.suppressed(email, "marketing"));
      if (outcome === "added" && row.email) enrolAutomations(sql, segmentId, row.email.trim().toLowerCase(), Date.now());
      total[outcome] += 1;
    }
  }

  async removeMember(workspaceId: string, segmentId: string, memberId: string): Promise<void> {
    await this.ready(workspaceId);
    this.ctx.storage.transactionSync(() => removeMemberRow(this.ctx.storage.sql, segmentId, memberId) || fail("not found"));
  }
  async createCampaign(
    workspaceId: string,
    appId: string,
    name: string,
    templateId?: string,
    audience?: { audienceKind: "segments" | "hook"; audienceQuery: string | null },
  ): Promise<CampaignView | "template_missing"> {
    await this.ready(workspaceId);
    const view = this.ctx.storage.transactionSync(() => createCampaignRow(this.ctx.storage.sql, appId, name, templateId, audience));
    return view === "missing" ? "template_missing" : view;
  }
  async listCampaigns(workspaceId: string, cursor?: string, appId?: string, filter?: CampaignListFilter): Promise<{ rows: CampaignSummary[]; nextCursor: string | null }> {
    await this.ready(workspaceId);
    return listCampaignRows(this.ctx.storage.sql, cursor, appId, filter);
  }
  async getCampaign(workspaceId: string, id: string): Promise<CampaignView | null> {
    await this.ready(workspaceId);
    return getCampaignRow(this.ctx.storage.sql, id);
  }
  async campaignStats(workspaceId: string, id: string): Promise<CampaignStats | null> {
    await this.ready(workspaceId);
    return campaignStatsRow(this.ctx.storage.sql, id);
  }
  // Admin and test helper, no console route: rebuilds the counters from messages and events, and returns both sets.
  async recountCampaign(workspaceId: string, id: string): Promise<{ before: CampaignStats; after: CampaignStats } | null> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      const before = campaignStatsRow(sql, id);
      if (!before) return null;
      const byStatus = sql
        .exec<{ status: string; n: number; opened: number; clicked: number; unsubscribed: number }>(
          "SELECT status, count(*) AS n, sum(opens > 0) AS opened, sum(clicks > 0) AS clicked, sum(unsubscribed_at IS NOT NULL) AS unsubscribed FROM message WHERE campaign_id = ? GROUP BY status",
          id,
        )
        .toArray();
      const events = sql
        .exec<{ type: string; n: number }>(
          "SELECT e.type AS type, count(DISTINCT e.message_id) AS n FROM message_event e JOIN message m ON m.id = e.message_id WHERE m.campaign_id = ? AND e.type IN ('Delivery', 'Bounce', 'Complaint') GROUP BY e.type",
          id,
        )
        .toArray();
      const counts = { queued: 0, sent: 0, failed: 0, suppressed: 0 };
      for (const r of byStatus) if (r.status in counts) counts[r.status as keyof typeof counts] += r.n;
      const sumOf = (k: "opened" | "clicked" | "unsubscribed") => byStatus.reduce((t, r) => t + (r[k] ?? 0), 0);
      const eventCount = (type: string) => events.find((e) => e.type === type)?.n ?? 0;
      const afterRow = {
        ...counts,
        delivered: eventCount("Delivery"),
        opened: sumOf("opened"),
        clicked: sumOf("clicked"),
        bounced: eventCount("Bounce"),
        complained: eventCount("Complaint"),
        unsubscribed: sumOf("unsubscribed"),
      };
      sql.exec(
        "UPDATE campaign SET queued = ?, sent = ?, failed = ?, suppressed = ?, delivered = ?, opened = ?, clicked = ?, bounced = ?, complained = ?, unsubscribed = ? WHERE id = ?",
        afterRow.queued,
        afterRow.sent,
        afterRow.failed,
        afterRow.suppressed,
        afterRow.delivered,
        afterRow.opened,
        afterRow.clicked,
        afterRow.bounced,
        afterRow.complained,
        afterRow.unsubscribed,
        id,
      );
      return { before, after: statsOf(afterRow) };
    });
  }
  async updateCampaign(workspaceId: string, id: string, patch: CampaignPatch): Promise<CampaignView> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => updateCampaignRow(this.ctx.storage.sql, id, patch));
  }
  async archiveCampaign(workspaceId: string, id: string, archived: boolean): Promise<void> {
    await this.ready(workspaceId);
    this.ctx.storage.transactionSync(() => archiveCampaignRow(this.ctx.storage.sql, id, archived));
  }
  async deleteCampaign(workspaceId: string, id: string): Promise<void> {
    await this.ready(workspaceId);
    this.ctx.storage.transactionSync(() => deleteCampaignRow(this.ctx.storage.sql, id));
  }
  async createTemplate(workspaceId: string, appId: string, input: TemplateInput): Promise<TemplateView> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => createTemplateRow(this.ctx.storage.sql, appId, input));
  }
  async listTemplates(workspaceId: string, appId?: string, cursor?: string): Promise<{ rows: TemplateView[]; nextCursor: string | null }> {
    await this.ready(workspaceId);
    return listTemplateRows(this.ctx.storage.sql, cursor, appId);
  }
  async getTemplate(workspaceId: string, id: string): Promise<TemplateView | null> {
    await this.ready(workspaceId);
    return getTemplateRow(this.ctx.storage.sql, id);
  }
  async updateTemplate(workspaceId: string, id: string, patch: Partial<TemplateInput>): Promise<TemplateView> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => updateTemplateRow(this.ctx.storage.sql, id, patch));
  }
  async deleteTemplate(workspaceId: string, id: string): Promise<void> {
    await this.ready(workspaceId);
    this.ctx.storage.transactionSync(() => deleteTemplateRow(this.ctx.storage.sql, id));
  }
  async templateEditState(workspaceId: string, id: string): Promise<TemplateEditState> {
    await this.ready(workspaceId);
    return templateEditState(this.ctx.storage.sql, id);
  }
  /** `keep` first saves what was there as a version, so a session or a conversion can be undone. */
  async saveTemplateDraft(
    workspaceId: string,
    id: string,
    input: { rev: number; draft: EmailDraft; keep?: VersionReason; by: string },
  ): Promise<{ rev: number }> {
    await this.ready(workspaceId);
    const { sql } = this.ctx.storage;
    return this.ctx.storage.transactionSync(() => {
      if (input.keep) saveVersionRow(sql, id, input.keep, input.by);
      return saveDraftRow(sql, id, input.rev, input.draft);
    });
  }
  async publishTemplateDraft(
    workspaceId: string,
    id: string,
    input: { rev: number; rendered: RenderedDraft; confirmed: string[]; by: string },
    postalAddress: string | null,
  ): Promise<PublishResult> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => publishDraftRow(this.ctx.storage.sql, id, input, postalAddress));
  }
  async listTemplateVersions(workspaceId: string, id: string): Promise<TemplateVersionSummary[]> {
    await this.ready(workspaceId);
    return listVersionRows(this.ctx.storage.sql, id);
  }
  async getTemplateVersion(workspaceId: string, id: string, versionId: string): Promise<TemplateVersion> {
    await this.ready(workspaceId);
    return getVersionRow(this.ctx.storage.sql, id, versionId);
  }
  async templateOverrides(workspaceId: string, appId: string): Promise<TemplateOverride[]> {
    await this.ready(workspaceId);
    return templateOverrideRows(this.ctx.storage.sql, appId);
  }
  async campaignEditState(workspaceId: string, id: string): Promise<CampaignEditState> {
    await this.ready(workspaceId);
    return campaignEditState(this.ctx.storage.sql, id);
  }
  async saveCampaignDraft(
    workspaceId: string,
    id: string,
    input: { rev: number; value: EmailValue; rendered: RenderedDraft; converted: boolean },
  ): Promise<{ rev: number }> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => saveCampaignDraftRow(this.ctx.storage.sql, id, input));
  }
  async undoCampaignConversion(workspaceId: string, id: string, rev: number): Promise<{ rev: number }> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => undoCampaignConversionRow(this.ctx.storage.sql, id, rev));
  }
  // The From's display name, for the footer. A campaign still schedules without it.
  private async senderName(workspaceId: string, from: string | null | undefined): Promise<string | null> {
    if (!from) return null;
    const limits = await this.limitsOrThrow(workspaceId, { forSender: from }).catch(() => null);
    return limits?.senders[from]?.name ?? null;
  }
  // Postal address is snapshotted here: a later Settings change does not alter a scheduled campaign.
  async scheduleCampaign(
    workspaceId: string,
    id: string,
    at: number,
    postalAddress: string | null,
  ): Promise<{ runSeq: number } | { problems: CampaignProblem[] }> {
    await this.ready(workspaceId);
    const sender = await this.senderName(workspaceId, getCampaignRow(this.ctx.storage.sql, id)?.fromEmail);
    return this.ctx.storage.transactionSync((): { runSeq: number } | { problems: CampaignProblem[] } => {
      const row = getCampaignRow(this.ctx.storage.sql, id);
      if (!row) throw new RelayError("not found");
      if (row.status !== "draft") throw new RelayError("campaign not editable");
      const held = this.healthBlock(null);
      if (held) throw new RelayError(held);
      const hookReady = this.ctx.storage.sql.exec("SELECT 1 FROM audience_hook WHERE app_id = ? AND enabled = 1", row.appId).toArray().length > 0;
      // Stored with its footer: the sent mail is rendered from this row.
      const body = withFooter(row, sender);
      const problems = campaignProblems({ ...row, ...body, hookReady }, postalAddress);
      if (problems.length > 0) return { problems };
      const runSeq = row.runSeq + 1;
      this.campaignsChanged();
      this.ctx.storage.sql.exec(
        "UPDATE campaign SET status = 'scheduled', scheduled_at = ?, run_seq = ?, postal_address = ?, sent_html = ?, sent_text = ?, cursor = NULL, recipients = 0, error = NULL, updated_at = ? WHERE id = ?",
        at,
        runSeq,
        postalAddress,
        body.html,
        body.text,
        Date.now(),
        id,
      );
      return { runSeq };
    });
  }
  async unscheduleCampaign(workspaceId: string, id: string): Promise<void> {
    await this.ready(workspaceId);
    this.ctx.storage.transactionSync(() => {
      const head = this.campaignHead(id);
      if (!head) throw new RelayError("not found");
      if (head.status !== "scheduled") throw new RelayError("campaign not scheduled");
      this.campaignsChanged();
      this.ctx.storage.sql.exec("UPDATE campaign SET status = 'draft', scheduled_at = NULL, sent_html = NULL, sent_text = NULL, updated_at = ? WHERE id = ?", Date.now(), id);
    });
  }
  // Retries of the start step land here with status already sending, so they return go too.
  // A hook campaign also returns the page it resumes from.
  async startCampaign(workspaceId: string, id: string, runSeq: number, now = Date.now()): Promise<"go" | "stale" | { go: "go"; page: number }> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync((): "go" | "stale" | { go: "go"; page: number } => {
      const head = this.campaignHead(id);
      if (!head || head.runSeq !== runSeq) return "stale";
      if (head.status !== "sending" && head.status !== "scheduled") return "stale";
      if (head.status === "scheduled") {
        this.campaignsChanged();
        this.ctx.storage.sql.exec("UPDATE campaign SET status = 'sending', started_at = coalesce(started_at, ?), updated_at = ? WHERE id = ?", now, now, id);
      }
      const row = this.ctx.storage.sql
        .exec<{ audienceKind: string; cursor: string | null }>("SELECT audience_kind AS audienceKind, cursor FROM campaign WHERE id = ?", id)
        .one();
      return row.audienceKind === "hook" ? { go: "go", page: parseHookCursor(row.cursor).p } : "go";
    });
  }
  // One sub-chunk is one transactionSync of inserts, then one sendBatch. The cursor moves only after the batch succeeds,
  // so a retried chunk resumes at the same recipient and finds the rows it already inserted by key.
  async campaignChunk(
    workspaceId: string,
    id: string,
    runSeq: number,
    now = Date.now(),
  ): Promise<{ state: "more" | "done" | "stopped"; enqueued: number; paceMs: number }> {
    await this.ready(workspaceId);
    const sql = this.ctx.storage.sql;
    let enqueued = 0;
    const stopped = () => ({ state: "stopped" as const, enqueued, paceMs: 0 });
    const live = () => this.runIsLive(id, runSeq);
    if (!live()) return stopped();
    const campaign = sql
      .exec<{ appId: string; fromEmail: string | null; subject: string; segmentIds: string; postalAddress: string | null; topicId: string | null; cursor: string | null }>(
        "SELECT app_id AS appId, from_email AS fromEmail, subject, segment_ids AS segmentIds, postal_address AS postalAddress, topic_id AS topicId, cursor FROM campaign WHERE id = ?",
        id,
      )
      .one();
    const gate = await this.runGate(workspaceId, id, runSeq, campaign, now);
    if (!gate) return stopped();
    const { limits, sender, rate } = gate;
    const policy = consentPolicy(limits.country, now);
    let cursor = campaign.cursor ?? "";
    for (let sub = 0; sub < CHUNK_SIZE / ENQUEUE_BATCH; sub++) {
      if (!live()) return stopped();
      const rows = sql
        .exec<{ email: string; firstName: string | null; lastName: string | null }>(
          `SELECT email, firstName, lastName FROM (${recipientQuery()}) WHERE email > ? ORDER BY email LIMIT ?`,
          campaign.appId,
          campaign.segmentIds,
          ...consentParams(policy),
          cursor,
          ENQUEUE_BATCH,
        )
        .toArray();
      if (rows.length === 0) {
        this.campaignsChanged();
        this.ctx.storage.transactionSync(() =>
          sql.exec("UPDATE campaign SET status = 'sent', finished_at = ?, updated_at = ? WHERE id = ? AND run_seq = ?", now, now, id, runSeq),
        );
        return { state: "done", enqueued, paceMs: 0 };
      }
      const batch = await this.enqueueRecipients(
        { workspaceId, id, runSeq, appId: campaign.appId, fromEmail: campaign.fromEmail, subject: campaign.subject, postalAddress: campaign.postalAddress, topicId: campaign.topicId, replyTo: savedReplyTo(sql, "campaign", id), cursor, limits, sender, rate, now, offset: enqueued },
        rows.map((r) => ({ email: r.email, firstName: r.firstName, lastName: r.lastName })),
      );
      // Runs even if a pause landed during sendBatch: the rows are enqueued, so the cursor must cover them.
      if (batch.handled > 0) {
        this.ctx.storage.transactionSync(() =>
          sql.exec("UPDATE campaign SET cursor = ?, recipients = recipients + ?, updated_at = ? WHERE id = ? AND run_seq = ?", batch.lastEmail, batch.handled, now, id, runSeq),
        );
        cursor = batch.lastEmail;
      }
      enqueued += batch.queued;
      if (batch.limitHit) {
        await this.pauseForLimit(id, runSeq, batch.limitHit, now);
        return stopped();
      }
    }
    return { state: "more", enqueued, paceMs: Math.ceil(enqueued / rate) * 1000 };
  }
  // The user pause: refuses a missing or not-sending campaign.
  async pauseCampaign(workspaceId: string, id: string): Promise<void> {
    await this.ready(workspaceId);
    this.ctx.storage.transactionSync(() => {
      const head = this.campaignHead(id);
      if (!head) throw new RelayError("not found");
      if (head.status !== "sending") throw new RelayError("campaign not sending");
      this.pauseRun(id, head.runSeq, null, Date.now());
    });
  }
  // The workflow pause: never throws for a stale run, so its step does not retry.
  async pauseRunning(workspaceId: string, id: string, runSeq: number, error: string | null): Promise<void> {
    await this.ready(workspaceId);
    this.pauseRun(id, runSeq, error, Date.now());
  }
  async resumeCampaign(workspaceId: string, id: string): Promise<{ runSeq: number }> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => this.resumeHead(id));
  }
  // Call inside a transactionSync.
  private resumeHead(id: string): { runSeq: number } {
    const head = this.campaignHead(id);
    if (!head) throw new RelayError("not found");
    if (head.status !== "paused") throw new RelayError("campaign not paused");
    const held = this.healthBlock(id);
    if (held) throw new RelayError(held);
    const runSeq = head.runSeq + 1;
    this.campaignsChanged();
    this.ctx.storage.sql.exec("UPDATE campaign SET status = 'sending', run_seq = ?, error = NULL, updated_at = ? WHERE id = ?", runSeq, Date.now(), id);
    return { runSeq };
  }
  // Queued rows nobody has claimed fail here. Rows already claimed or handed to SES are left to finish.
  async cancelCampaign(workspaceId: string, id: string, now = Date.now()): Promise<{ dropped: number }> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => {
      const head = this.campaignHead(id);
      if (!head) throw new RelayError("not found");
      if (!["scheduled", "sending", "paused"].includes(head.status)) throw new RelayError("campaign not cancellable");
      this.campaignsChanged();
      this.ctx.storage.sql.exec("UPDATE campaign SET status = 'cancelled', finished_at = ?, updated_at = ? WHERE id = ?", now, now, id);
      const dropped = this.db
        .update(schema.message)
        .set({ status: "failed", error: "campaign_cancelled", claimedUntil: null, updatedAt: now })
        .where(
          and(
            eq(schema.message.campaignId, id),
            eq(schema.message.status, "queued"),
            isNull(schema.message.sesMessageId),
            or(isNull(schema.message.claimedUntil), lt(schema.message.claimedUntil, now)),
          ),
        )
        .returning({ id: schema.message.id })
        .all().length;
      this.bump(id, { queued: -dropped, failed: dropped });
      return { dropped };
    });
  }
  // Sent through the normal send path with the signed-in user's own address. No campaign id, so no counters move.
  async testSendCampaign(workspaceId: string, id: string, to: string, postalAddress: string | null): Promise<SendResult> {
    await this.ready(workspaceId);
    const c = getCampaignRow(this.ctx.storage.sql, id);
    if (!c) throw new RelayError("not found");
    if (!c.fromEmail) throw new RelayError("sender_not_verified");
    const values = { ...MERGE_SAMPLES, "contact.email": to, postal_address: postalAddress ?? MERGE_SAMPLES.postal_address };
    const body = withFooter(c, await this.senderName(workspaceId, c.fromEmail));
    return this.send(workspaceId, {
      appId: c.appId,
      stream: "marketing",
      from: c.fromEmail,
      replyTo: savedReplyTo(this.ctx.storage.sql, "campaign", id) ?? undefined,
      to,
      subject: `[Test] ${renderMerge(c.subject, values, "subject")}`,
      html: renderMerge(body.html, values, "html"),
      text: renderMerge(body.text, values, "text"),
    });
  }
  async previewAudience(
    workspaceId: string,
    appId: string,
    segmentIds: string[],
    fromEmail: string | null,
    topicId: string | null = null,
    now = Date.now(),
  ): Promise<AudiencePreview> {
    await this.ready(workspaceId);
    const policy = consentPolicy((await this.limitsOrThrow(workspaceId)).country, now);
    return previewAudienceRows(this.ctx.storage.sql, appId, segmentIds, fromEmail, (email) => this.suppressed(email, "marketing", null, topicId), policy);
  }

  async listWebhookDeliveries(
    workspaceId: string,
    appId: string,
    webhookId: string,
    visible: "all" | string[],
    cursor?: string,
  ): Promise<{ rows: DeliveryView[]; nextCursor: string | null }> {
    await this.ready(workspaceId);
    return listDeliveryRows(this.db, { appId, webhookId, cursor, visible });
  }

  // Only a failed row can be retried. Failed rows hold no lease, so no send is in flight to race.
  async retryWebhookDelivery(
    workspaceId: string,
    appId: string,
    deliveryId: string,
    now = Date.now(),
  ): Promise<void> {
    await this.ready(workspaceId);
    this.ctx.storage.transactionSync(() => {
      const row = this.db
        .select()
        .from(schema.webhookDelivery)
        .where(and(eq(schema.webhookDelivery.id, deliveryId), eq(schema.webhookDelivery.appId, appId)))
        .get();
      if (!row) throw new RelayError("not found");
      if (row.status !== "failed") throw new RelayError("delivery not failed");
      const hook = this.db
        .select({ enabled: schema.webhook.enabled })
        .from(schema.webhook)
        .where(and(eq(schema.webhook.id, row.webhookId), eq(schema.webhook.appId, appId)))
        .get();
      if (!hook || hook.enabled !== 1) throw new RelayError("webhook disabled");
      this.db
        .update(schema.webhookDelivery)
        .set({
          status: "pending",
          attempts: 0,
          nextAttemptAt: now,
          claimedUntil: null,
          lastError: null,
          responseStatus: null,
          retriedAt: now,
          updatedAt: now,
        })
        .where(eq(schema.webhookDelivery.id, deliveryId))
        .run();
    });
    // Armed so the sweep covers a failed enqueue below, as ingestInbound does.
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(now + SWEEP_INTERVAL_MS);
    try {
      await this.env.WEBHOOKS.send({ workspaceId, deliveryId });
    } catch (err) {
      console.error("ClientDO: webhook retry enqueue failed", deliveryId, describeError(err));
    }
  }

  // The secret is decrypted here and only its HMAC signature leaves, inside the returned headers.
  async claimWebhookDelivery(workspaceId: string, deliveryId: string, now = Date.now()): Promise<WebhookClaim> {
    await this.ready(workspaceId);
    const row = this.db.select().from(schema.webhookDelivery).where(eq(schema.webhookDelivery.id, deliveryId)).get();
    if (!row || row.status !== "pending") return { kind: "skip" };
    if (row.claimedUntil != null && row.claimedUntil > now) {
      return { kind: "busy", retryInSeconds: Math.ceil((row.claimedUntil - now) / 1000) };
    }
    const hook = this.db.select().from(schema.webhook).where(eq(schema.webhook.id, row.webhookId)).get();
    if (!hook || hook.enabled !== 1 || !(JSON.parse(hook.events) as string[]).includes(row.event)) {
      this.failDelivery(deliveryId, "Webhook missing or disabled", now);
      return { kind: "skip" };
    }
    // Re-checked per delivery: a stored URL may predate a rule change.
    if (!isPublicWebhookUrl(hook.url)) {
      this.failDelivery(deliveryId, "URL not public", now);
      return { kind: "skip" };
    }
    const payload = await this.deliveryPayload(row);
    if (payload === null) {
      this.failDelivery(deliveryId, "Payload missing", now);
      return { kind: "skip" };
    }
    let secret: string;
    try {
      secret = await decryptSecret(this.env.WEBHOOK_SECRET_KEY, hook.secretEnc, `${workspaceId}:${hook.id}`);
    } catch (err) {
      // A missing key is a config problem: throw so the consumer retries without spending an attempt.
      if (codeOf(err) === "webhook key not configured") throw err;
      this.failDelivery(deliveryId, "Secret unreadable", now);
      return { kind: "skip" };
    }
    const body = webhookBody(row.id, row.event, row.createdAt, payload);
    const headers = webhookHeaders(row.event, await signBody(secret, body));

    // Re-read inside the transaction: a concurrent claim may have taken the lease while the reads above awaited.
    return this.ctx.storage.transactionSync((): WebhookClaim => {
      const current = this.db.select().from(schema.webhookDelivery).where(eq(schema.webhookDelivery.id, deliveryId)).get();
      if (!current || current.status !== "pending") return { kind: "skip" };
      if (current.claimedUntil != null && current.claimedUntil > now) {
        return { kind: "busy", retryInSeconds: Math.ceil((current.claimedUntil - now) / 1000) };
      }
      const attempt = current.attempts + 1;
      this.db
        .update(schema.webhookDelivery)
        .set({ claimedUntil: now + CLAIM_LEASE_MS, attempts: attempt, updatedAt: now })
        .where(eq(schema.webhookDelivery.id, deliveryId))
        .run();
      return { kind: "deliver", attempt, url: hook.url, body, headers };
    });
  }

  // Returns the delay before the next attempt, or null when the delivery is finished (sent or failed for good).
  async markWebhookDelivery(
    workspaceId: string,
    deliveryId: string,
    outcome: WebhookOutcome,
    now = Date.now(),
  ): Promise<{ retryInSeconds: number | null }> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => {
      const row = this.db.select().from(schema.webhookDelivery).where(eq(schema.webhookDelivery.id, deliveryId)).get();
      if (!row) return { retryInSeconds: null };
      const responseStatus = outcome.status ?? null;
      if (outcome.ok) {
        this.db
          .update(schema.webhookDelivery)
          .set({ status: "sent", responseStatus, lastError: null, claimedUntil: null, updatedAt: now })
          .where(eq(schema.webhookDelivery.id, deliveryId))
          .run();
        return { retryInSeconds: null };
      }
      // Read now, so a change made while the delivery waits counts from its next failure.
      const hook = this.db.select({ maxAttempts: schema.webhook.maxAttempts }).from(schema.webhook).where(eq(schema.webhook.id, row.webhookId)).get();
      if (row.attempts < (hook?.maxAttempts ?? WEBHOOK_ATTEMPTS_DEFAULT)) {
        const retryInSeconds = webhookRetryDelaySeconds(row.attempts);
        this.db
          .update(schema.webhookDelivery)
          .set({
            lastError: outcome.error,
            responseStatus,
            nextAttemptAt: now + retryInSeconds * 1000,
            claimedUntil: null,
            updatedAt: now,
          })
          .where(eq(schema.webhookDelivery.id, deliveryId))
          .run();
        return { retryInSeconds };
      }
      this.db
        .update(schema.webhookDelivery)
        .set({ status: "failed", lastError: outcome.error, responseStatus, claimedUntil: null, updatedAt: now })
        .where(eq(schema.webhookDelivery.id, deliveryId))
        .run();
      return { retryInSeconds: null };
    });
  }

  private failDelivery(deliveryId: string, error: string, now: number): void {
    this.ctx.storage.transactionSync(() => failDeliveryRow(this.db, deliveryId, error, now));
  }

  // The one queued -> failed transition: it moves the row, and counts it on its campaign only when the row really moved.
  private failMessage(messageId: string, error: string, now: number, extra: { htmlKey?: null } = {}): void {
    const changed = this.db
      .update(schema.message)
      .set({ status: "failed", error, claimedUntil: null, updatedAt: now, ...extra })
      .where(and(eq(schema.message.id, messageId), eq(schema.message.status, "queued")))
      .returning({ campaignId: schema.message.campaignId })
      .all();
    if (changed.length === 0) return;
    this.bump(changed[0].campaignId, { queued: -1, failed: 1 });
    this.mailChanged([messageId]);
  }

  // A lease (claimed_until) stops a second job from sending while the first is in flight.
  async claimSend(workspaceId: string, messageId: string, now = Date.now()): Promise<SendClaim> {
    await this.ready(workspaceId);
    const found = this.db
      .select({
        fromEmail: schema.message.fromEmail,
        stream: schema.message.stream,
        status: schema.message.status,
        sesMessageId: schema.message.sesMessageId,
        claimedUntil: schema.message.claimedUntil,
      })
      .from(schema.message)
      .where(eq(schema.message.id, messageId))
      .get();
    const early = claimGate(found, now);
    if ("gate" in early) return early.gate;
    const { row: queued } = early;
    // Only a row about to be sent needs limits. Read before the transaction. With no snapshot and no D1, the job retries: queued mail is never failed for an outage.
    let limits: WorkspaceLimits;
    try {
      limits = await this.limitsOrThrow(workspaceId, { forSender: queued.fromEmail ?? undefined });
    } catch (err) {
      if (codeOf(err) === "limits unavailable") return { kind: "busy", retryInSeconds: 60 };
      throw err;
    }
    // Minted before the claim transaction: a missing secret throws here, so attempts never moves.
    const url = queued.stream === "marketing" ? unsubscribeUrl(this.env.BETTER_AUTH_URL, await unsubscribeToken(this.env.UNSUBSCRIBE_SECRET, workspaceId, messageId)) : null;
    const fill = (s: string) => (url ? fillUnsubscribe(s, url) : s);
    const claimed = this.ctx.storage.transactionSync(():
      | SendClaim
      | { kind: "claimed"; attempt: number; row: typeof schema.message.$inferSelect; region: string; body: MessageBody | null }
      | { kind: "suppressed"; htmlKey: string | null }
      | { kind: "refused"; htmlKey: string | null } => {
      const gated = claimGate(this.db.select().from(schema.message).where(eq(schema.message.id, messageId)).get(), now);
      if ("gate" in gated) return gated.gate;
      const { row } = gated;
      // Re-checked at claim time: a bounce or complaint can land while the row waits in the queue.
      if (this.suppressed(row.toEmail ?? "", row.stream as Stream, row.fromEmail, row.topicId)) {
        this.db
          .update(schema.message)
          .set({ status: "suppressed", htmlKey: null, claimedUntil: null, updatedAt: now })
          .where(eq(schema.message.id, messageId))
          .run();
        this.bump(row.campaignId, { queued: -1, suppressed: 1 });
        this.mailChanged([messageId]);
        return { kind: "suppressed", htmlKey: row.htmlKey };
      }
      // A suspension, a pause or a revoked sender can land while the row waits in the queue; the message fails, it is not held.
      const refusal = sendingStop(limits) ?? (limits.senders[row.fromEmail ?? ""]?.appId !== row.appId ? "sender_not_verified" : null);
      if (refusal) {
        this.failMessage(messageId, refusal, now, { htmlKey: null });
        return { kind: "refused", htmlKey: row.htmlKey };
      }
      const held = row.stream === "marketing" ? this.healthBlock(row.campaignId, now) : null;
      if (held) {
        this.failMessage(messageId, held, now, { htmlKey: null });
        return { kind: "refused", htmlKey: row.htmlKey };
      }
      let body: MessageBody | null = null;
      if (row.campaignId) {
        const content = getCampaignRow(this.ctx.storage.sql, row.campaignId);
        body = messageBody(this.db, row);
        const error = !content
          ? "template missing"
          : !content.html && !content.text
            ? "campaign content missing"
            : !body
              ? "template missing"
              : null;
        if (error) {
          this.failMessage(messageId, error, now);
          return { kind: "skip", reason: "failed" };
        }
      }
      const region = row.sesRegion;
      if (!region) {
        this.failMessage(messageId, "no SES region", now);
        return { kind: "skip", reason: "failed" };
      }
      const attempt = row.attempts + 1;
      this.db
        .update(schema.message)
        .set({ claimedUntil: now + CLAIM_LEASE_MS, attempts: attempt, updatedAt: now })
        .where(eq(schema.message.id, messageId))
        .run();
      return { kind: "claimed", attempt, row, region, body };
    });
    if (claimed.kind === "suppressed") {
      await this.dropObjects([claimed.htmlKey]);
      return { kind: "skip", reason: "suppressed" };
    }
    if (claimed.kind === "refused") {
      await this.dropObjects([claimed.htmlKey]);
      return { kind: "skip", reason: "failed" };
    }
    if (claimed.kind !== "claimed") return claimed;

    const { row, attempt, region, body } = claimed;
    const object = row.htmlKey ? await this.env.MAIL.get(row.htmlKey) : null;
    const attachments: SesAttachment[] = [];
    let attachmentMissing = false;
    const attachmentRows = this.db
      .select({ filename: schema.attachment.filename, contentType: schema.attachment.contentType, r2Key: schema.attachment.r2Key })
      .from(schema.attachment)
      .where(eq(schema.attachment.messageId, messageId))
      .orderBy(schema.attachment.position)
      .all();
    for (const a of attachmentRows) {
      const file = await this.env.MAIL.get(a.r2Key);
      if (!file) {
        attachmentMissing = true;
        break;
      }
      attachments.push({ filename: a.filename, contentType: a.contentType, bytes: new Uint8Array(await file.arrayBuffer()) });
    }
    if ((row.htmlKey && !object) || attachmentMissing) {
      this.ctx.storage.transactionSync(() => this.failMessage(messageId, attachmentMissing ? "attachment missing" : "html missing", Date.now()));
      return { kind: "skip", reason: "failed" };
    }
    return {
      kind: "send",
      attempt,
      request: {
        region,
        tenant: limits.tenants?.[region],
        stream: row.stream as Stream,
        from: row.fromEmail ?? "",
        fromName: row.fromName,
        to: row.toEmail ?? "",
        subject: row.subject ?? "",
        html: body ? fill(body.html) : object ? fill(await object.text()) : null,
        text: body ? fill(body.text) : fill(row.text ?? ""),
        tags: { ws: workspaceId, msg: messageId },
        ...(url || row.inReplyTo || row.rfcReferences ? { headers: [...(url ? listUnsubscribeHeaders(url) : []), ...replyHeaders(row)] } : {}),
        ...(row.replyTo ? { replyTo: row.replyTo } : {}),
        ...(attachments.length ? { attachments } : {}),
      },
    };
  }

  // SES accepted the message. Idempotent; a failed row is overwritten because SES has the message.
  // Returns true only when this call changed the row, so the caller counts each send once.
  async markSent(workspaceId: string, messageId: string, sesMessageId: string, now = Date.now()): Promise<boolean> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => {
      const prior = this.db
        .select({ status: schema.message.status, campaignId: schema.message.campaignId, fromEmail: schema.message.fromEmail, toEmail: schema.message.toEmail })
        .from(schema.message)
        .where(eq(schema.message.id, messageId))
        .get();
      if (!prior || prior.status === "sent") return false;
      this.db
        .update(schema.message)
        .set({ status: "sent", sesMessageId, sentAt: now, claimedUntil: null, error: null, updatedAt: now })
        .where(and(eq(schema.message.id, messageId), ne(schema.message.status, "sent")))
        .run();
      this.bump(prior.campaignId, { sent: 1, [prior.status]: -1 });
      this.addRecipient(prior, now);
      this.mailChanged([messageId]);
      return true;
    });
  }

  // The person written to joins Audience, unless a personal mailbox wrote to them.
  private addRecipient(mail: { fromEmail: string | null; toEmail: string | null }, now: number): void {
    const sender = this.ctx.storage.kv.get<WorkspaceLimits>(LIMITS_KEY)?.senders[mail.fromEmail ?? ""];
    if (sender && !sender.personal) ensureMailContact(this.ctx.storage.sql, mail.toEmail, null, now);
  }

  async markSendFailed(workspaceId: string, messageId: string, error: string, final: boolean): Promise<void> {
    await this.ready(workspaceId);
    this.ctx.storage.transactionSync(() => {
      // Only a queued row is repainted: a claim that lost its lease may find the row already suppressed, sent or failed.
      if (final) {
        this.failMessage(messageId, maskEmails(error), Date.now());
        return;
      }
      this.db
        .update(schema.message)
        .set({ error: maskEmails(error), claimedUntil: null, updatedAt: Date.now() })
        .where(and(eq(schema.message.id, messageId), eq(schema.message.status, "queued")))
        .run();
    });
  }

  async addSuppression(workspaceId: string, email: string, reason: SuppressionReason, stream?: Stream, source?: "admin", appId?: string): Promise<{ created: boolean }> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => {
      const key = email.trim().toLowerCase();
      const had = this.db.select({ email: schema.suppression.email }).from(schema.suppression).where(suppressionKey(key, reason)).get() !== undefined;
      this.writeSuppression(key, reason, stream, { source, appId });
      return { created: !had };
    });
  }

  async messagesByKeys(workspaceId: string, appId: string, keys: string[]): Promise<MessageByKey[]> {
    await this.ready(workspaceId);
    return messagesByKeyRows(this.db, appId, keys);
  }

  async listBlocks(workspaceId: string, q: Parameters<typeof listBlockRows>[1]): Promise<ReturnType<typeof listBlockRows>> {
    await this.ready(workspaceId);
    return listBlockRows(this.ctx.storage.sql, q);
  }

  async blockSummary(workspaceId: string): Promise<BlockSummary> {
    await this.ready(workspaceId);
    return blockSummaryRows(this.ctx.storage.sql, Date.now());
  }

  async importBlocks(workspaceId: string, rows: BlockImportRow[], appId: string): Promise<void> {
    await this.ready(workspaceId);
    this.ctx.storage.transactionSync(() => {
      for (const { email, reason, stream, ...meta } of rows) this.writeSuppression(email, reason, stream ?? undefined, { ...meta, appId });
    });
  }

  // The person's own opt-back-in: bounce, complaint and manual blocks stay.
  // `onlyApp` limits the lift to that app's own blocks; null is unrestricted.
  async resubscribe(workspaceId: string, email: string, from: string, onlyApp: string | null): Promise<{ removed: boolean }> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => {
      const own = onlyApp === null ? undefined : eq(schema.suppression.appId, onlyApp);
      const blocks = this.db.delete(schema.suppression).where(and(suppressionKey(email, "unsubscribe"), own)).returning().all();
      const optOuts = this.db
        .delete(schema.marketingOptout)
        .where(and(eq(schema.marketingOptout.email, email), eq(schema.marketingOptout.domain, brandDomain(from))))
        .returning()
        .all();
      return { removed: blocks.length + optOuts.length > 0 };
    });
  }

  async suppressionRows(
    workspaceId: string,
    emails: string[],
    from?: string,
  ): Promise<{ email: string; stream: Stream | null; reason: SuppressionReason; brandOptOut: boolean }[]> {
    await this.ready(workspaceId);
    const rows = this.db
      .select({ email: schema.suppression.email, stream: schema.suppression.stream, reason: schema.suppression.reason })
      .from(schema.suppression)
      .where(sql`${schema.suppression.email} IN (SELECT value FROM json_each(${JSON.stringify(emails)}))`)
      .orderBy(asc(schema.suppression.email), desc(reasonRank(schema.suppression.reason)))
      .all() as { email: string; stream: Stream | null; reason: SuppressionReason }[];
    if (from === undefined) return rows.map((row) => ({ ...row, brandOptOut: false }));
    const optedOut = new Set(
      this.db
        .select({ email: schema.marketingOptout.email })
        .from(schema.marketingOptout)
        .where(and(eq(schema.marketingOptout.domain, brandDomain(from)), sql`${schema.marketingOptout.email} IN (SELECT value FROM json_each(${JSON.stringify(emails)}))`))
        .all()
        .map((r) => r.email),
    );
    const blocked = new Set(rows.map((r) => r.email));
    const brandOnly = [...optedOut]
      .filter((email) => !blocked.has(email))
      .map((email) => ({ email, stream: "marketing" as const, reason: "unsubscribe" as const, brandOptOut: true }));
    return [...rows.map((row) => ({ ...row, brandOptOut: optedOut.has(row.email) })), ...brandOnly];
  }

  // One transactionSync per event. A replayed, foreign or unknown event changes nothing and counts as ignored.
  // Usage is returned rather than written, so the queue bumps it only after this call succeeds.
  async applySesEvents(workspaceId: string, events: SesEventJob[]): Promise<SesEventResult> {
    await this.ready(workspaceId);
    const result: SesEventResult = { applied: 0, ignored: 0, failed: [], usage: [] };
    const deliveryIds: string[] = [];
    const settled: string[] = [];
    const days = new Map<string, { delivered: number; bounced: number; sent: number }>();
    for (const [index, job] of events.entries()) {
      let delta: ReturnType<ClientDO["applySesEvent"]>;
      try {
        const notice = await this.prepareEventWebhooks(workspaceId, job);
        delta = this.ctx.storage.transactionSync(() => this.applySesEvent(workspaceId, job, notice));
      } catch (err) {
        // Only this event rolls back; the rest of the group still commits.
        console.error("ClientDO: ses event failed, retrying", job.snsMessageId, describeError(err));
        result.failed.push(index);
        continue;
      }
      if (!delta) {
        result.ignored++;
        continue;
      }
      result.applied++;
      if (job.type !== "Open" && job.type !== "Click") settled.push(job.messageId);
      deliveryIds.push(...delta.deliveryIds);
      const day = utcDay(job.occurredAt);
      const usage = days.get(day) ?? { delivered: 0, bounced: 0, sent: 0 };
      usage.sent += delta.sent;
      usage.delivered += delta.delivered;
      usage.bounced += delta.bounced;
      days.set(day, usage);
    }
    this.mailChanged(settled);
    result.usage = [...days]
      .filter(([, u]) => u.delivered || u.bounced || u.sent)
      .map(([day, { sent, ...u }]) => ({ day, ...u, ...(sent ? { sent } : {}) }));
    // The rows are committed; a failed enqueue is picked up by the sweep, as for inbound mail.
    for (let i = 0; i < deliveryIds.length; i += 100) {
      const part = deliveryIds.slice(i, i + 100);
      try {
        await this.env.WEBHOOKS.sendBatch(part.map((deliveryId) => ({ body: { workspaceId, deliveryId } })));
      } catch (err) {
        console.error("ClientDO: event webhook enqueue failed", part.join(","), describeError(err));
      }
    }
    // The events are committed, so a failure here must not make the queue replay them.
    try {
      const alert = result.applied > 0 ? this.claimHealthAlert(events.some((e) => e.type === "Bounce" || e.type === "Complaint")) : null;
      if (alert) result.alert = alert;
    } catch (err) {
      console.error("ClientDO: health check failed", describeError(err));
    }
    return result;
  }

  // Writes the payload before the event's transaction, which cannot await. Null when no webhook wants this event.
  private async prepareEventWebhooks(workspaceId: string, job: SesEventJob): Promise<EventNotice | null> {
    const event = job.type === "Bounce" ? MESSAGE_BOUNCED : job.type === "Complaint" ? MESSAGE_COMPLAINED : null;
    if (!event || job.workspaceId !== workspaceId) return null;
    const row = this.db.select().from(schema.message).where(eq(schema.message.id, job.messageId)).get();
    if (!row || (row.sesMessageId && row.sesMessageId !== job.sesMessageId)) return null;
    const webhookIds = listWebhookRows(this.db, row.appId)
      .map(toWebhookView)
      .filter((w) => w.enabled && w.events.includes(event))
      .map((w) => w.id);
    if (webhookIds.length === 0) return null;
    // Personal mail never reaches an app integration.
    const sender = (await this.limitsOrThrow(workspaceId, { forSender: row.fromEmail ?? undefined })).senders[row.fromEmail ?? ""];
    if (!sender || sender.personal) return null;
    const payloadKey = r2Keys.eventPayload(workspaceId, row.id, event);
    await this.env.MAIL.put(
      payloadKey,
      JSON.stringify({
        messageId: row.id,
        from: row.fromEmail,
        to: row.toEmail,
        subject: row.subject,
        idempotencyKey: row.idempotencyKey,
        campaignId: row.campaignId,
        bounceType: job.bounceType ?? null,
        recipients: job.recipients,
        occurredAt: job.occurredAt,
      }),
    );
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + SWEEP_INTERVAL_MS);
    return { event, webhookIds, appId: row.appId, payloadKey };
  }

  // Must run inside transactionSync.
  private insertDeliveries(notice: EventNotice | null, messageId: string): string[] {
    if (!notice) return [];
    const now = Date.now();
    return notice.webhookIds.flatMap((webhookId) =>
      this.db
        .insert(schema.webhookDelivery)
        .values({ webhookId, appId: notice.appId, messageId, event: notice.event, payloadKey: notice.payloadKey, nextAttemptAt: now, createdAt: now, updatedAt: now })
        .onConflictDoNothing()
        .returning({ id: schema.webhookDelivery.id })
        .all()
        .map((r) => r.id),
    );
  }

  // Returns the usage this event adds, or null when it is ignored. Must run inside transactionSync.
  private applySesEvent(workspaceId: string, job: SesEventJob, notice: EventNotice | null): { delivered: number; bounced: number; sent: number; deliveryIds: string[] } | null {
    if (job.workspaceId !== workspaceId) return null;
    const row = this.db
      .select({
        sesMessageId: schema.message.sesMessageId,
        status: schema.message.status,
        campaignId: schema.message.campaignId,
        appId: schema.message.appId,
        fromEmail: schema.message.fromEmail,
        toEmail: schema.message.toEmail,
        opens: schema.message.opens,
        clicks: schema.message.clicks,
      })
      .from(schema.message)
      .where(eq(schema.message.id, job.messageId))
      .get();
    if (!row || (row.sesMessageId && row.sesMessageId !== job.sesMessageId)) return null;
    const detail = job.bounceType || job.link ? JSON.stringify({ bounceType: job.bounceType, bounceSubType: job.bounceSubType, diagnostic: job.diagnostic, link: job.link }) : null;
    const inserted = this.db
      .insert(schema.messageEvent)
      .values({
        messageId: job.messageId,
        type: job.type,
        snsMessageId: job.snsMessageId,
        recipient: job.recipients[0] ?? null,
        detail,
        occurredAt: job.occurredAt,
        createdAt: Date.now(),
      })
      .onConflictDoNothing({ target: schema.messageEvent.snsMessageId })
      .returning({ id: schema.messageEvent.id })
      .all();
    if (inserted.length === 0) return null;
    // Campaign counters move on the first event of each type for the message, not on every replay.
    const firstOf = (type: "Delivery" | "Bounce" | "Complaint") =>
      !this.db
        .select({ id: schema.messageEvent.id })
        .from(schema.messageEvent)
        .where(
          and(
            eq(schema.messageEvent.messageId, job.messageId),
            eq(schema.messageEvent.type, type),
            ne(schema.messageEvent.id, inserted[0].id),
          ),
        )
        .limit(1)
        .get();
    const usage = { delivered: 0, bounced: 0, sent: 0, deliveryIds: [] as string[] };
    // Any of these proves SES accepted the message. When the send consumer lost its markSent, the first one to arrive
    // marks the queued row sent (so the sweeper cannot re-send it) and counts it once. Rows the consumer already
    // marked sent or failed are left alone.
    if (!row.sesMessageId && row.status === "queued" && (job.type === "Send" || job.type === "Delivery" || job.type === "Bounce" || job.type === "Complaint")) {
      const now = Date.now();
      this.db
        .update(schema.message)
        .set({ sesMessageId: job.sesMessageId, status: "sent", sentAt: now, claimedUntil: null, error: null, updatedAt: now })
        .where(and(eq(schema.message.id, job.messageId), eq(schema.message.status, "queued")))
        .run();
      this.bump(row.campaignId, { sent: 1, queued: -1 });
      this.addRecipient(row, now);
      usage.sent = 1;
    }
    switch (job.type) {
      case "Send":
        break;
      case "Open":
        this.db
          .update(schema.message)
          .set({ opens: sql`${schema.message.opens} + 1` })
          .where(eq(schema.message.id, job.messageId))
          .run();
        if (row.opens === 0) this.bump(row.campaignId, { opened: 1 });
        break;
      case "Click":
        this.db
          .update(schema.message)
          .set({ clicks: sql`${schema.message.clicks} + 1` })
          .where(eq(schema.message.id, job.messageId))
          .run();
        if (row.clicks === 0) this.bump(row.campaignId, { clicked: 1 });
        break;
      case "Delivery":
        usage.delivered = 1;
        if (firstOf("Delivery")) this.bump(row.campaignId, { delivered: 1 });
        break;
      case "Bounce":
        usage.bounced = 1;
        if (firstOf("Bounce")) {
          this.bump(row.campaignId, { bounced: 1 });
          usage.deliveryIds.push(...this.insertDeliveries(notice, job.messageId));
          this.pauseIfUnhealthy(row.campaignId);
        }
        if (job.bounceType === "Permanent") for (const r of job.recipients) this.writeSuppression(r, "bounce", undefined, { appId: row.appId });
        break;
      case "Complaint":
        if (firstOf("Complaint")) {
          this.bump(row.campaignId, { complained: 1 });
          usage.deliveryIds.push(...this.insertDeliveries(notice, job.messageId));
          this.pauseIfUnhealthy(row.campaignId);
        }
        for (const r of job.recipients) this.writeSuppression(r, "complaint", undefined, { appId: row.appId });
        break;
    }
    return usage;
  }

  private writeSuppression(
    email: string,
    reason: SuppressionReason,
    stream?: Stream,
    meta?: Partial<Pick<BlockImportRow, "source" | "campaignRef" | "campaignName" | "createdAt">> & { appId?: string },
  ): void {
    // Widen on conflict: an all-streams row must never be narrowed by a later stream-scoped one.
    this.db
      .insert(schema.suppression)
      .values({ email: email.trim().toLowerCase(), reason, stream: stream ?? null, createdAt: Date.now(), ...meta })
      .onConflictDoUpdate({
        target: [schema.suppression.email, schema.suppression.reason],
        set: {
          stream: sql`CASE WHEN ${schema.suppression.stream} IS NULL OR excluded.stream IS NULL OR ${schema.suppression.stream} <> excluded.stream THEN NULL ELSE excluded.stream END`,
          createdAt: sql`min(${schema.suppression.createdAt}, excluded.created_at)`,
          // Two owners, or one unknown, make it nobody's: then no single app may lift it.
          appId: sql`CASE WHEN ${schema.suppression.appId} IS excluded.app_id THEN excluded.app_id ELSE NULL END`,
          source: sql`coalesce(${schema.suppression.source}, excluded.source)`,
          campaignRef: sql`coalesce(${schema.suppression.campaignRef}, excluded.campaign_ref)`,
          campaignName: sql`coalesce(${schema.suppression.campaignName}, excluded.campaign_name)`,
        },
      })
      .run();
  }

  async isSuppressed(workspaceId: string, email: string, stream: Stream, from?: string): Promise<boolean> {
    await this.ready(workspaceId);
    return this.suppressed(email.trim().toLowerCase(), stream, from ?? null);
  }

  // Opts out of marketing mail from the message's sending domain only. The domain comes from the stored message, never the request.
  async preferences(workspaceId: string, messageId: string): Promise<PreferenceView | null> {
    await this.ready(workspaceId);
    return preferencesOf(this.ctx.storage.sql, messageId);
  }
  async setPreferences(workspaceId: string, messageId: string, change: PreferenceChange, now = Date.now()): Promise<void> {
    await this.ready(workspaceId);
    this.campaignsChanged();
    this.ctx.storage.transactionSync(() => savePreferences(this.ctx.storage.sql, messageId, change, now));
  }
  async undoPreferences(workspaceId: string, messageId: string, now = Date.now()): Promise<boolean> {
    await this.ready(workspaceId);
    this.campaignsChanged();
    return this.ctx.storage.transactionSync(() => undoPreferences(this.ctx.storage.sql, messageId, now));
  }
  async listTopics(workspaceId: string, appId: string): Promise<TopicView[]> {
    await this.ready(workspaceId);
    return listTopicRows(this.ctx.storage.sql, appId);
  }
  async getTopic(workspaceId: string, id: string): Promise<TopicView | null> {
    await this.ready(workspaceId);
    return getTopicRow(this.ctx.storage.sql, id);
  }
  async createTopic(workspaceId: string, appId: string, input: TopicInput): Promise<TopicView> {
    await this.ready(workspaceId);
    return createTopicRow(this.ctx.storage.sql, appId, input);
  }
  async updateTopic(workspaceId: string, id: string, patch: TopicPatch): Promise<TopicView> {
    await this.ready(workspaceId);
    return updateTopicRow(this.ctx.storage.sql, id, patch);
  }
  async deleteTopic(workspaceId: string, id: string): Promise<void> {
    await this.ready(workspaceId);
    this.ctx.storage.transactionSync(() => deleteTopicRow(this.ctx.storage.sql, id));
  }
  async listPages(workspaceId: string, appId: string): Promise<PageSummary[]> {
    await this.ready(workspaceId);
    return listPageRows(this.ctx.storage.sql, appId);
  }
  async getPage(workspaceId: string, appId: string, kind: PageKind): Promise<PageState> {
    await this.ready(workspaceId);
    return pageState(this.ctx.storage.sql, appId, kind);
  }
  async savePage(workspaceId: string, appId: string, kind: PageKind, rev: number, content: EditorContent): Promise<{ rev: number }> {
    await this.ready(workspaceId);
    return savePageRow(this.ctx.storage.sql, appId, kind, rev, content);
  }
  async publishPage(workspaceId: string, appId: string, kind: PageKind, rev: number, html: string): Promise<void> {
    await this.ready(workspaceId);
    publishPageRow(this.ctx.storage.sql, appId, kind, rev, html);
  }
  async resetPage(workspaceId: string, appId: string, kind: PageKind, rev: number): Promise<void> {
    await this.ready(workspaceId);
    resetPageRow(this.ctx.storage.sql, appId, kind, rev);
  }
  async publishedPage(workspaceId: string, messageId: string, kind: PageKind): Promise<string | null> {
    await this.ready(workspaceId);
    return publishedPageOf(this.ctx.storage.sql, messageId, kind);
  }
  async listSuppressions(workspaceId: string, q: { prefix?: string; cursor?: string }): Promise<{ rows: SuppressionView[]; nextCursor: string | null }> {
    await this.ready(workspaceId);
    return listSuppressionRows(this.db, { prefix: q.prefix?.trim().toLowerCase(), cursor: q.cursor });
  }
  // Unsubscribe and complaint rows are kept: a recipient who opted out cannot be re-enabled from the console.
  async removeSuppression(workspaceId: string, email: string, reason: SuppressionReason, onlyApp: string | null): Promise<void> {
    await this.ready(workspaceId);
    if (reason !== "bounce" && reason !== "manual") throw new RelayError("recipient opted out");
    const where = suppressionKey(email.trim().toLowerCase(), reason);
    this.ctx.storage.transactionSync(() => {
      const row = this.db.select({ appId: schema.suppression.appId }).from(schema.suppression).where(where).get();
      if (!row) throw new RelayError("not found");
      if (onlyApp !== null && row.appId !== onlyApp) throw new RelayError("forbidden");
      this.db.delete(schema.suppression).where(where).run();
    });
  }
  async refreshLimits(workspaceId: string): Promise<WorkspaceLimits> {
    await this.ready(workspaceId);
    return this.loadLimits(workspaceId);
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    // A failed automation pass must not stop the sweep. It retries on the next alarm.
    const outcome = await this.runDueAutomations(now).catch((err: unknown) => {
      console.error("ClientDO: automation pass failed", describeError(err));
      return { sent: 0, skipped: 0, more: false, blocked: true };
    });
    await this.sweepQueued(now);
    await this.resumeDailyPaused(now).catch((err: unknown) => console.error("ClientDO: daily resume failed", describeError(err)));
    await this.scheduleAlarmAt(nextAutomationAlarm(this.ctx.storage.sql, now, outcome));
    await this.scheduleAlarmAt(await this.readPastMail(now));
  }

  // Fills Audience from mail older than contacts, one step per alarm. Returns when to go on, or null when done.
  private async readPastMail(now: number): Promise<number | null> {
    if (!pastMailLeft(this.ctx.storage)) return null;
    try {
      const workspaceId = this.ctx.storage.kv.get<string>("workspace_id");
      if (!workspaceId) return null;
      const shared = await addressIds(this.env, workspaceId, "shared");
      return addPastMailContacts(this.ctx.storage, shared, now) ? now + 1000 : null;
    } catch (err) {
      console.error("ClientDO: adding contacts from past mail failed", describeError(err));
      return now + SWEEP_INTERVAL_MS;
    }
  }

  // Attachments of messages that will never send (suppressed, or failed with no retry left) are dropped from R2 after a week.
  // shortcut: runs on the alarm sweep only, so a quiet workspace keeps its old objects until its next alarm. Upgrade: a daily alarm of its own.
  private async sweepAttachments(now: number): Promise<number> {
    const rows = this.db
      .select({ id: schema.attachment.id, r2Key: schema.attachment.r2Key })
      .from(schema.attachment)
      .innerJoin(schema.message, eq(schema.attachment.messageId, schema.message.id))
      .where(
        and(
          inArray(schema.message.status, ["suppressed", "failed"]),
          lt(schema.message.createdAt, now - ATTACHMENT_TTL_MS),
        ),
      )
      .limit(SWEEP_BATCH)
      .all();
    if (rows.length === 0) return 0;
    // R2 first: if the row delete fails, the next sweep only re-deletes keys that are already gone.
    await this.env.MAIL.delete(rows.map((row) => row.r2Key));
    this.db
      .delete(schema.attachment)
      .where(inArray(schema.attachment.id, rows.map((row) => row.id)))
      .run();
    if (rows.length === SWEEP_BATCH) await this.ctx.storage.setAlarm(now + SWEEP_INTERVAL_MS);
    return rows.length;
  }
  // Workspace comes only from the KV binding. Unbound: nothing to sweep, and no reschedule.
  async sweepQueued(now = Date.now()): Promise<{ requeued: number; expired: number }> {
    const workspaceId = this.ctx.storage.kv.get<string>("workspace_id");
    if (workspaceId === undefined) {
      console.error("ClientDO: sweeper ran before any workspace was bound");
      return { requeued: 0, expired: 0 };
    }
    await this.ready(workspaceId);
    const expired = this.ctx.storage.transactionSync(() => {
      const rows = this.db
        .update(schema.message)
        .set({ status: "failed", error: "expired after 24h in queue", updatedAt: now })
        .where(and(eq(schema.message.status, "queued"), lt(schema.message.createdAt, now - EXPIRE_MS)))
        .returning({ campaignId: schema.message.campaignId })
        .all();
      const perCampaign = new Map<string, number>();
      for (const r of rows) if (r.campaignId) perCampaign.set(r.campaignId, (perCampaign.get(r.campaignId) ?? 0) + 1);
      for (const [campaignId, n] of perCampaign) this.bump(campaignId, { queued: -n, failed: n });
      return rows.length;
    });
    if (expired > 0) this.changed("mail");
    const stale = this.db
      .select({ id: schema.message.id })
      .from(schema.message)
      .where(
        and(
          eq(schema.message.status, "queued"),
          lt(schema.message.updatedAt, now - STALE_MS),
          or(isNull(schema.message.claimedUntil), lt(schema.message.claimedUntil, now)),
        ),
      )
      .orderBy(schema.message.createdAt)
      .limit(SWEEP_BATCH)
      .all();
    this.ctx.storage.transactionSync(() =>
      this.db
        .update(schema.webhookDelivery)
        .set({ status: "failed", lastError: "expired", claimedUntil: null, updatedAt: now })
        .where(
          and(
            eq(schema.webhookDelivery.status, "pending"),
            sql`max(${schema.webhookDelivery.createdAt}, coalesce(${schema.webhookDelivery.retriedAt}, 0)) < ${now - EXPIRE_MS}`,
          ),
        )
        .run(),
    );
    await this.sweepAttachments(now);
    const unused = expireUploads(this.db, now, SWEEP_BATCH);
    if (unused.length > 0) await this.env.MAIL.delete(unused);
    const staleDeliveries = this.db
      .select({ id: schema.webhookDelivery.id })
      .from(schema.webhookDelivery)
      .where(
        and(
          eq(schema.webhookDelivery.status, "pending"),
          lt(schema.webhookDelivery.updatedAt, now - STALE_MS),
          // Late attempts wait up to an hour, longer than STALE_MS.
          lte(schema.webhookDelivery.nextAttemptAt, now),
          or(isNull(schema.webhookDelivery.claimedUntil), lt(schema.webhookDelivery.claimedUntil, now)),
        ),
      )
      .orderBy(schema.webhookDelivery.createdAt)
      .limit(SWEEP_BATCH)
      .all();
    // Before the enqueue loops: if sendBatch keeps throwing past the alarm retries, the next sweep is still scheduled.
    if (stale.length > 0 || staleDeliveries.length > 0) await this.ctx.storage.setAlarm(now + SWEEP_INTERVAL_MS);
    for (let i = 0; i < stale.length; i += SWEEP_CHUNK) {
      const ids = stale.slice(i, i + SWEEP_CHUNK).map((row) => row.id);
      await this.env.SEND.sendBatch(ids.map((messageId) => ({ body: { workspaceId, messageId } })));
      // Per chunk, after its enqueue: a throw in a later chunk leaves the sent ones fresh for the next run.
      // One update per id: DO SQL caps bound parameters per query, so an IN list of 100 would not fit.
      this.ctx.storage.transactionSync(() => {
        for (const id of ids) this.db.update(schema.message).set({ updatedAt: now }).where(eq(schema.message.id, id)).run();
      });
    }
    for (let i = 0; i < staleDeliveries.length; i += SWEEP_CHUNK) {
      const ids = staleDeliveries.slice(i, i + SWEEP_CHUNK).map((row) => row.id);
      await this.env.WEBHOOKS.sendBatch(ids.map((deliveryId) => ({ body: { workspaceId, deliveryId } })));
      this.ctx.storage.transactionSync(() => {
        for (const id of ids) this.db.update(schema.webhookDelivery).set({ updatedAt: now }).where(eq(schema.webhookDelivery.id, id)).run();
      });
    }
    const queuedLeft = this.db
      .select({ id: schema.message.id })
      .from(schema.message)
      .where(eq(schema.message.status, "queued"))
      .limit(1)
      .get();
    const pendingLeft = this.db
      .select({ id: schema.webhookDelivery.id })
      .from(schema.webhookDelivery)
      .where(eq(schema.webhookDelivery.status, "pending"))
      .limit(1)
      .get();
    if (queuedLeft || pendingLeft) await this.ctx.storage.setAlarm(now + SWEEP_INTERVAL_MS);
    return { requeued: stale.length, expired };
  }

  // The one rule for every path that reads limits. The snapshot lives in KV, so a stale copy survives eviction and a D1 outage; with no copy
  // and no D1 answer this throws "limits unavailable" (503) and never guesses. Queued mail is never failed for an outage: a campaign run step
  // throws so its Workflow retries, a send claim answers busy for 60 seconds, and an automation pass defers its runs.
  private async limitsOrThrow(workspaceId: string, { forSender }: { forSender?: string } = {}): Promise<WorkspaceLimits> {
    const cached = this.ctx.storage.kv.get<WorkspaceLimits>(LIMITS_KEY);
    const age = cached ? Date.now() - cached.fetchedAt : Infinity;
    const senderMiss = forSender !== undefined && !cached?.senders[forSender];
    const fromSnapshot = (snapshot: WorkspaceLimits) => ({ ...snapshot, postalAddress: snapshot.postalAddress ?? null, country: snapshot.country ?? "CA" });
    if (cached && age < LIMITS_TTL_MS && !(senderMiss && age > SENDER_RETRY_MS)) return fromSnapshot(cached);
    try {
      return await this.loadLimits(workspaceId);
    } catch (err) {
      console.error("ClientDO: failed to reload workspace limits, using the cached snapshot", describeError(err));
      // A sender the old snapshot lacks may be newly verified: answer "unavailable", never a false "not verified".
      if (!cached || senderMiss) throw new RelayError("limits unavailable");
      return fromSnapshot(cached);
    }
  }

  private async loadLimits(workspaceId: string): Promise<WorkspaceLimits> {
    const snapshot = await loadWorkspaceLimits(this.env, workspaceId);
    this.ctx.storage.kv.put(LIMITS_KEY, snapshot);
    return snapshot;
  }

  async domainUsage(workspaceId: string, domain: string) {
    await this.ready(workspaceId);
    return domainUsage(this.ctx.storage.sql, domain);
  }

  async detachDomain(workspaceId: string, domain: string) {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => detachDomainSenders(this.ctx.storage.sql, domain, Date.now()));
  }

  // Each batch commits its rows before its R2 objects go, so a failed object delete leaves an orphan, never a row with no object.
  // A raw letter goes only when no message or failed-inbound row still points at it, and only keys under this workspace's prefix.
  async deleteDomainHistory(workspaceId: string, domain: string): Promise<{ messages: number; objects: number }> {
    await this.ready(workspaceId);
    const sql = this.ctx.storage.sql;
    let messages = 0;
    let objects = 0;
    for (;;) {
      const batch = historyBatch(sql, domain);
      if (batch.ids.length === 0) break;
      this.ctx.storage.transactionSync(() => deleteHistoryRows(sql, batch.ids));
      this.changed("mail");
      objects += await this.dropHistory(workspaceId, batch);
      messages += batch.ids.length;
    }
    for (;;) {
      const batch = failureBatch(sql, domain);
      if (batch.ids.length === 0) return { messages, objects };
      this.ctx.storage.transactionSync(() => deleteFailureRows(sql, batch.ids));
      objects += await this.dropHistory(workspaceId, { keys: [], rawKeys: batch.rawKeys });
    }
  }

  private async ready(workspaceId: string): Promise<void> {
    this.bind(workspaceId);
    if (this.migrateError) {
      try {
        await recordDoState(this.env, workspaceId, { doMigrateError: this.migrateError.message });
      } catch (err) {
        console.error("ClientDO: failed to record migrate error in D1", describeError(err));
      }
      throw new Error("workspace storage migration failed");
    }
    await this.reportVersion(workspaceId);
  }

  // D1 is written once per schema version per DO: KV remembers what was last reported.
  // A D1 failure must not block sends, so KV stays unset and the next call retries.
  private async reportVersion(workspaceId: string): Promise<void> {
    const version = CLIENT_MIGRATIONS.length;
    if (this.ctx.storage.kv.get<number>("reported_version") === version) return;
    try {
      // false: no profile row yet (or no workspace), so nothing is reported and KV stays unset for a retry.
      if (!(await recordDoState(this.env, workspaceId, { doSchemaVersion: version, doMigrateError: null }))) return;
    } catch (err) {
      console.error("ClientDO: failed to report schema version to D1", describeError(err));
      return;
    }
    this.ctx.storage.kv.put("reported_version", version);
    if (pastMailLeft(this.ctx.storage)) await this.scheduleAlarmAt(Date.now() + 1000);
  }

  // Named ids (idFromName) are checked against their name. Unnamed ids fall back to the KV binding, which the alarm reads.
  private bind(workspaceId: string): void {
    const name = this.ctx.id.name;
    if (name !== undefined && name !== workspaceId) throw new Error("workspace mismatch");
    const bound = this.ctx.storage.kv.get<string>("workspace_id");
    if (bound === undefined) this.ctx.storage.kv.put("workspace_id", workspaceId);
    else if (bound !== workspaceId) throw new Error("workspace mismatch");
  }

  // Marketing mail is also refused when the recipient opted out of this sending domain or of the email's topic. Other streams ignore both.
  private suppressed(email: string, stream: Stream, from: string | null = null, topicId: string | null = null): boolean {
    if (stream === "marketing" && topicId !== null && topicRefuses(this.ctx.storage.sql, email, topicId)) return true;
    if (
      stream === "marketing" &&
      from !== null &&
      this.db
        .select({ email: schema.marketingOptout.email })
        .from(schema.marketingOptout)
        .where(and(eq(schema.marketingOptout.email, email), eq(schema.marketingOptout.domain, brandDomain(from))))
        .get() !== undefined
    ) {
      return true;
    }
    return (
      this.db
        .select({ email: schema.suppression.email })
        .from(schema.suppression)
        .where(
          and(
            eq(schema.suppression.email, email),
            or(isNull(schema.suppression.stream), eq(schema.suppression.stream, stream)),
          ),
        )
        .get() !== undefined
    );
  }

  // Call inside a transactionSync: the count and the insert it guards must not interleave.
  private monthUsed(now: number): number {
    return this.sentSince(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1));
  }
  // The daily limit counts from the start of the UTC day, the same clock as the monthly one.
  private dayUsed(now: number): number {
    return this.sentSince(utcDayStart(now));
  }
  private sentSince(start: number): number {
    const used = this.db
      .select({ n: sql<number>`count(*)` })
      .from(schema.message)
      .where(
        // Imported history has no from_email; only sends count against the quota.
        and(
          eq(schema.message.direction, "out"),
          isNotNull(schema.message.fromEmail),
          inArray(schema.message.status, ["queued", "sent"]),
          gte(schema.message.createdAt, start),
        ),
      )
      .get();
    return used?.n ?? 0;
  }
  private campaignHead(id: string): { status: string; runSeq: number } | undefined {
    return this.ctx.storage.sql
      .exec<{ status: string; runSeq: number }>("SELECT status, run_seq AS runSeq FROM campaign WHERE id = ?", id)
      .toArray()[0];
  }
  private findByKey(appId: string, key: string): SendResult | undefined {
    const row = this.db
      .select({ id: schema.message.id, status: schema.message.status })
      .from(schema.message)
      .where(and(eq(schema.message.appId, appId), eq(schema.message.idempotencyKey, key)))
      .get();
    return row ? { messageId: row.id, status: row.status as SendResult["status"], duplicate: true } : undefined;
  }
  async renderTemplate(workspaceId: string, appId: string, templateId: string, values: Record<string, string>): Promise<RenderedTemplate> {
    await this.ready(workspaceId);
    const rendered = this.renderOrRefuse(appId, templateId, values);
    if (rendered === "missing") return fail("template not found");
    if (rendered === "disabled") return fail("template disabled");
    return rendered;
  }
  // The automation pass maps these to its own skip codes, so it takes the outcome, not a throw.
  private renderOrRefuse(appId: string, templateId: string, values: Record<string, string>): RenderedTemplate | "missing" | "disabled" {
    const tpl = getTemplateRow(this.ctx.storage.sql, templateId);
    if (!tpl || tpl.appId !== appId) return "missing";
    if (!tpl.enabled) return "disabled";
    return {
      subject: renderMerge(tpl.subject, values, "subject"),
      html: renderMerge(tpl.html, values, "html"),
      text: renderMerge(tpl.text, values, "text"),
      hasUnsubscribe: hasMergeToken(tpl.html, "unsubscribe_url") || hasMergeToken(tpl.text, "unsubscribe_url"),
      replyTo: savedReplyTo(this.ctx.storage.sql, "template", tpl.id) ?? undefined,
    };
  }
  async setAudienceHook(workspaceId: string, appId: string, input: AudienceHookInput): Promise<{ secret: string | null }> {
    await this.ready(workspaceId);
    return setAudienceHookRow(this.env, this.ctx.storage, workspaceId, appId, input);
  }
  async getAudienceHook(workspaceId: string, appId: string): Promise<AudienceHookView | null> {
    await this.ready(workspaceId);
    return audienceHookView(this.ctx.storage.sql, appId);
  }
  async deleteAudienceHook(workspaceId: string, appId: string): Promise<boolean> {
    await this.ready(workspaceId);
    return this.ctx.storage.transactionSync(() => deleteAudienceHookRow(this.ctx.storage.sql, appId));
  }
  async audienceCall(workspaceId: string, campaignId: string, runSeq: number): Promise<HookCall | "stale" | "no_hook"> {
    await this.ready(workspaceId);
    return audienceCallFor(this.env, this.ctx.storage, workspaceId, campaignId, runSeq);
  }
  private runIsLive(id: string, runSeq: number): boolean {
    const head = this.campaignHead(id);
    return head !== undefined && head.status === "sending" && head.runSeq === runSeq;
  }

  private healthTotals(campaignId: string | null, now: number): { own: Totals | null; recent: Totals; live: Totals[]; combined: Totals; api: Totals[] } {
    const sql = this.ctx.storage.sql;
    const own = campaignId ? (sql.exec<Totals>("SELECT sent, bounced, complained FROM campaign WHERE id = ?", campaignId).toArray()[0] ?? null) : null;
    const recent = sql
      .exec<Totals>(
        "SELECT COALESCE(SUM(sent), 0) AS sent, COALESCE(SUM(bounced), 0) AS bounced, COALESCE(SUM(complained), 0) AS complained FROM campaign WHERE COALESCE(finished_at, started_at, created_at) >= ?",
        now - HEALTH_WINDOW_MS,
      )
      .one();
    // Judged one by one, never added to the window: old healthy volume must not dilute a bad rate, so these can only add a hold.
    const live = sql.exec<Totals>("SELECT sent, bounced, complained FROM campaign WHERE status IN ('sending', 'paused')").toArray();
    // Window plus live campaigns together, so many small old live campaigns cannot hide a bad combined rate behind the sample minimum.
    const combined = sql
      .exec<Totals>(
        "SELECT COALESCE(SUM(sent), 0) AS sent, COALESCE(SUM(bounced), 0) AS bounced, COALESCE(SUM(complained), 0) AS complained FROM campaign WHERE status IN ('sending', 'paused') OR COALESCE(finished_at, started_at, created_at) >= ?",
        now - HEALTH_WINDOW_MS,
      )
      .one();
    // Mail sent outside a campaign, judged per app and all together. Never added to the campaign totals: healthy volume must not dilute them.
    // shortcut: scans a week of sent rows per marketing claim, keep counters when daily volume reaches the tens of thousands.
    const perApp = sql
      .exec<Totals>(
        `SELECT COUNT(*) AS sent,
           COALESCE(SUM(EXISTS (SELECT 1 FROM message_event e WHERE e.message_id = m.id AND e.type = 'Bounce')), 0) AS bounced,
           COALESCE(SUM(EXISTS (SELECT 1 FROM message_event e WHERE e.message_id = m.id AND e.type = 'Complaint')), 0) AS complained
         FROM message m WHERE m.status = 'sent' AND m.created_at >= ? AND m.campaign_id IS NULL AND m.direction = 'out' GROUP BY m.app_id`,
        now - HEALTH_WINDOW_MS,
      )
      .toArray();
    const all = perApp.reduce((a, b) => ({ sent: a.sent + b.sent, bounced: a.bounced + b.bounced, complained: a.complained + b.complained }), { sent: 0, bounced: 0, complained: 0 });
    return { own, recent, live, combined, api: [...perApp, all] };
  }

  // Every total that is judged, the campaign's own first.
  private judged({ own, recent, live, combined, api }: ReturnType<ClientDO["healthTotals"]>): Totals[] {
    return [...(own ? [own] : []), recent, combined, ...live, ...api];
  }

  // Why marketing sends are held, or null. The campaign's own rate, the workspace's recent rate and any live campaign's rate all count; a super admin's override ends the hold for a day.
  private healthBlock(campaignId: string | null, now = Date.now()): PauseReason | null {
    const until = this.ctx.storage.kv.get<number>(HEALTH_OVERRIDE_KEY);
    if (until && until > now) return null;
    return holdReason(this.judged(this.healthTotals(campaignId, now)));
  }

  async healthSummary(workspaceId: string, now = Date.now()) {
    await this.ready(workspaceId);
    const totals = this.healthTotals(null, now);
    const until = this.ctx.storage.kv.get<number>(HEALTH_OVERRIDE_KEY);
    const overrideUntil = until && until > now ? until : null;
    const judged = this.judged(totals);
    const { level, reason } = healthVerdict(judged);
    const reviewAt = level === "hold" ? (this.ctx.storage.kv.get<number>(HEALTH_REVIEW_KEY) ?? null) : null;
    return { ...totals.recent, level, reason, rates: worstRates(judged), overrideUntil, reviewAt };
  }

  // Remembers the new level before anyone is told, so two event batches never announce it twice.
  private claimHealthAlert(urgent: boolean, now = Date.now()): HealthAlert | null {
    const kv = this.ctx.storage.kv;
    if (!urgent && now - (kv.get<number>(HEALTH_CHECKED_KEY) ?? 0) < HEALTH_CHECK_MS) return null;
    kv.put(HEALTH_CHECKED_KEY, now);
    const judged = this.judged(this.healthTotals(null, now));
    const { level, reason } = healthVerdict(judged);
    const rates = worstRates(judged);
    const { notice, alert } = nextNotice(kv.get<HealthNotice>(HEALTH_NOTICE_KEY), level, now);
    if (notice) kv.put(HEALTH_NOTICE_KEY, notice);
    return alert && level !== "ok" && reason && rates ? { level, reason, rates } : null;
  }

  // Nobody could be told: forget the notice, so the next check announces it again.
  async releaseHealthAlert(workspaceId: string): Promise<void> {
    await this.ready(workspaceId);
    this.ctx.storage.kv.delete(HEALTH_NOTICE_KEY);
    this.ctx.storage.kv.delete(HEALTH_CHECKED_KEY);
  }

  async requestHealthReview(workspaceId: string, now = Date.now()): Promise<"asked" | "already" | "not_held"> {
    await this.ready(workspaceId);
    if (!this.healthBlock(null, now)) return "not_held";
    const last = this.ctx.storage.kv.get<number>(HEALTH_REVIEW_KEY);
    if (last && now - last < HEALTH_REVIEW_MS) return "already";
    this.ctx.storage.kv.put(HEALTH_REVIEW_KEY, now);
    return "asked";
  }

  async setHealthOverride(workspaceId: string, on: boolean, now = Date.now()): Promise<number | null> {
    await this.ready(workspaceId);
    if (!on) {
      this.ctx.storage.kv.delete(HEALTH_OVERRIDE_KEY);
      return null;
    }
    const until = now + HEALTH_OVERRIDE_MS;
    this.ctx.storage.kv.put(HEALTH_OVERRIDE_KEY, until);
    this.ctx.storage.kv.delete(HEALTH_REVIEW_KEY);
    return until;
  }

  // Messages already queued are held at claim time; this stops the run from enqueuing more. Must run inside transactionSync.
  private pauseIfUnhealthy(campaignId: string | null): void {
    const reason = this.healthBlock(campaignId);
    if (reason && campaignId) console.warn(`ClientDO: campaign ${campaignId} auto-paused: ${reason}`);
    this.campaignsChanged();
    if (reason && campaignId) this.ctx.storage.sql.exec("UPDATE campaign SET status = 'paused', error = ?, updated_at = ? WHERE id = ? AND status = 'sending'", reason, Date.now(), campaignId);
  }

  // The daily limit is a pause that ends by itself: the alarm wakes at the next UTC day and resumes the campaign.
  private async pauseForLimit(id: string, runSeq: number, reason: "quota_exceeded" | "daily_limit", now: number): Promise<void> {
    this.pauseRun(id, runSeq, reason, now);
    if (reason === "daily_limit") await this.scheduleAlarmAt(utcDayStart(now) + DAY_MS + DAILY_RESUME_SLACK_MS);
  }

  private async resumeDailyPaused(now: number): Promise<void> {
    const workspaceId = this.ctx.storage.kv.get<string>("workspace_id");
    if (workspaceId === undefined) return;
    const sql = this.ctx.storage.sql;
    const stopped = sql.exec<{ id: string; stoppedAt: number }>("SELECT id, updated_at AS stoppedAt FROM campaign WHERE status = 'paused' AND error = 'daily_limit'").toArray();
    for (const { id, stoppedAt } of stopped) {
      if (stoppedAt >= utcDayStart(now)) {
        await this.scheduleAlarmAt(utcDayStart(now) + DAY_MS + DAILY_RESUME_SLACK_MS);
        continue;
      }
      let runSeq: number;
      try {
        runSeq = this.ctx.storage.transactionSync(() => this.resumeHead(id).runSeq);
      } catch (err) {
        // A hold or a vanished campaign: leave it paused with the reason that now applies, for a person to resume.
        const code = codeOf(err);
        if (code) sql.exec("UPDATE campaign SET error = ? WHERE id = ? AND status = 'paused'", code, id);
        continue;
      }
      try {
        await this.env.CAMPAIGNS.create({ id: `${id}-${runSeq}`, params: { workspaceId, campaignId: id, runSeq, at: 0 } });
      } catch (err) {
        console.error("ClientDO: daily resume could not start run", id, describeError(err));
        this.pauseRun(id, runSeq, "daily_limit", now);
        await this.scheduleAlarmAt(now + SWEEP_INTERVAL_MS);
      }
    }
  }

  // Pauses only the run that is still sending: a newer run or a manual pause stays as it is.
  private pauseRun(id: string, runSeq: number, error: string | null, now: number): void {
    this.ctx.storage.transactionSync(() => {
      this.campaignsChanged();
      this.ctx.storage.sql.exec(
        "UPDATE campaign SET status = 'paused', error = ?, updated_at = ? WHERE id = ? AND status = 'sending' AND run_seq = ?",
        error,
        now,
        id,
        runSeq,
      );
    });
  }

  // Null means the run was paused here and the caller reports it stopped.
  private async runGate(workspaceId: string, id: string, runSeq: number, campaign: { appId: string; fromEmail: string | null }, now: number) {
    const limits = await this.limitsOrThrow(workspaceId, { forSender: campaign.fromEmail ?? undefined });
    const stopped = sendingStop(limits);
    if (stopped) {
      this.pauseRun(id, runSeq, stopped, now);
      return null;
    }
    // A resumed campaign that is still over the limit stops at its first chunk, not at the next bounce.
    const unhealthy = this.healthBlock(id, now);
    if (unhealthy) {
      this.pauseRun(id, runSeq, unhealthy, now);
      return null;
    }
    const sender = limits.senders[campaign.fromEmail ?? ""];
    if (!sender || sender.appId !== campaign.appId) {
      this.pauseRun(id, runSeq, "sender_not_verified", now);
      return null;
    }
    const rate = sesSendRate(this.env, sender.sesRegion);
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(now + SWEEP_INTERVAL_MS);
    return { limits, sender, rate };
  }

  // One page of a hook run. Replays are safe: rows are found by key, and the cursor moves only when p === n.
  async campaignHookPage(
    workspaceId: string,
    id: string,
    runSeq: number,
    n: number,
    page: AudiencePage,
    now = Date.now(),
  ): Promise<{ state: "more" | "done" | "stopped"; enqueued: number; paceMs: number }> {
    await this.ready(workspaceId);
    const sql = this.ctx.storage.sql;
    let enqueued = 0;
    const stopped = () => ({ state: "stopped" as const, enqueued, paceMs: 0 });
    const live = () => this.runIsLive(id, runSeq);
    if (!live()) return stopped();
    const campaign = sql
      .exec<{ appId: string; fromEmail: string | null; subject: string; postalAddress: string | null; topicId: string | null; cursor: string | null }>(
        "SELECT app_id AS appId, from_email AS fromEmail, subject, postal_address AS postalAddress, topic_id AS topicId, cursor FROM campaign WHERE id = ?",
        id,
      )
      .one();
    const ingested = parseHookCursor(campaign.cursor).p;
    if (ingested > n) return { state: "more", enqueued: 0, paceMs: 0 };
    if (ingested < n) throw new Error("page out of order");
    const gate = await this.runGate(workspaceId, id, runSeq, campaign, now);
    if (!gate) return stopped();
    const { limits, sender, rate } = gate;
    const policy = consentPolicy(limits.country, now);
    const seen = new Set<string>();
    const rows: EnqueueRow[] = [];
    for (const r of page.recipients) {
      if (seen.has(r.email)) continue;
      seen.add(r.email);
      rows.push({
        email: r.email,
        firstName: r.firstName ?? null,
        lastName: r.lastName ?? null,
        data: r.data,
        lapsed: r.consent === "implied" && r.consentAt < policy.purchaseCutoff,
      });
    }
    for (let i = 0; i < rows.length; i += ENQUEUE_BATCH) {
      if (!live()) return stopped();
      const batch = await this.enqueueRecipients(
        { workspaceId, id, runSeq, appId: campaign.appId, fromEmail: campaign.fromEmail, subject: campaign.subject, postalAddress: campaign.postalAddress, topicId: campaign.topicId, replyTo: savedReplyTo(sql, "campaign", id), cursor: "", limits, sender, rate, now, offset: enqueued },
        rows.slice(i, i + ENQUEUE_BATCH),
      );
      // Counted per batch: a row already held by an earlier page or run is not new, and a stop mid-page keeps the rows made so far.
      if (batch.created > 0) sql.exec("UPDATE campaign SET recipients = recipients + ?, updated_at = ? WHERE id = ? AND run_seq = ?", batch.created, now, id, runSeq);
      enqueued += batch.queued;
      if (batch.limitHit) {
        await this.pauseForLimit(id, runSeq, batch.limitHit, now);
        return stopped();
      }
    }
    // A pause during the batches leaves the cursor on this page: the resumed run refetches it and finds its rows by key.
    const finished = this.ctx.storage.transactionSync((): boolean | null => {
      if (!live() || parseHookCursor(sql.exec<{ cursor: string | null }>("SELECT cursor FROM campaign WHERE id = ?", id).one().cursor).p !== n) return null;
      const last = page.nextCursor === null;
      sql.exec(
        "UPDATE campaign SET cursor = ?, updated_at = ? WHERE id = ? AND run_seq = ?",
        encodeHookCursor(n + 1, page.nextCursor),
        now,
        id,
        runSeq,
      );
      this.campaignsChanged();
      if (last) sql.exec("UPDATE campaign SET status = 'sent', finished_at = ?, updated_at = ? WHERE id = ? AND run_seq = ?", now, now, id, runSeq);
      return last;
    });
    if (finished === null) return stopped();
    return finished ? { state: "done", enqueued, paceMs: 0 } : { state: "more", enqueued, paceMs: Math.ceil(enqueued / rate) * 1000 };
  }
  // A row that lapsed is stored as suppressed.
  private async enqueueRecipients(
    ctx: EnqueueCtx,
    rows: EnqueueRow[],
  ): Promise<{ handled: number; created: number; queued: number; lastEmail: string; limitHit: "quota_exceeded" | "daily_limit" | null }> {
    const queue: string[] = [];
    let handled = 0;
    let created = 0;
    let lastEmail = ctx.cursor;
    let limitHit: "quota_exceeded" | "daily_limit" | null = null;
    this.ctx.storage.transactionSync(() => {
      let used = this.monthUsed(ctx.now);
      let usedToday = this.dayUsed(ctx.now);
      const dailyQuota = ctx.limits.dailyQuota ?? 0;
      for (const r of rows) {
        const key = `campaign:${ctx.id}:${r.email}`;
        const existing = this.findByKey(ctx.appId, key);
        if (existing) {
          if (existing.status === "queued") queue.push(existing.messageId);
        } else {
          if (ctx.limits.monthlyQuota > 0 && used >= ctx.limits.monthlyQuota) {
            limitHit = "quota_exceeded";
            break;
          }
          if (dailyQuota > 0 && usedToday >= dailyQuota) {
            limitHit = "daily_limit";
            break;
          }
          const values = contactValues(r, ctx.postalAddress ?? "");
          const suppressed = r.lapsed === true || this.suppressed(r.email, "marketing", ctx.fromEmail, ctx.topicId);
          const messageId = newId("msg");
          this.db
            .insert(schema.message)
            .values({
              id: messageId,
              appId: ctx.appId,
              direction: "out",
              stream: "marketing",
              status: suppressed ? "suppressed" : "queued",
              error: r.lapsed === true ? "consent_lapsed" : null,
              idempotencyKey: key,
              event: "campaign",
              campaignId: ctx.id,
              topicId: ctx.topicId,
              fromEmail: ctx.fromEmail,
              fromName: ctx.sender.name,
              replyTo: ctx.replyTo ?? ctx.sender.replyTo ?? null,
              sesRegion: ctx.sender.sesRegion,
              toEmail: r.email,
              subject: renderMerge(ctx.subject, values, "subject"),
              text: null,
              htmlKey: null,
              threadId: newId("thr"),
              mergeData: JSON.stringify({ email: r.email, firstName: r.firstName, lastName: r.lastName, data: r.data }),
              createdAt: ctx.now,
              updatedAt: ctx.now,
            })
            .run();
          created += 1;
          if (suppressed) this.bump(ctx.id, { suppressed: 1 });
          else {
            used += 1;
            usedToday += 1;
            queue.push(messageId);
            this.bump(ctx.id, { queued: 1 });
          }
        }
        lastEmail = r.email;
        handled += 1;
      }
    });
    const jobs = queue.map((messageId, i) => ({ body: { workspaceId: ctx.workspaceId, messageId }, delaySeconds: Math.floor((ctx.offset + i) / ctx.rate) }));
    if (jobs.length > 0) await this.env.SEND.sendBatch(jobs);
    return { handled, created, queued: queue.length, lastEmail, limitHit };
  }

  async createAutomation(workspaceId: string, appId: string, input: AutomationInput): Promise<AutomationView> {
    await this.ready(workspaceId);
    return createAutomationRow(this.ctx.storage.sql, appId, input);
  }

  async listAutomations(workspaceId: string, appId?: string): Promise<AutomationView[]> {
    await this.ready(workspaceId);
    return listAutomationRows(this.ctx.storage.sql, appId);
  }

  async updateAutomation(workspaceId: string, id: string, patch: AutomationPatch): Promise<AutomationView> {
    await this.ready(workspaceId);
    return updateAutomationRow(this.ctx.storage.sql, id, patch);
  }

  async setAutomationEnabled(workspaceId: string, id: string, on: boolean, postalAddress: string | null) {
    await this.ready(workspaceId);
    const result = setAutomationEnabledRow(this.ctx.storage.sql, id, on, postalAddress);
    if (on) await this.scheduleAlarmAt(earliestDue(this.ctx.storage.sql));
    return result;
  }

  async deleteAutomation(workspaceId: string, id: string): Promise<void> {
    await this.ready(workspaceId);
    deleteAutomationRow(this.ctx.storage.sql, id);
  }

  // Bound workspace only: the alarm has no id of its own, so an unbound DO has no automations to run.
  async runDueAutomations(now = Date.now()): Promise<{ sent: number; skipped: number; more: boolean; blocked: boolean }> {
    const workspaceId = this.ctx.storage.kv.get<string>("workspace_id");
    if (workspaceId === undefined) return { sent: 0, skipped: 0, more: false, blocked: false };
    await this.ready(workspaceId);
    let limits: WorkspaceLimits;
    try {
      limits = await this.limitsOrThrow(workspaceId);
    } catch (err) {
      if (codeOf(err) === "limits unavailable") return { sent: 0, skipped: 0, more: false, blocked: true };
      throw err;
    }
    return runDueAutomationRows(
      this.ctx.storage.sql,
      {
        senderRetried: this.senderRetried,
        unknownFailures: this.unknownFailures,
        send: (input) => this.send(workspaceId, input),
        render: (appId, templateId, values) => this.renderOrRefuse(appId, templateId, values),
        refreshLimits: () => this.loadLimits(workspaceId),
        postalAddress: limits.postalAddress,
        country: limits.country,
      },
      now,
    );
  }

  async exportMembers(workspaceId: string, segmentId: string, afterEmail: string | null): Promise<{ rows: MemberView[]; next: string | null } | null> {
    await this.ready(workspaceId);
    return exportMemberRows(this.ctx.storage.sql, segmentId, (email) => this.suppressed(email, "marketing"), afterEmail);
  }

  // Lowers the alarm only: the sweeper and automation runs share one alarm, and neither may push the other later.
  private async scheduleAlarmAt(at: number | null): Promise<void> {
    if (at === null) return;
    const current = await this.ctx.storage.getAlarm();
    if (current === null || at < current) await this.ctx.storage.setAlarm(at);
  }
}

type EnqueueRow = MergeData & { lapsed?: boolean };
type EnqueueCtx = {
  workspaceId: string;
  id: string;
  runSeq: number;
  appId: string;
  fromEmail: string | null;
  subject: string;
  postalAddress: string | null;
  topicId: string | null;
  cursor: string;
  limits: WorkspaceLimits;
  /** The campaign's own Reply-To, ahead of the sender's. */
  replyTo: string | null;
  sender: { name: string | null; replyTo?: string | null; sesRegion: string };
  rate: number;
  now: number;
  offset: number;
};
