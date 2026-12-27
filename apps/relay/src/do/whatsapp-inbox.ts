import { and, desc, eq, sql } from "drizzle-orm";
import { RelayError } from "../shared/errors";
import type { WhatsAppCustomer, WhatsAppTab } from "../shared/whatsapp";
import * as schema from "./client-schema";
import { type Db, WINDOW_MS } from "./whatsapp";

const { waContact, waConversation, waMessage, waNote, waRead } = schema;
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
  unread: boolean;
};
export type WhatsAppItem = {
  id: string;
  kind: "in" | "out" | "note";
  type: string;
  text: string;
  status: string | null;
  error: string | null;
  byId: string | null;
  at: number;
};

const customer = { phone: waContact.phone, username: waContact.username, name: waContact.profileName };
// By arrival, not by Meta's time: a message that arrives late is still new to the reader.
const unreadFor = (userId: string) => sql<number>`EXISTS (
  SELECT 1 FROM wa_message m WHERE m.conversation_id = ${waConversation.id} AND m.direction = 'in'
  AND m.created_at > coalesce((SELECT read_at FROM wa_read r WHERE r.conversation_id = ${waConversation.id} AND r.user_id = ${userId}), 0))`;
const newest = (column: string) =>
  sql<string | null>`(SELECT ${sql.raw(column)} FROM wa_message m WHERE m.conversation_id = ${waConversation.id} ORDER BY m.occurred_at DESC, m.rowid DESC LIMIT 1)`;

export function listConversations(
  db: Db,
  q: { numberIds: string[]; tab: WhatsAppTab; userId: string; cursor?: string },
): { rows: WhatsAppRow[]; nextCursor: string | null } {
  const [at, afterId] = q.cursor?.split("_", 2).length === 2 ? [Number(q.cursor.slice(0, q.cursor.indexOf("_"))), q.cursor.slice(q.cursor.indexOf("_") + 1)] : [];
  if (q.cursor && !Number.isSafeInteger(at)) throw new RelayError("invalid input");
  const rows = db
    .select({
      id: waConversation.id,
      numberId: waConversation.numberId,
      customer,
      assigneeId: waConversation.assigneeId,
      lastMessageAt: waConversation.lastMessageAt,
      preview: newest("m.preview"),
      direction: newest("m.direction"),
      unread: unreadFor(q.userId),
    })
    .from(waConversation)
    .innerJoin(waContact, eq(waContact.id, waConversation.contactId))
    .where(
      and(
        sql`${waConversation.numberId} IN (SELECT value FROM json_each(${JSON.stringify(q.numberIds)}))`,
        eq(waConversation.status, q.tab === "solved" ? "solved" : "open"),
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
    rows: page.map(({ direction, preview, unread, ...r }) => ({ ...r, preview: preview ?? "", lastFromUs: direction === "out", unread: Boolean(unread) })),
    nextCursor: rows.length > PAGE ? `${last.lastMessageAt}_${last.id}` : null,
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

function textOf(type: string, preview: string | null, payload: string): string {
  if (type !== "text") return preview ?? "";
  const body = JSON.parse(payload) as { body?: string; text?: { body?: string } };
  return body.text?.body ?? body.body ?? preview ?? "";
}

export function readConversation(db: Db, id: string) {
  const found = findConversation(db, id);
  if (!found) return null;
  const { bsuid: _, lastInboundAt, ...conversation } = found;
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
  const items: WhatsAppItem[] = [
    ...shown.map((m) => ({
      id: m.id,
      kind: m.direction as "in" | "out",
      type: m.type,
      text: textOf(m.type, m.preview, m.payload),
      status: m.direction === "out" ? m.status : null,
      error: m.error,
      byId: m.sentBy,
      at: m.occurredAt,
    })),
    ...notes.map((n) => ({ id: n.id, kind: "note" as const, type: "note", text: n.body, status: null, error: null, byId: n.userId, at: n.createdAt })),
  ].sort((a, b) => a.at - b.at);
  const arrived = shown.filter((m) => m.direction === "in").map((m) => m.createdAt);
  const readTo = arrived.length > 0 ? Math.max(...arrived) : null;
  return { ...conversation, readTo, replyUntil: lastInboundAt === null ? null : lastInboundAt + WINDOW_MS, items, more };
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
    db.delete(waRead).where(and(eq(waRead.conversationId, conversationId), eq(waRead.userId, userId))).run();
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
