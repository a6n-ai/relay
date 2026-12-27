import { ensureMailContact } from "./mail-people";
import { and, eq, or, sql } from "drizzle-orm";
import { ownedRaw, r2Keys } from "../core/r2-keys";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import { MAX_INBOUND_BYTES } from "../core/inbound-limits";
import { InboundParseError, parseInboundEml, safeFilename, type ParsedInbound } from "../core/inbound-parse";
import { mailboxReceivedJson } from "../core/mailbox-received";
import type { Env } from "../env";
import type { InboundJob } from "../core/jobs";
import { newId } from "../shared/ids";
import * as schema from "./client-schema";
import { resolveThreadOnInsert } from "./threads";
import { refreshThreadSummary } from "./thread-summary";
import { listWebhookRows, toWebhookView } from "./webhooks";
import { describeError } from "../core/log";
import { RelayError } from "../shared/errors";
import { MAILBOX_RECEIVED } from "../shared/mail";

export type InboundResult =
  | { outcome: "inserted"; messageId: string; deliveries: number }
  | { outcome: "duplicate"; messageId: string }
  | { outcome: "failed"; error: string };

export type InboundDeps = { storage: DurableObjectStorage; db: DrizzleSqliteDODatabase<typeof schema>; env: Env };

// Keeps a DO row under 2 MB; the webhook payload keeps the full text.
const INBOUND_TEXT_MAX = 262_144;
const RFC_SUBJECT_MAX = 998;
const EVENT = MAILBOX_RECEIVED;

function assertOwnRawKey(workspaceId: string, rawKey: string): void {
  if (!ownedRaw(workspaceId, rawKey)) throw new Error("raw key outside workspace");
}

// Stored without angle brackets so threading lookups match rfc_message_id.
function bareIds(value: string | null): string | null {
  const ids = (value ?? "")
    .split(/\s+/)
    .map((id) => id.replace(/^<(.*)>$/, "$1"))
    .filter(Boolean);
  return ids.length > 0 ? ids.join(" ") : null;
}

export function writeInboundFailure(deps: InboundDeps, workspaceId: string, job: InboundJob, error: string): void {
  assertOwnRawKey(workspaceId, job.rawKey);
  const now = Date.now();
  deps.storage.transactionSync(() => {
    const stored = deps.db
      .select({ id: schema.message.id })
      .from(schema.message)
      .where(eq(schema.message.rawKey, job.rawKey))
      .get();
    if (stored) return;
    deps.db
      .insert(schema.inboundFailure)
      .values({
        rawKey: job.rawKey,
        appId: job.appId,
        addressId: job.addressId,
        envelopeFrom: job.envelopeFrom,
        envelopeTo: job.envelopeTo,
        authResults: job.authResults,
        receivedAt: job.receivedAt,
        error,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: schema.inboundFailure.rawKey,
        set: { attempts: sql`${schema.inboundFailure.attempts} + 1`, error, updatedAt: now },
      })
      .run();
  });
}

async function putObject(env: Env, written: string[], key: string, body: string | ArrayBuffer): Promise<void> {
  // Recorded before the put: a put that fails midway may still have written the object.
  written.push(key);
  await env.MAIL.put(key, body);
}

async function removeObjects(env: Env, messageId: string, keys: string[]): Promise<void> {
  await Promise.all(
    keys.map((key) =>
      env.MAIL.delete(key).catch((err: unknown) => console.error("inbound: failed to delete object", messageId, describeError(err))),
    ),
  );
}

function fail(deps: InboundDeps, workspaceId: string, job: InboundJob, error: string): InboundResult {
  writeInboundFailure(deps, workspaceId, job, error);
  return { outcome: "failed", error };
}

type Stored =
  | { duplicate: { id: string; rawKey: string | null; contentHash?: string | null } }
  | { duplicate: null; messageId: string; deliveryIds: string[] };

function alsoReceived(db: InboundDeps["db"], messageId: string, job: InboundJob): void {
  db.insert(schema.messageMailbox).values({ messageId, addressId: job.addressId, createdAt: job.receivedAt }).onConflictDoNothing().run();
}

async function digest(data: BufferSource): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashLetter(parsed: ParsedInbound): Promise<string> {
  const files: string[] = [];
  for (const a of parsed.attachments) files.push(`${a.filename}:${await digest(a.content)}`);
  const parts = [parsed.fromEmail, parsed.toEmail, parsed.subject, parsed.text, parsed.html, parsed.sentAt, files];
  return digest(new TextEncoder().encode(JSON.stringify(parts)));
}

export async function storeInbound(deps: InboundDeps, workspaceId: string, job: InboundJob): Promise<InboundResult> {
  const { storage, db, env } = deps;
  assertOwnRawKey(workspaceId, job.rawKey);
  const sameLetter = db
    .select({ id: schema.message.id, appId: schema.message.appId })
    .from(schema.message)
    .where(eq(schema.message.rawKey, job.rawKey))
    .get();
  if (sameLetter) {
    if (sameLetter.appId === job.appId) alsoReceived(db, sameLetter.id, job);
    return { outcome: "duplicate", messageId: sameLetter.id };
  }

  const object = await env.MAIL.get(job.rawKey);
  if (!object) throw new RelayError("raw mail missing");
  if (object.size > MAX_INBOUND_BYTES) return fail(deps, workspaceId, job, "Letter too large");

  let parsed: ParsedInbound;
  try {
    parsed = await parseInboundEml(await object.arrayBuffer());
  } catch (err) {
    if (!(err instanceof InboundParseError)) throw err;
    return fail(deps, workspaceId, job, err.message);
  }

  const contentHash = await hashLetter(parsed);
  const sameMessage = db
    .select({ id: schema.message.id, rawKey: schema.message.rawKey, contentHash: schema.message.contentHash, threadId: schema.message.threadId })
    .from(schema.message)
    .where(
      and(
        eq(schema.message.appId, job.appId),
        eq(schema.message.direction, "in"),
        eq(schema.message.rfcMessageId, parsed.rfcMessageId),
      ),
    )
    .get();
  if (sameMessage) {
    if (sameMessage.rawKey === job.rawKey) return { outcome: "duplicate", messageId: sameMessage.id };
    storage.transactionSync(() => {
      // The Message-ID is the sender's to choose, so only an identical letter lets another mailbox read the stored one.
      if (sameMessage.contentHash === contentHash) {
        alsoReceived(db, sameMessage.id, job);
        if (sameMessage.threadId) refreshThreadSummary(storage.sql, [sameMessage.threadId]);
      }
      db.delete(schema.inboundFailure).where(eq(schema.inboundFailure.rawKey, job.rawKey)).run();
    });
    await env.MAIL.delete(job.rawKey);
    return { outcome: "duplicate", messageId: sameMessage.id };
  }

  const messageId = newId("msg");
  // Personal mail never reaches an app integration.
  const webhooks = job.personal
    ? []
    : listWebhookRows(db, job.appId)
        .map(toWebhookView)
        .filter((w) => w.enabled && w.events.includes(EVENT));
  const htmlKey = parsed.html ? r2Keys.msgHtml(workspaceId, messageId) : null;
  const payloadKey = r2Keys.payload(workspaceId, messageId);
  const attachments = parsed.attachments.map((a, position) => {
    const filename = safeFilename(a.filename);
    return {
      messageId,
      appId: job.appId,
      position,
      filename,
      contentType: a.mimeType,
      sizeBytes: a.content.byteLength,
      contentId: a.contentId,
      r2Key: r2Keys.attachment(workspaceId, messageId, position, filename),
      createdAt: job.receivedAt,
    };
  });

  // shortcut: R2 objects written before a crash that precedes the insert are orphaned, add a sweeper when storage cost shows up
  const written: string[] = [];
  let stored: Stored;
  try {
    if (htmlKey) await putObject(env, written, htmlKey, parsed.html);
    for (const [position, row] of attachments.entries()) {
      await putObject(env, written, row.r2Key, parsed.attachments[position].content);
    }
    if (webhooks.length > 0) {
      await putObject(
        env,
        written,
        payloadKey,
        mailboxReceivedJson({
          to: parsed.toEmail ?? job.envelopeTo,
          from: parsed.fromEmail,
          html: parsed.html,
          text: parsed.text,
          subject: parsed.subject,
          fromName: parsed.fromName,
          messageId,
          envelopeTo: job.envelopeTo,
          receivedAt: job.receivedAt,
          authResults: job.authResults,
          envelopeFrom: job.envelopeFrom,
        }),
      );
    }

    stored = storage.transactionSync((): Stored => {
      const inReplyTo = bareIds(parsed.inReplyTo);
      const rfcReferences = bareIds(parsed.references);
      const mergedThreads: string[] = [];
      const threadId = resolveThreadOnInsert(storage.sql, {
        appId: job.appId,
        fromEmail: parsed.fromEmail,
        authResults: parsed.authResults ?? job.authResults,
        rfcMessageId: parsed.rfcMessageId,
        inReplyTo,
        rfcReferences,
      }, mergedThreads);
      const inserted = db
        .insert(schema.message)
        .values({
          id: messageId,
          appId: job.appId,
          direction: "in",
          stream: "transactional",
          status: "sent",
          fromEmail: parsed.fromEmail,
          fromName: parsed.fromName,
          toEmail: job.envelopeTo,
          subject: parsed.subject.slice(0, RFC_SUBJECT_MAX),
          text: parsed.text.slice(0, INBOUND_TEXT_MAX),
          htmlKey,
          rawKey: job.rawKey,
          addressId: job.addressId,
          rfcMessageId: parsed.rfcMessageId,
          contentHash,
          inReplyTo,
          rfcReferences,
          threadId,
          envelopeFrom: job.envelopeFrom,
          authResults: parsed.authResults ?? job.authResults,
          sentAt: parsed.sentAt,
          createdAt: job.receivedAt,
          updatedAt: job.receivedAt,
        })
        .onConflictDoNothing()
        .returning({ id: schema.message.id })
        .all();
      if (inserted.length > 0 && !job.personal) ensureMailContact(storage.sql, parsed.fromEmail, parsed.fromName, Date.now());
      if (inserted.length === 0) {
        const existing = db
          .select({ id: schema.message.id, rawKey: schema.message.rawKey, contentHash: schema.message.contentHash, threadId: schema.message.threadId })
          .from(schema.message)
          .where(
            or(
              eq(schema.message.rawKey, job.rawKey),
              and(
                eq(schema.message.appId, job.appId),
                eq(schema.message.direction, "in"),
                eq(schema.message.rfcMessageId, parsed.rfcMessageId),
              ),
            ),
          )
          .get();
        if (!existing) throw new Error("inbound insert conflict without a matching message");
        if (existing.rawKey !== job.rawKey) {
          if (existing.contentHash === contentHash) alsoReceived(db, existing.id, job);
          db.delete(schema.inboundFailure).where(eq(schema.inboundFailure.rawKey, job.rawKey)).run();
        }
        // The thread lookup above may already have merged conversations, and the merge stays even though this letter is a duplicate.
        refreshThreadSummary(storage.sql, [...(existing.threadId ? [existing.threadId] : []), ...mergedThreads]);
        return { duplicate: existing };
      }

      alsoReceived(db, messageId, job);
      refreshThreadSummary(storage.sql, [threadId, ...mergedThreads]);
      // One row per statement: a multi-row VALUES list can exceed the DO SQLite limit of 100 bound parameters.
      for (const row of attachments) db.insert(schema.attachment).values(row).run();
      const now = Date.now();
      const deliveryIds = webhooks.map(
        (w) =>
          db
            .insert(schema.webhookDelivery)
            .values({
              webhookId: w.id,
              appId: job.appId,
              messageId,
              event: EVENT,
              payloadKey,
              nextAttemptAt: now,
              createdAt: now,
              updatedAt: now,
            })
            .returning({ id: schema.webhookDelivery.id })
            .get().id,
      );
      db.delete(schema.inboundFailure).where(eq(schema.inboundFailure.rawKey, job.rawKey)).run();
      return { duplicate: null, messageId, deliveryIds };
    });
  } catch (err) {
    await removeObjects(env, messageId, written);
    throw err;
  }

  if (stored.duplicate) {
    await removeObjects(env, messageId, written);
    if (stored.duplicate.rawKey !== job.rawKey) await env.MAIL.delete(job.rawKey);
    return { outcome: "duplicate", messageId: stored.duplicate.id };
  }

  if (stored.deliveryIds.length > 0) {
    try {
      await env.WEBHOOKS.sendBatch(stored.deliveryIds.map((deliveryId) => ({ body: { workspaceId, deliveryId } })));
    } catch (err) {
      // The rows stay pending; the ClientDO alarm sweep re-enqueues them.
      console.error("inbound: webhook enqueue failed", stored.messageId, stored.deliveryIds.join(","), describeError(err));
    }
  }
  return { outcome: "inserted", messageId: stored.messageId, deliveries: stored.deliveryIds.length };
}
