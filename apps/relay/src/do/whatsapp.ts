import { createHmac } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import type { WhatsAppIdentity } from "../core/whatsapp/events";
import type { SendOutcome, WhatsAppContent, WhatsAppRecipient } from "../core/whatsapp/meta";
import { type ErrorCode, RelayError } from "../shared/errors";
import * as schema from "./client-schema";
import { notifyClient } from "./whatsapp-notify";

export type Db = DrizzleSqliteDODatabase<typeof schema>;
type MessageRow = typeof schema.waMessage.$inferSelect;

export type WhatsAppAccept = {
  appId: string;
  accountId: string;
  numberId: string;
  to?: string;
  recipient?: string;
  content: WhatsAppContent;
  idempotencyKey?: string;
  sentBy?: string;
};
export type WhatsAppAccepted = { messageId: string; conversationId: string; duplicate: boolean };

export type WhatsAppClaim =
  | { kind: "empty" }
  | { kind: "wait"; seconds: number }
  | { kind: "claimed"; messageId: string; attempt: number; recipient: WhatsAppRecipient; content: WhatsAppContent };

export const WINDOW_MS = 24 * 60 * 60 * 1000;
// Longer than one call to Meta may take, so a claim that expires means the worker died after it may have sent.
const LEASE_MS = 60_000;
// A message Meta keeps refusing for now holds its conversation no longer than this.
const RETRY_FOR_MS = 2 * 60_000;

const windowOpen = (lastInboundAt: number | null | undefined, now: number) => lastInboundAt != null && now < lastInboundAt + WINDOW_MS;
const needsWindow = (type: string) => type !== "template";
const secondsUntil = (at: number, now: number) => Math.max(1, Math.ceil((at - now) / 1000));

// Only keyed hashes are kept, so a block outlives the customer's deleted details.
const identityHashes = (key: string, c: WhatsAppIdentity) =>
  [c.phone && `phone:${c.phone}`, c.bsuid && `bsuid:${c.bsuid}`]
    .filter((v): v is string => !!v)
    .map((v) => createHmac("sha256", key).update(`whatsapp-optout:${v}`).digest("hex"));

export function isBlocked(db: Pick<Db, "select">, key: string, c: WhatsAppIdentity): boolean {
  const { identityHash } = schema.waOptout;
  return !!db.select({ identityHash }).from(schema.waOptout).where(inArray(identityHash, identityHashes(key, c))).limit(1).get();
}

export function block(db: Pick<Db, "insert">, key: string, c: WhatsAppIdentity, source: "customer" | "team", now: number): void {
  for (const identityHash of identityHashes(key, c)) {
    db.insert(schema.waOptout).values({ identityHash, source, createdAt: now }).onConflictDoNothing().run();
  }
}

export function unblock(db: Pick<Db, "delete">, key: string, c: WhatsAppIdentity): void {
  db.delete(schema.waOptout).where(inArray(schema.waOptout.identityHash, identityHashes(key, c))).run();
}

const previewOf = (c: WhatsAppContent) => (c.type === "text" ? c.body.slice(0, 200) : c.name);

// Runs in one transaction: a refusal leaves no contact or conversation behind.
export function acceptMessage(db: Db, input: WhatsAppAccept, optoutKey: string, now: number): WhatsAppAccepted {
  return db.transaction((tx) => {
    const { appId, accountId, numberId, content, idempotencyKey } = input;
    if (idempotencyKey) {
      const prior = tx
        .select({ id: schema.waMessage.id, conversationId: schema.waMessage.conversationId })
        .from(schema.waMessage)
        .where(and(eq(schema.waMessage.appId, appId), eq(schema.waMessage.idempotencyKey, idempotencyKey)))
        .get();
      if (prior) return { messageId: prior.id, conversationId: prior.conversationId, duplicate: true };
    }

    const { waContact, waConversation, waMessage } = schema;
    const identity = input.to ? eq(waContact.phone, input.to) : eq(waContact.bsuid, input.recipient ?? "");
    const contact =
      tx.select().from(waContact).where(and(eq(waContact.accountId, accountId), identity)).get() ??
      tx
        .insert(waContact)
        .values({ accountId, phone: input.to ?? null, bsuid: input.recipient ?? null, createdAt: now, updatedAt: now })
        .returning()
        .get();
    // Login codes should pass, but a template's category is unknown until templates are synced.
    if (content.type === "template" && isBlocked(tx, optoutKey, contact)) throw new RelayError("whatsapp_opted_out");
    const existing = tx
      .select()
      .from(waConversation)
      .where(and(eq(waConversation.contactId, contact.id), eq(waConversation.numberId, numberId)))
      .get();
    if (needsWindow(content.type) && !windowOpen(existing?.lastInboundAt, now)) throw new RelayError("whatsapp_window_closed");

    // Solved: only an incoming message opens a conversation, so order updates stay out of the Open list.
    const conversation =
      existing ??
      tx
        .insert(waConversation)
        .values({ contactId: contact.id, numberId, status: "solved", lastMessageAt: now, createdAt: now, updatedAt: now })
        .returning()
        .get();
    tx.update(waConversation)
      .set({ lastMessageAt: sql`max(${waConversation.lastMessageAt}, ${now})`, updatedAt: now })
      .where(eq(waConversation.id, conversation.id))
      .run();
    const { id } = tx
      .insert(waMessage)
      .values({
        conversationId: conversation.id,
        numberId,
        appId,
        direction: "out",
        type: content.type,
        preview: previewOf(content),
        payload: JSON.stringify(content),
        sentBy: input.sentBy ?? null,
        status: "queued",
        idempotencyKey: idempotencyKey ?? null,
        occurredAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: waMessage.id })
      .get();
    return { messageId: id, conversationId: conversation.id, duplicate: false };
  });
}

// The queue refused the job. False when another job of the conversation has already taken the message, which then stays.
export function dropUnqueued(db: Db, accepted: WhatsAppAccepted): boolean {
  return db.transaction((tx) => {
    const { waConversation, waMessage } = schema;
    const dropped = tx
      .delete(waMessage)
      .where(and(eq(waMessage.id, accepted.messageId), eq(waMessage.status, "queued"), eq(waMessage.attempts, 0)))
      .returning({ id: waMessage.id })
      .all();
    if (dropped.length === 0) return false;
    const conversationId = accepted.conversationId;
    if (!tx.select({ id: waMessage.id }).from(waMessage).where(eq(waMessage.conversationId, conversationId)).limit(1).get()) {
      tx.delete(waConversation).where(eq(waConversation.id, conversationId)).run();
    }
    return true;
  });
}

// The first time a message reaches a status is the only time clients hear of it.
export function recordEvent(
  db: Pick<Db, "select" | "insert">,
  event: { messageId: string; status: string; error: string | null; occurredAt: number },
  now: number,
): void {
  const added = db
    .insert(schema.waMessageEvent)
    .values({ ...event, createdAt: now })
    .onConflictDoNothing()
    .returning({ status: schema.waMessageEvent.status })
    .all();
  if (added.length > 0) notifyClient(db, event.messageId, event.status, now);
}

export function settle(
  db: Pick<Db, "select" | "update" | "insert">,
  id: string,
  set: Partial<MessageRow> & { status: string },
  now: number,
  occurredAt = now,
): void {
  db.update(schema.waMessage)
    .set({ claimedUntil: null, notBefore: null, updatedAt: now, ...set })
    .where(eq(schema.waMessage.id, id))
    .run();
  recordEvent(db, { messageId: id, status: set.status, error: set.error ?? null, occurredAt }, now);
}

// Takes the oldest queued message of a conversation, so messages go to Meta in the order accepted, one at a time.
// `refusal` fails everything queued: the workspace is suspended or the number is gone.
export function claimNext(db: Db, conversationId: string, refusal: ErrorCode | null, optoutKey: string, now: number): WhatsAppClaim {
  return db.transaction((tx): WhatsAppClaim => {
    const { waContact, waConversation, waMessage } = schema;
    const owner = tx
      .select({ lastInboundAt: waConversation.lastInboundAt, phone: waContact.phone, bsuid: waContact.bsuid })
      .from(waConversation)
      .innerJoin(waContact, eq(waContact.id, waConversation.contactId))
      .where(eq(waConversation.id, conversationId))
      .get();
    if (!owner) return { kind: "empty" };
    for (;;) {
      const head = tx
        .select()
        .from(waMessage)
        .where(and(eq(waMessage.conversationId, conversationId), eq(waMessage.status, "queued")))
        .orderBy(asc(sql`rowid`))
        .limit(1)
        .get();
      if (!head) return { kind: "empty" };
      if (head.claimedUntil !== null) {
        if (head.claimedUntil > now) return { kind: "wait", seconds: secondsUntil(head.claimedUntil, now) };
        // Meta may have it: a second send could reach the customer twice.
        settle(tx, head.id, { status: "unknown", error: "Relay stopped before Meta's answer was recorded" }, now);
        continue;
      }
      if (refusal) {
        settle(tx, head.id, { status: "failed", error: refusal }, now);
        continue;
      }
      if (head.retryUntil !== null && head.retryUntil <= now) {
        settle(tx, head.id, { status: "failed", error: head.error }, now);
        continue;
      }
      if (head.notBefore !== null && head.notBefore > now) return { kind: "wait", seconds: secondsUntil(head.notBefore, now) };
      if (head.type === "template" && isBlocked(tx, optoutKey, owner)) {
        settle(tx, head.id, { status: "failed", error: "whatsapp_opted_out" }, now);
        continue;
      }
      if (needsWindow(head.type) && !windowOpen(owner.lastInboundAt, now)) {
        settle(tx, head.id, { status: "failed", error: "whatsapp_window_closed" }, now);
        continue;
      }
      const attempt = head.attempts + 1;
      tx.update(waMessage)
        .set({ attempts: attempt, claimedUntil: now + LEASE_MS, notBefore: null, retryUntil: head.retryUntil ?? now + RETRY_FOR_MS, updatedAt: now })
        .where(eq(waMessage.id, head.id))
        .run();
      return {
        kind: "claimed",
        messageId: head.id,
        attempt,
        recipient: owner.phone ? { to: owner.phone } : { recipient: owner.bsuid ?? "" },
        content: JSON.parse(head.payload) as WhatsAppContent,
      };
    }
  });
}

// Returns the wait before the next try when Meta refused the message for now.
export function recordOutcome(db: Db, messageId: string, attempt: number, outcome: SendOutcome, now: number): { retryInSeconds: number | null } {
  return db.transaction((tx) => {
    const row = tx.select().from(schema.waMessage).where(eq(schema.waMessage.id, messageId)).get();
    if (!row) return { retryInSeconds: null };
    const undecided = row.status === "queued" || row.status === "unknown";
    if (outcome.kind === "accepted") {
      // A status webhook can land first; it must not be moved back to sent.
      if (undecided) settle(tx, messageId, { status: "sent", metaMessageId: outcome.metaMessageId, error: null }, now);
      else tx.update(schema.waMessage).set({ metaMessageId: outcome.metaMessageId, updatedAt: now }).where(eq(schema.waMessage.id, messageId)).run();
      return { retryInSeconds: null };
    }
    if (!undecided || row.attempts !== attempt) return { retryInSeconds: null };
    if (outcome.kind === "retry" && row.status === "queued") {
      const seconds = Math.min(5 * 2 ** (attempt - 1), 60);
      tx.update(schema.waMessage)
        .set({ claimedUntil: null, notBefore: now + seconds * 1000, error: outcome.error, updatedAt: now })
        .where(eq(schema.waMessage.id, messageId))
        .run();
      return { retryInSeconds: seconds };
    }
    settle(tx, messageId, { status: outcome.kind === "unknown" ? "unknown" : "failed", error: outcome.error }, now);
    return { retryInSeconds: null };
  });
}
