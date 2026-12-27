import { and, desc, eq, sql } from "drizzle-orm";
import { type MediaKind, choicesOf, isLoginCode, quotedOf, reactionOf, textOf } from "../core/whatsapp/content";
import { inlineType } from "../core/whatsapp/media";
import { RelayError } from "../shared/errors";
import type { WhatsAppCustomer, WhatsAppTab } from "../shared/whatsapp";
import * as schema from "./client-schema";
import { type Db, isBlocked, WINDOW_MS } from "./whatsapp";

const { waContact, waConversation, waMedia, waMessage, waNote, waRead, waUpload } = schema;
const PAGE = 40;
const HISTORY = 200;

export type WhatsAppRow = {
  id: string;
  numberId: string;
  customer: WhatsAppCustomer;
  assigneeId: string | null;
  lastMessageAt: number;
  preview: string;
  lastFromUs: boolean;
  // How far our own newest message got; null when the customer wrote last.
  lastStatus: string | null;
  // Messages this person has not read yet.
  unread: number;
};
export type WhatsAppItem = {
  id: string;
  kind: "in" | "out" | "note";
  type: string;
  text: string;
  // What the customer can tap under it.
  choices: string[];
  status: string | null;
  error: string | null;
  byId: string | null;
  at: number;
  media: { kind: MediaKind; status: "pending" | "ready" | "failed"; inline: boolean; name: string | null; size: number | null } | null;
  reactions: string[];
  // Failed or unclear, and Relay still has everything it needs to send it once more.
  repeatable: boolean;
  // The message this one answers.
  quote: { text: string; fromUs: boolean } | null;
};

const customer = { phone: waContact.phone, username: waContact.username, name: waContact.profileName };
// By arrival, not by Meta's time: a message that arrives late is still new to the reader.
// Counted to 100: the list says "99+" beyond that.
const unreadFor = (userId: string) => sql<number>`(SELECT count(*) FROM (SELECT 1 FROM wa_message m WHERE m.conversation_id = ${waConversation.id} AND m.direction = 'in'
  AND m.created_at > coalesce((SELECT read_at FROM wa_read r WHERE r.conversation_id = ${waConversation.id} AND r.user_id = ${userId}), 0) LIMIT 100))`;
const newest = (column: string) =>
  sql<string | null>`(SELECT ${sql.raw(column)} FROM wa_message m WHERE m.conversation_id = ${waConversation.id} ORDER BY m.occurred_at DESC, m.rowid DESC LIMIT 1)`;

export function listConversations(
  db: Db,
  q: { numberIds: string[]; tab: WhatsAppTab; userId: string; cursor?: string },
): { rows: WhatsAppRow[]; nextCursor: string | null; counts: { unread: number; mine: number } } {
  const [at, afterId] = q.cursor?.split("_", 2).length === 2 ? [Number(q.cursor.slice(0, q.cursor.indexOf("_"))), q.cursor.slice(q.cursor.indexOf("_") + 1)] : [];
  if (q.cursor && !Number.isSafeInteger(at)) throw new RelayError("invalid input");
  const inbox = and(sql`${waConversation.numberId} IN (SELECT value FROM json_each(${JSON.stringify(q.numberIds)}))`, eq(waConversation.quiet, 0));
  const [counts] = db
    .select({
      unread: sql<number>`coalesce(sum(${unreadFor(q.userId)} > 0), 0)`,
      mine: sql<number>`coalesce(sum(${waConversation.assigneeId} IS ${q.userId}), 0)`,
    })
    .from(waConversation)
    .where(and(inbox, eq(waConversation.status, "open")))
    .all();
  const rows = db
    .select({
      id: waConversation.id,
      numberId: waConversation.numberId,
      customer,
      assigneeId: waConversation.assigneeId,
      lastMessageAt: waConversation.lastMessageAt,
      preview: newest("m.preview"),
      direction: newest("m.direction"),
      status: newest("m.status"),
      unread: unreadFor(q.userId),
    })
    .from(waConversation)
    .innerJoin(waContact, eq(waContact.id, waConversation.contactId))
    .where(
      and(
        inbox,
        eq(waConversation.status, q.tab === "solved" ? "solved" : "open"),
        q.tab === "unread" ? sql`${unreadFor(q.userId)} > 0` : undefined,
        q.tab === "mine" ? eq(waConversation.assigneeId, q.userId) : undefined,
        q.cursor ? sql`(${waConversation.lastMessageAt}, ${waConversation.id}) < (${at}, ${afterId})` : undefined,
      ),
    )
    .orderBy(desc(waConversation.lastMessageAt), desc(waConversation.id))
    .limit(PAGE + 1)
    .all();
  const page = rows.slice(0, PAGE);
  const last = page[page.length - 1];
  return {
    rows: page.map(({ direction, status, preview, ...r }) => ({ ...r, preview: preview ?? "", lastFromUs: direction === "out", lastStatus: direction === "out" ? status : null })),
    nextCursor: rows.length > PAGE ? `${last.lastMessageAt}_${last.id}` : null,
    counts,
  };
}

// The number comes back so that the caller can check access to it before using anything else.
export function findConversation(db: Db, id: string) {
  return db
    .select({
      id: waConversation.id,
      numberId: waConversation.numberId,
      status: waConversation.status,
      assigneeId: waConversation.assigneeId,
      lastInboundAt: waConversation.lastInboundAt,
      customer,
      bsuid: waContact.bsuid,
    })
    .from(waConversation)
    .innerJoin(waContact, eq(waContact.id, waConversation.contactId))
    .where(eq(waConversation.id, id))
    .get();
}

export function readConversation(db: Db, id: string, optoutKey: string) {
  const found = findConversation(db, id);
  if (!found) return null;
  const { bsuid, lastInboundAt, ...conversation } = found;
  const blocked = isBlocked(db, optoutKey, { phone: conversation.customer.phone, bsuid });
  const messages = db
    .select()
    .from(waMessage)
    .where(eq(waMessage.conversationId, id))
    .orderBy(desc(waMessage.occurredAt), desc(sql`${waMessage}.rowid`))
    .limit(HISTORY + 1)
    .all();
  const more = messages.length > HISTORY;
  const shown = messages.slice(0, HISTORY).reverse();
  const from = more ? shown[0].occurredAt : 0;
  const notes = db.select().from(waNote).where(and(eq(waNote.conversationId, id), sql`${waNote.createdAt} >= ${from}`)).all();
  const files = new Map(
    db
      .select({ media: waMedia })
      .from(waMedia)
      .innerJoin(waMessage, eq(waMessage.id, waMedia.messageId))
      .where(and(eq(waMessage.conversationId, id), sql`${waMessage.occurredAt} >= ${from}`))
      .all()
      .map(({ media: f }) => [
        f.messageId,
        { kind: f.kind as MediaKind, status: f.status as "pending" | "ready" | "failed", inline: inlineType(f.contentType) !== null, name: f.filename, size: f.size },
      ]),
  );
  // Each side has one reaction per message, and the newest counts. One whose message is not on screen stays a line of its own.
  const onScreen = new Set(shown.map((m) => m.metaMessageId));
  const reactions = new Map<string, Map<string, string>>();
  const lines = shown.filter((m) => {
    // One WhatsApp refused stays a line, where its reason shows.
    const reaction = m.type === "reaction" && m.status !== "failed" ? reactionOf(m.payload) : null;
    if (!reaction || !onScreen.has(reaction.metaMessageId)) return true;
    const sides = reactions.get(reaction.metaMessageId) ?? new Map<string, string>();
    if (reaction.emoji) sides.set(m.direction, reaction.emoji);
    else sides.delete(m.direction);
    reactions.set(reaction.metaMessageId, sides);
    return false;
  });
  // Looked up in the whole conversation: the answered message can be older than what is on screen.
  const quoteOf = (payload: string) => {
    const metaId = quotedOf(payload);
    if (!metaId) return null;
    const row =
      shown.find((m) => m.metaMessageId === metaId) ??
      db.select().from(waMessage).where(and(eq(waMessage.numberId, found.numberId), eq(waMessage.conversationId, id), eq(waMessage.metaMessageId, metaId))).get();
    return row ? { text: row.preview ?? "", fromUs: row.direction === "out" } : null;
  };
  const items: WhatsAppItem[] = [
    ...lines.map((m) => ({
      quote: quoteOf(m.payload),
      repeatable: m.direction === "out" && ["failed", "unknown"].includes(m.status) && !isLoginCode(m.type, m.payload),
      media: files.get(m.id) ?? null,
      reactions: [...(reactions.get(m.metaMessageId ?? "")?.values() ?? [])],
      id: m.id,
      kind: m.direction as "in" | "out",
      type: m.type,
      text: textOf(m.type, m.preview, m.payload),
      choices: m.direction === "out" ? choicesOf(m.type, m.payload) : [],
      status: m.direction === "out" ? m.status : null,
      error: m.error,
      byId: m.sentBy,
      at: m.occurredAt,
    })),
    ...notes.map((n) => ({ id: n.id, kind: "note" as const, type: "note", text: n.body, choices: [], status: null, error: null, byId: n.userId, at: n.createdAt, media: null, reactions: [], quote: null, repeatable: false })),
  ].sort((a, b) => a.at - b.at);
  const arrived = shown.filter((m) => m.direction === "in").map((m) => m.createdAt);
  const readTo = arrived.length > 0 ? Math.max(...arrived) : null;
  return { ...conversation, blocked, readTo, replyUntil: lastInboundAt === null ? null : lastInboundAt + WINDOW_MS, items, more };
}

export function updateConversation(db: Db, id: string, set: { status?: "open" | "solved"; assigneeId?: string | null }, now: number): void {
  db.update(waConversation).set({ ...set, updatedAt: now }).where(eq(waConversation.id, id)).run();
}

export function addNote(db: Db, conversationId: string, userId: string, body: string, now: number): string {
  return db.insert(waNote).values({ conversationId, userId, body, createdAt: now }).returning({ id: waNote.id }).get().id;
}

// readTo is the arrival time of the newest message the person was shown; null makes the conversation unread again.
export function markRead(db: Db, conversationId: string, userId: string, readTo: number | null): void {
  if (readTo === null) {
    // Back to just before the customer's newest message, so a long chat counts one and not all of them.
    db.update(waRead)
      .set({ readAt: sql`min(${waRead.readAt}, coalesce((SELECT max(m.created_at) - 1 FROM wa_message m WHERE m.conversation_id = ${conversationId} AND m.direction = 'in'), ${waRead.readAt}))` })
      .where(and(eq(waRead.conversationId, conversationId), eq(waRead.userId, userId)))
      .run();
    return;
  }
  db.insert(waRead)
    .values({ conversationId, userId, readAt: readTo })
    .onConflictDoUpdate({ target: [waRead.conversationId, waRead.userId], set: { readAt: sql`max(${waRead.readAt}, ${readTo})` } })
    .run();
}

// Read marks survive only for someone who had read both, so a merge never hides a message.
export function mergeInbox(db: Pick<Db, "select" | "update" | "delete">, fromId: string, intoId: string): void {
  db.update(waNote).set({ conversationId: intoId }).where(eq(waNote.conversationId, fromId)).run();
  const moving = new Map(db.select().from(waRead).where(eq(waRead.conversationId, fromId)).all().map((r) => [r.userId, r.readAt]));
  for (const kept of db.select().from(waRead).where(eq(waRead.conversationId, intoId)).all()) {
    const other = moving.get(kept.userId);
    const row = and(eq(waRead.conversationId, intoId), eq(waRead.userId, kept.userId));
    if (other === undefined) db.delete(waRead).where(row).run();
    else db.update(waRead).set({ readAt: Math.min(other, kept.readAt) }).where(row).run();
  }
  db.delete(waRead).where(eq(waRead.conversationId, fromId)).run();
}

export function findMedia(db: Db, messageId: string) {
  return db
    .select({
      numberId: waMessage.numberId,
      appId: waMessage.appId,
      kind: waMedia.kind,
      metaMediaId: waMedia.metaMediaId,
      contentType: waMedia.contentType,
      filename: waMedia.filename,
      status: waMedia.status,
      key: waMedia.r2Key,
    })
    .from(waMedia)
    .innerJoin(waMessage, eq(waMessage.id, waMedia.messageId))
    .where(eq(waMedia.messageId, messageId))
    .get();
}

// Null: the file could not be had.
export function settleMedia(db: Db, messageId: string, stored: { key: string; size: number } | null, now: number): void {
  db.update(waMedia)
    .set(stored ? { status: "ready", r2Key: stored.key, size: stored.size, updatedAt: now } : { status: "failed", updatedAt: now })
    .where(and(eq(waMedia.messageId, messageId), eq(waMedia.status, "pending")))
    .run();
}

export function pendingMedia(db: Db, numberId: string, metaMessageIds: string[]): string[] {
  return db
    .select({ id: waMedia.messageId })
    .from(waMedia)
    .innerJoin(waMessage, eq(waMessage.id, waMedia.messageId))
    .where(
      and(
        eq(waMessage.numberId, numberId),
        eq(waMedia.status, "pending"),
        sql`${waMessage.metaMessageId} IN (SELECT value FROM json_each(${JSON.stringify(metaMessageIds)}))`,
      ),
    )
    .all()
    .map((r) => r.id);
}

export function addUpload(db: Db, upload: Omit<typeof waUpload.$inferInsert, "createdAt">, now: number): void {
  db.insert(waUpload).values({ ...upload, createdAt: now }).run();
}

export function dropUpload(db: Pick<Db, "delete">, id: string): void {
  db.delete(waUpload).where(eq(waUpload.id, id)).run();
}

const UPLOAD_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

// Ends old uploads and returns the files that no message uses. The rows go first, so none can be sent while its file is deleted.
export function expireUploads(db: Db, now: number, limit: number): string[] {
  return db.transaction((tx) => {
    const old = tx
      .select({ id: waUpload.id, key: waUpload.r2Key, used: sql<number>`EXISTS (SELECT 1 FROM wa_media m WHERE m.r2_key = wa_upload.r2_key)` })
      .from(waUpload)
      .where(sql`${waUpload.createdAt} < ${now - UPLOAD_KEPT_MS}`)
      .limit(limit)
      .all();
    for (const { id } of old) dropUpload(tx, id);
    return old.filter((u) => !u.used).map((u) => u.key);
  });
}
