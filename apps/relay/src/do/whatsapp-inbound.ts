import { and, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import type { WhatsAppEvent, WhatsAppIdentity, WhatsAppIncoming, WhatsAppMoved, WhatsAppStatus } from "../core/whatsapp/events";
import { mediaOf } from "../core/whatsapp/content";
import * as schema from "./client-schema";
import { block, type Db, isBlocked, recordEvent, settle, unblock } from "./whatsapp";
import { mergeInbox } from "./whatsapp-inbox";
import { notifyClient } from "./whatsapp-notify";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Contact = typeof schema.waContact.$inferSelect;
export type WhatsAppNumberRef = { accountId: string; numberId: string; appId: string };
// A conversation with queued messages. A merge can leave their job naming a conversation that is gone, so they need a new one.
export type WhatsAppWaiting = { numberId: string; conversationId: string };

const { waContact, waConversation, waMessage } = schema;
// Delivered and read are proof, so they also correct a failure.
const RANK: Record<string, number> = { queued: 0, unknown: 0, sent: 1, failed: 2, delivered: 3, read: 4 };

export function applyEvent(db: Db, number: WhatsAppNumberRef, event: WhatsAppEvent, optoutKey: string, now: number): WhatsAppWaiting[] {
  return db.transaction((tx) => {
    if (event.kind === "status") {
      applyStatus(tx, number, event, now);
      return [];
    }
    const contactId = event.kind === "moved" ? applyMove(tx, number.accountId, event, optoutKey, now) : applyMessage(tx, number, event, optoutKey, now);
    if (!contactId) return [];
    return tx
      .selectDistinct({ numberId: waConversation.numberId, conversationId: waConversation.id })
      .from(waConversation)
      .innerJoin(waMessage, and(eq(waMessage.conversationId, waConversation.id), eq(waMessage.status, "queued")))
      .where(eq(waConversation.contactId, contactId))
      .all();
  });
}

function applyMessage(tx: Tx, number: WhatsAppNumberRef, event: WhatsAppIncoming, key: string, now: number): string {
  const { numberId, appId, accountId } = number;
  // Checked first: a repeated event must not undo a newer change of name or phone.
  const seen = tx
    .select({ contactId: waConversation.contactId })
    .from(waMessage)
    .innerJoin(waConversation, eq(waConversation.id, waMessage.conversationId))
    .where(and(eq(waMessage.numberId, numberId), eq(waMessage.metaMessageId, event.metaMessageId)))
    .get();
  if (seen) return seen.contactId;

  const contact = resolveContact(tx, accountId, event, key, now);
  // Meta's clock may run ahead of ours; the 24-hour window must not.
  const at = Math.min(event.at, now);
  const conversation = tx
    .insert(waConversation)
    .values({ contactId: contact.id, numberId, status: "open", lastInboundAt: at, lastMessageAt: at, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: [waConversation.contactId, waConversation.numberId],
      set: {
        status: "open",
        quiet: 0,
        lastInboundAt: sql`max(coalesce(${waConversation.lastInboundAt}, 0), ${at})`,
        lastMessageAt: sql`max(${waConversation.lastMessageAt}, ${at})`,
        updatedAt: now,
      },
    })
    .returning({ id: waConversation.id })
    .get();
  const message = tx
    .insert(waMessage)
    .values({
      conversationId: conversation.id,
      numberId,
      appId,
      direction: "in",
      type: event.type,
      preview: event.preview,
      payload: event.payload,
      status: "received",
      metaMessageId: event.metaMessageId,
      occurredAt: at,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: waMessage.id })
    .get();
  const media = mediaOf(event.type, event.payload);
  if (media) tx.insert(schema.waMedia).values({ messageId: message.id, ...media, status: "pending", createdAt: now, updatedAt: now }).run();
  notifyClient(tx, message.id, "received", now);
  if (COMMAND_TYPES.includes(event.type) && COMMANDS.includes(event.preview.toUpperCase())) followNewestCommand(tx, contact, key, now);
  return contact.id;
}

const COMMANDS = ["STOP", "START"];
// A tapped STOP arrives as type button from a template, and as interactive from reply buttons and lists.
const COMMAND_TYPES = ["text", "button", "interactive"];

// Meta can deliver STOP and START in either order, so the newest by Meta's time decides, not the last to arrive.
function followNewestCommand(tx: Tx, contact: Contact, key: string, now: number): void {
  const command = sql<string>`upper(${waMessage.preview})`;
  const newest = tx
    .select({ command })
    .from(waMessage)
    .innerJoin(waConversation, eq(waConversation.id, waMessage.conversationId))
    .where(
      and(
        eq(waConversation.contactId, contact.id),
        eq(waMessage.direction, "in"),
        inArray(waMessage.type, COMMAND_TYPES),
        inArray(command, COMMANDS),
      ),
    )
    .orderBy(desc(waMessage.occurredAt), desc(sql`${waMessage}.rowid`))
    .limit(1)
    .get();
  if (newest?.command === "STOP") block(tx, key, contact, "customer", now);
  else unblock(tx, key, contact);
}

const findBy = (tx: Tx, accountId: string, column: "phone" | "bsuid", value: string | null): Contact | undefined =>
  value
    ? tx
        .select()
        .from(waContact)
        .where(and(eq(waContact.accountId, accountId), eq(waContact[column], value)))
        .get()
    : undefined;

function resolveContact(tx: Tx, accountId: string, event: WhatsAppIncoming, key: string, now: number): Contact {
  const { phone, bsuid, username, profileName } = event;
  const byId = findBy(tx, accountId, "bsuid", bsuid);
  let byPhone = findBy(tx, accountId, "phone", phone);
  if (byPhone?.bsuid && bsuid && byPhone.bsuid !== bsuid) {
    // Same phone, another person: the operator gave the number to someone new.
    dropPhone(tx, byPhone, now);
    byPhone = undefined;
  }
  const known = byId ?? byPhone;
  if (!known) {
    const created = tx.insert(waContact).values({ accountId, phone, bsuid, username, profileName, createdAt: now, updatedAt: now }).returning().get();
    return keepBlock(tx, key, [], created, now);
  }
  const other = byPhone && byPhone.id !== known.id ? byPhone : undefined;
  if (other) mergeContact(tx, other, known, now);
  const updated = tx
    .update(waContact)
    .set({
      phone: phone ?? known.phone,
      bsuid: bsuid ?? known.bsuid,
      username: username ?? known.username,
      profileName: profileName ?? known.profileName,
      updatedAt: now,
    })
    .where(eq(waContact.id, known.id))
    .returning()
    .get();
  return keepBlock(tx, key, other ? [known, other] : [known], updated, now);
}

function applyMove(tx: Tx, accountId: string, event: WhatsAppMoved, key: string, now: number): string | undefined {
  const { next } = event;
  const old = findBy(tx, accountId, "bsuid", event.bsuid) ?? findBy(tx, accountId, "phone", event.phone);
  // Already moved, or never met. A late event must not capture the old phone's next owner.
  if (!old || (event.bsuid && old.bsuid && old.bsuid !== event.bsuid)) return findBy(tx, accountId, "bsuid", next.bsuid)?.id;
  const nextIdentity = or(next.bsuid ? eq(waContact.bsuid, next.bsuid) : undefined, next.phone ? eq(waContact.phone, next.phone) : undefined);
  const others = tx
    .select()
    .from(waContact)
    .where(and(eq(waContact.accountId, accountId), ne(waContact.id, old.id), nextIdentity))
    .all();
  const merged = others.filter((o) => !o.bsuid || !next.bsuid || o.bsuid === next.bsuid);
  for (const other of others) {
    if (merged.includes(other)) mergeContact(tx, other, old, now);
    else dropPhone(tx, other, now);
  }
  const updated = tx
    .update(waContact)
    .set({ phone: next.phone ?? old.phone, bsuid: next.bsuid ?? old.bsuid, updatedAt: now })
    .where(eq(waContact.id, old.id))
    .returning()
    .get();
  return keepBlock(tx, key, [old, ...merged], updated, now).id;
}

function dropPhone(tx: Tx, contact: Contact, now: number): void {
  tx.update(waContact).set({ phone: null, updatedAt: now }).where(eq(waContact.id, contact.id)).run();
}

// A customer who said STOP stays blocked under every identity Relay learns for them.
function keepBlock(tx: Tx, key: string, before: WhatsAppIdentity[], contact: Contact, now: number): Contact {
  if ([...before, contact].some((c) => isBlocked(tx, key, c))) block(tx, key, contact, "customer", now);
  return contact;
}

function mergeContact(tx: Tx, from: Contact, into: Contact, now: number): void {
  for (const moving of tx.select().from(waConversation).where(eq(waConversation.contactId, from.id)).all()) {
    const kept = tx
      .select()
      .from(waConversation)
      .where(and(eq(waConversation.contactId, into.id), eq(waConversation.numberId, moving.numberId)))
      .get();
    if (!kept) {
      tx.update(waConversation).set({ contactId: into.id, updatedAt: now }).where(eq(waConversation.id, moving.id)).run();
      continue;
    }
    tx.update(waMessage).set({ conversationId: kept.id }).where(eq(waMessage.conversationId, moving.id)).run();
    tx.update(waConversation)
      .set({
        status: kept.status === "open" || moving.status === "open" ? "open" : "solved",
        quiet: Math.min(kept.quiet, moving.quiet),
        assigneeId: kept.assigneeId ?? moving.assigneeId,
        lastInboundAt: Math.max(kept.lastInboundAt ?? 0, moving.lastInboundAt ?? 0) || null,
        lastMessageAt: Math.max(kept.lastMessageAt, moving.lastMessageAt),
        updatedAt: now,
      })
      .where(eq(waConversation.id, kept.id))
      .run();
    mergeInbox(tx, moving.id, kept.id);
    tx.delete(waConversation).where(eq(waConversation.id, moving.id)).run();
  }
  tx.delete(waContact).where(eq(waContact.id, from.id)).run();
}

function applyStatus(tx: Tx, number: WhatsAppNumberRef, event: WhatsAppStatus, now: number): void {
  const find = (match: ReturnType<typeof eq>) =>
    tx
      .select()
      .from(waMessage)
      .where(and(eq(waMessage.numberId, number.numberId), eq(waMessage.direction, "out"), match))
      .get();
  const row = find(eq(waMessage.metaMessageId, event.metaMessageId)) ?? (event.messageId ? find(eq(waMessage.id, event.messageId)) : undefined);
  if (!row || (row.metaMessageId && row.metaMessageId !== event.metaMessageId)) return;
  if (RANK[event.status] > RANK[row.status]) {
    settle(tx, row.id, { status: event.status, metaMessageId: event.metaMessageId, error: event.error }, now, event.at);
    return;
  }
  recordEvent(tx, { messageId: row.id, status: event.status, error: event.error, occurredAt: event.at }, now);
}
