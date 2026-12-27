import { and, asc, desc, eq, lt, ne, or, sql, type SQL } from "drizzle-orm";
import type { DrizzleSqliteDODatabase } from "drizzle-orm/durable-sqlite";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { safeDownloadName } from "../core/download";
import { contactValues, parseMergeData, renderMerge } from "../shared/merge";
import type { Env } from "../env";
import type { AttachmentView, MessageView } from "./types";
import * as schema from "./client-schema";
import { keysetSlice, parseCursor } from "../core/cursor";
import { RelayError } from "../shared/errors";
import { type DeliveryView, type MailDeliveryStatus } from "../shared/views";
import { type MailTab, type Stream, type SuppressionReason, type MessageStatus } from "../shared/mail";
import { PAGE_SIZE } from "../shared/limits";
import { referencedIds } from "./threads";

export type MessageAccess = { out: boolean; inbound: "all" | string[]; exceptInbound?: string[] };

const notIn = (col: SQLiteColumn, ids: string[] | undefined): SQL | undefined =>
  ids?.length ? sql`(${col} IS NULL OR ${col} NOT IN (SELECT value FROM json_each(${JSON.stringify(ids)})))` : undefined;

export type MessageSummary = {
  id: string;
  appId: string;
  direction: "in" | "out";
  status: MessageStatus;
  opened: boolean;
  fromEmail: string | null;
  toEmail: string | null;
  subject: string | null;
  error: string | null;
  createdAt: number;
  sentAt: number | null;
};

export type MessageQuery = {
  direction: "in" | "out";
  appId?: string;
  status?: MessageStatus;
  // Unset returns both.
  opened?: boolean;
  // Exact match on to_email for out, from_email for in.
  email?: string;
  addressId?: string;
  cursor?: string;
};

type EventView = { type: string; occurredAt: number; detail: string | null };

type ThreadItem = {
  id: string;
  direction: "in" | "out";
  subject: string | null;
  fromEmail: string | null;
  createdAt: number;
};

export type MessageDetail = MessageView & { events: EventView[]; thread: ThreadItem[] };

type Db = DrizzleSqliteDODatabase<typeof schema>;

const THREAD_LIMIT = 20;

// Non-correlated: the granted ids reach SQL as one bound JSON array, so the bound-parameter limit never applies.
const olderThan = (createdAt: SQLiteColumn, id: SQLiteColumn, after: { createdAt: number; id: string }) =>
  or(lt(createdAt, after.createdAt), and(eq(createdAt, after.createdAt), lt(id, after.id)));

function inboundMatch(access: MessageAccess): SQL {
  const m = schema.message;
  const mm = schema.messageMailbox;
  if (access.inbound === "all") {
    if (!access.exceptInbound?.length) return sql`1`;
    const excluded = JSON.stringify(access.exceptInbound);
    return sql`(${m.addressId} IS NULL OR ${m.addressId} NOT IN (SELECT value FROM json_each(${excluded})) OR EXISTS (SELECT 1 FROM ${mm} WHERE ${mm.messageId} = ${m.id} AND ${mm.addressId} NOT IN (SELECT value FROM json_each(${excluded}))))`;
  }
  if (access.inbound.length === 0) return sql`0`;
  const allowed = JSON.stringify(access.inbound);
  return sql`(${m.addressId} IN (SELECT value FROM json_each(${allowed})) OR EXISTS (SELECT 1 FROM ${mm} WHERE ${mm.messageId} = ${m.id} AND ${mm.addressId} IN (SELECT value FROM json_each(${allowed}))))`;
}

export function visibleTo(access: MessageAccess): SQL {
  const m = schema.message;
  const match = inboundMatch(access);
  const inbound = sql`(${m.direction} = 'in' AND ${match})`;
  const consoleOut = sql`(${m.direction} = 'out' AND ${m.writtenBy} IS NOT NULL AND ${match})`;
  const apiOut = access.out ? sql`(${m.direction} = 'out' AND ${m.writtenBy} IS NULL)` : sql`0`;
  return sql`(${inbound} OR ${consoleOut} OR ${apiOut})`;
}

function inboundMatchSql(access: MessageAccess, alias = "m"): { sql: string; params: string[] } {
  if (access.inbound === "all") {
    if (!access.exceptInbound?.length) return { sql: "1", params: [] };
    const excluded = JSON.stringify(access.exceptInbound);
    return {
      sql: `(${alias}.address_id IS NULL OR ${alias}.address_id NOT IN (SELECT value FROM json_each(?)) OR EXISTS (SELECT 1 FROM message_mailbox mm WHERE mm.message_id = ${alias}.id AND mm.address_id NOT IN (SELECT value FROM json_each(?))))`,
      params: [excluded, excluded],
    };
  }
  if (access.inbound.length === 0) return { sql: "0", params: [] };
  const allowed = JSON.stringify(access.inbound);
  return {
    sql: `(${alias}.address_id IN (SELECT value FROM json_each(?)) OR EXISTS (SELECT 1 FROM message_mailbox mm WHERE mm.message_id = ${alias}.id AND mm.address_id IN (SELECT value FROM json_each(?))))`,
    params: [allowed, allowed],
  };
}

function visibleSql(access: MessageAccess, alias = "m"): { sql: string; params: string[] } {
  const match = inboundMatchSql(access, alias);
  const inbound = `(${alias}.direction = 'in' AND ${match.sql})`;
  const consoleOut = `(${alias}.direction = 'out' AND ${alias}.written_by IS NOT NULL AND ${match.sql})`;
  const apiOut = access.out ? `(${alias}.direction = 'out' AND ${alias}.written_by IS NULL)` : "0";
  return {
    sql: `(${inbound} OR ${consoleOut} OR ${apiOut})`,
    params: [...match.params, ...match.params],
  };
}

export type SuppressionView = { email: string; reason: SuppressionReason; stream: Stream | null; createdAt: number };

// Reason first: it never holds a colon, so the first one always ends it.
function parseSuppressionCursor(raw: string): { reason: string; email: string } {
  const [, reason, email] = /^(unsubscribe|bounce|complaint|manual):(.+)$/.exec(raw) ?? [];
  if (!reason) throw new RelayError("invalid cursor");
  return { reason, email };
}

// Range, not LIKE: the primary key serves it and no wildcard in an address needs escaping. char(1114111) is the largest code point.
export function listSuppressionRows(
  db: Db,
  q: { prefix?: string; cursor?: string },
): { rows: SuppressionView[]; nextCursor: string | null } {
  const s = schema.suppression;
  const after = q.cursor === undefined ? undefined : parseSuppressionCursor(q.cursor);
  const rows = db
    .select({ email: s.email, reason: s.reason, stream: s.stream, createdAt: s.createdAt })
    .from(s)
    .where(
      and(
        q.prefix ? sql`${s.email} >= ${q.prefix} AND ${s.email} < (${q.prefix} || char(1114111))` : undefined,
        after ? sql`(${s.email}, ${s.reason}) > (${after.email}, ${after.reason})` : undefined,
      ),
    )
    .orderBy(asc(s.email), asc(s.reason))
    .limit(PAGE_SIZE + 1)
    .all()
    .map((r): SuppressionView => ({ ...r, reason: r.reason as SuppressionReason, stream: r.stream as Stream | null }));
  const page = rows.slice(0, PAGE_SIZE);
  const last = page[PAGE_SIZE - 1];
  const nextCursor = rows.length > PAGE_SIZE ? `${last.reason}:${last.email}` : null;
  return { rows: page, nextCursor };
}


export function listDeliveryRows(
  db: Db,
  q: { appId: string; webhookId: string; cursor?: string; visible: "all" | string[] },
): { rows: DeliveryView[]; nextCursor: string | null } {
  const d = schema.webhookDelivery;
  const m = schema.message;
  const cursor = parseCursor(q.cursor);
  const rows = db
    .select({
      id: d.id,
      messageId: d.messageId,
      event: d.event,
      status: d.status,
      attempts: d.attempts,
      responseStatus: d.responseStatus,
      lastError: d.lastError,
      nextAttemptAt: d.nextAttemptAt,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
    })
    .from(d)
    .leftJoin(m, eq(m.id, d.messageId))
    .where(
      and(
        eq(d.appId, q.appId),
        eq(d.webhookId, q.webhookId),
        // Outbound-only deliveries have no address, so the restricted filter drops them.
        q.visible === "all"
          ? undefined
          : sql`(${m.addressId} IN (SELECT value FROM json_each(${JSON.stringify(q.visible)})) OR EXISTS (SELECT 1 FROM ${schema.messageMailbox} mm WHERE mm.message_id = ${m.id} AND mm.address_id IN (SELECT value FROM json_each(${JSON.stringify(q.visible)}))))`,
        cursor ? olderThan(d.createdAt, d.id, cursor) : undefined,
      ),
    )
    .orderBy(desc(d.createdAt), desc(d.id))
    .limit(PAGE_SIZE + 1)
    .all()
    .map((r): DeliveryView => ({ ...r, status: r.status as DeliveryView["status"] }));
  const { page, nextCursor } = keysetSlice(rows, PAGE_SIZE);
  return { rows: page, nextCursor };
}

export type FailureView = {
  id: string;
  appId: string | null;
  addressId: string | null;
  envelopeFrom: string | null;
  envelopeTo: string;
  error: string;
  attempts: number;
  receivedAt: number;
  updatedAt: number;
};

export function listInboundFailureRows(
  db: Db,
  access: MessageAccess,
  q: { cursor?: string; appId?: string; q?: string } = {},
): { rows: FailureView[]; nextCursor: string | null } {
  const f = schema.inboundFailure;
  const cursor = parseCursor(q.cursor);
  const search = q.q?.trim().toLowerCase();
  const rows = db
    .select({
      id: f.id,
      appId: f.appId,
      addressId: f.addressId,
      envelopeFrom: f.envelopeFrom,
      envelopeTo: f.envelopeTo,
      error: f.error,
      attempts: f.attempts,
      receivedAt: f.receivedAt,
      updatedAt: f.updatedAt,
    })
    .from(f)
    .where(
      and(
        access.inbound === "all" ? notIn(f.addressId, access.exceptInbound) : sql`${f.addressId} IN (SELECT value FROM json_each(${JSON.stringify(access.inbound)}))`,
        q.appId ? eq(f.appId, q.appId) : undefined,
        // instr, not LIKE: "_" is common in addresses.
        search ? sql`(instr(lower(${f.envelopeTo}), ${search}) > 0 OR instr(lower(coalesce(${f.envelopeFrom}, '')), ${search}) > 0)` : undefined,
        cursor ? olderThan(f.receivedAt, f.id, cursor) : undefined,
      ),
    )
    .orderBy(desc(f.receivedAt), desc(f.id))
    .limit(PAGE_SIZE + 1)
    .all();
  const { page, nextCursor } = keysetSlice(rows.map((r) => ({ ...r, createdAt: r.receivedAt })), PAGE_SIZE);
  return { rows: page.map(({ createdAt: _createdAt, ...r }) => r), nextCursor };
}

export function getInboundFailureRow(db: Db, id: string): (FailureView & { rawKey: string; authResults: string | null }) | null {
  const f = schema.inboundFailure;
  const [row] = db
    .select({
      id: f.id,
      rawKey: f.rawKey,
      appId: f.appId,
      addressId: f.addressId,
      envelopeFrom: f.envelopeFrom,
      envelopeTo: f.envelopeTo,
      authResults: f.authResults,
      error: f.error,
      attempts: f.attempts,
      receivedAt: f.receivedAt,
      updatedAt: f.updatedAt,
    })
    .from(f)
    .where(eq(f.id, id))
    .limit(1)
    .all();
  return row ?? null;
}

export function listMessageRows(
  db: Db,
  q: MessageQuery,
  access: MessageAccess,
): { rows: MessageSummary[]; nextCursor: string | null } {
  const m = schema.message;
  // A click proves an open even when the reader blocks the tracking image.
  const opened = sql<number>`(${m.opens} > 0 OR ${m.clicks} > 0)`;
  const cursor = parseCursor(q.cursor);
  const rows = db
    .select({
      id: m.id,
      appId: m.appId,
      direction: m.direction,
      status: m.status,
      opened,
      fromEmail: m.fromEmail,
      toEmail: m.toEmail,
      subject: m.subject,
      error: m.error,
      createdAt: m.createdAt,
      sentAt: m.sentAt,
    })
    .from(m)
    .where(
      and(
        visibleTo(access),
        eq(m.direction, q.direction),
        q.appId ? eq(m.appId, q.appId) : undefined,
        q.status ? eq(m.status, q.status) : undefined,
        q.opened === undefined ? undefined : q.opened ? opened : sql`NOT ${opened}`,
        q.addressId
          ? sql`(${m.addressId} = ${q.addressId} OR EXISTS (SELECT 1 FROM ${schema.messageMailbox} mm WHERE mm.message_id = ${m.id} AND mm.address_id = ${q.addressId}))`
          : undefined,
        q.email ? eq(q.direction === "out" ? m.toEmail : m.fromEmail, q.email) : undefined,
        cursor ? olderThan(m.createdAt, m.id, cursor) : undefined,
      ),
    )
    .orderBy(desc(m.createdAt), desc(m.id))
    .limit(PAGE_SIZE + 1)
    .all()
    .map((r): MessageSummary => ({ ...r, opened: Boolean(r.opened), direction: r.direction as "in" | "out", status: r.status as MessageStatus }));
  const { page, nextCursor } = keysetSlice(rows, PAGE_SIZE);
  return { rows: page, nextCursor };
}

// The label, the preview hint and the download share one name, so a bidi override never shows a false extension.
export function attachmentViews(db: Db, messageId: string): AttachmentView[] {
  return db
    .select({
      id: schema.attachment.id,
      filename: schema.attachment.filename,
      contentType: schema.attachment.contentType,
      sizeBytes: schema.attachment.sizeBytes,
      contentId: schema.attachment.contentId,
      position: schema.attachment.position,
    })
    .from(schema.attachment)
    .where(eq(schema.attachment.messageId, messageId))
    .orderBy(asc(schema.attachment.position))
    .all()
    .map((a) => ({ ...a, filename: safeDownloadName(a.filename, `attachment-${a.position}`) }));
}

// The thread is other letters of the same app that share its thread_id, or reply headers for unthreaded test rows. Rows the reader cannot see are left out.
function threadOf(
  db: Db,
  row: { id: string; appId: string; threadId: string | null; rfcMessageId: string | null; inReplyTo: string | null; rfcReferences: string | null },
  access: MessageAccess,
): ThreadItem[] {
  const m = schema.message;
  if (row.threadId) {
    return db
      .select({ id: m.id, direction: m.direction, subject: m.subject, fromEmail: m.fromEmail, createdAt: m.createdAt })
      .from(m)
      .where(and(eq(m.threadId, row.threadId), ne(m.id, row.id), visibleTo(access)))
      .orderBy(asc(m.createdAt), asc(m.id))
      .limit(THREAD_LIMIT)
      .all()
      .map((r): ThreadItem => ({ ...r, direction: r.direction as "in" | "out" }));
  }
  const parents = referencedIds(row.inReplyTo, row.rfcReferences);
  const link = or(
    parents.length > 0 ? sql`${m.rfcMessageId} IN (SELECT value FROM json_each(${JSON.stringify(parents)}))` : undefined,
    row.rfcMessageId ? eq(m.inReplyTo, row.rfcMessageId) : undefined,
  );
  if (!link) return [];
  return db
    .select({ id: m.id, direction: m.direction, subject: m.subject, fromEmail: m.fromEmail, createdAt: m.createdAt })
    .from(m)
    .where(and(eq(m.appId, row.appId), ne(m.id, row.id), visibleTo(access), link))
    .orderBy(asc(m.createdAt), asc(m.id))
    .limit(THREAD_LIMIT)
    .all()
    .map((r): ThreadItem => ({ ...r, direction: r.direction as "in" | "out" }));
}

// Campaign messages keep no html or text of their own: they render from the campaign row and their merge data.
// Null means "not a campaign message" or "the campaign or its merge data is gone"; the caller decides which.
export type MessageBody = { html: string; text: string };

export function messageBody(db: Db, row: { campaignId: string | null; mergeData: string | null }): MessageBody | null {
  const merge = parseMergeData(row.mergeData);
  if (!row.campaignId || !merge) return null;
  const c = db
    .select({
      html: schema.campaign.html,
      text: schema.campaign.text,
      sentHtml: schema.campaign.sentHtml,
      sentText: schema.campaign.sentText,
      postalAddress: schema.campaign.postalAddress,
    })
    .from(schema.campaign)
    .where(eq(schema.campaign.id, row.campaignId))
    .get();
  if (!c) return null;
  const values = contactValues(merge, c.postalAddress ?? "");
  return { html: renderMerge(c.sentHtml ?? c.html, values, "html"), text: renderMerge(c.sentText ?? c.text, values, "text") };
}

// The R2 key comes only from the stored row; the URL names just the part.
// contentType is the stored type of an attachment, and null for the html and raw parts.
// A body is html rendered on read for a campaign message, so it needs no R2 read.
export type MessageFile = { key: string; name: string; contentType: string | null } | { body: string; name: string; contentType: null };

export function readMessageFile(db: Db, id: string, part: string, access: MessageAccess): MessageFile | null {
  const row = db
    .select({
      direction: schema.message.direction,
      htmlKey: schema.message.htmlKey,
      rawKey: schema.message.rawKey,
      campaignId: schema.message.campaignId,
      mergeData: schema.message.mergeData,
    })
    .from(schema.message)
    .where(and(eq(schema.message.id, id), visibleTo(access)))
    .get();
  if (!row) return null;
  if (part === "html") {
    const body = messageBody(db, row);
    if (body) return { body: body.html, name: `${id}.html`, contentType: null };
    return row.htmlKey ? { key: row.htmlKey, name: `${id}.html`, contentType: null } : null;
  }
  if (part === "raw")
    return row.direction === "in" && row.rawKey ? { key: row.rawKey, name: `${id}.eml`, contentType: null } : null;
  const file = db
    .select({
      r2Key: schema.attachment.r2Key,
      filename: schema.attachment.filename,
      position: schema.attachment.position,
      contentType: schema.attachment.contentType,
    })
    .from(schema.attachment)
    .where(and(eq(schema.attachment.id, part), eq(schema.attachment.messageId, id)))
    .get();
  return file
    ? {
        key: file.r2Key,
        name: safeDownloadName(file.filename, `attachment-${file.position}`),
        contentType: file.contentType,
      }
    : null;
}

export async function readMessageDetail(db: Db, env: Env, id: string, access: MessageAccess): Promise<MessageDetail | null> {
  const row = db
    .select()
    .from(schema.message)
    .where(and(eq(schema.message.id, id), visibleTo(access)))
    .get();
  if (!row) return null;
  const events = db
    .select({ type: schema.messageEvent.type, occurredAt: schema.messageEvent.occurredAt, detail: schema.messageEvent.detail })
    .from(schema.messageEvent)
    .where(eq(schema.messageEvent.messageId, id))
    .orderBy(asc(schema.messageEvent.occurredAt), asc(schema.messageEvent.id))
    .all();
  const body = messageBody(db, row);
  const object = row.htmlKey ? await env.MAIL.get(row.htmlKey) : null;
  return {
    ...row,
    html: body?.html ?? (object ? await object.text() : null),
    text: body?.text ?? row.text,
    attachments: attachmentViews(db, id),
    events,
    thread: threadOf(db, row, access),
  };
}

export type MessageByKey = {
  key: string;
  messageId: string;
  status: MessageStatus;
  sentAt: number | null;
  deliveredAt: number | null;
  bouncedAt: number | null;
  complainedAt: number | null;
  opens: number;
  clicks: number;
  error: string | null;
};

// Keys and ids go in as one JSON array so a 100-key lookup stays one bound parameter.
export function messagesByKeyRows(db: Db, appId: string, keys: string[]): MessageByKey[] {
  const rows = db
    .select({
      id: schema.message.id,
      key: schema.message.idempotencyKey,
      status: schema.message.status,
      sentAt: schema.message.sentAt,
      opens: schema.message.opens,
      clicks: schema.message.clicks,
      error: schema.message.error,
    })
    .from(schema.message)
    .where(and(eq(schema.message.appId, appId), sql`${schema.message.idempotencyKey} IN (SELECT value FROM json_each(${JSON.stringify(keys)}))`))
    .all();
  if (rows.length === 0) return [];
  const events = db
    .select({ messageId: schema.messageEvent.messageId, type: schema.messageEvent.type, occurredAt: schema.messageEvent.occurredAt })
    .from(schema.messageEvent)
    .where(sql`${schema.messageEvent.messageId} IN (SELECT value FROM json_each(${JSON.stringify(rows.map((r) => r.id))}))`)
    .orderBy(asc(schema.messageEvent.occurredAt), asc(schema.messageEvent.id))
    .all();
  const firstAt = new Map<string, Record<string, number>>();
  for (const e of events) {
    const seen = firstAt.get(e.messageId) ?? {};
    seen[e.type] ??= e.occurredAt;
    firstAt.set(e.messageId, seen);
  }
  return rows.map((r) => {
    const at = firstAt.get(r.id) ?? {};
    return {
      key: r.key ?? "",
      messageId: r.id,
      status: r.status as MessageStatus,
      sentAt: r.sentAt,
      deliveredAt: at.Delivery ?? null,
      bouncedAt: at.Bounce ?? null,
      complainedAt: at.Complaint ?? null,
      opens: r.opens,
      clicks: r.clicks,
      error: r.error,
    };
  });
}

export type ThreadQuery = {
  tab: MailTab;
  appId?: string;
  addressId?: string;
  cursor?: string;
};

export type ThreadRow = {
  threadId: string;
  appId: string;
  subject: string | null;
  lastMessageId: string;
  lastDirection: "in" | "out";
  lastFromEmail: string | null;
  lastFromName: string | null;
  lastWrittenBy: string | null;
  lastText: string | null;
  lastAt: number;
  cpDirection: "in" | "out";
  cpFromEmail: string | null;
  cpFromName: string | null;
  cpToEmail: string | null;
  mailboxAddressId: string | null;
  unread: boolean;
  messageCount: number;
};

// Mailboxes this reader may see conversations of; '' is mail that arrived with no mailbox, which only workspace-wide readers see.
function readableAddresses(storage: DurableObjectStorage, access: MessageAccess): string[] {
  if (access.inbound !== "all") return access.inbound;
  const except = new Set(access.exceptInbound ?? []);
  // Hops from one mailbox to the next through the index instead of reading every row.
  return storage.sql
    .exec<{ a: string }>(
      `WITH RECURSIVE hop(a) AS (
         SELECT min(address_id) FROM thread_summary
         UNION ALL
         SELECT (SELECT min(address_id) FROM thread_summary WHERE address_id > hop.a) FROM hop WHERE hop.a IS NOT NULL
       ) SELECT a FROM hop WHERE a IS NOT NULL`,
    )
    .toArray()
    .map((r) => r.a)
    .filter((a) => !except.has(a));
}

function unreadSql(userId: string | null, baseline: number | null, s: string, tr: string): { sql: string; params: number[] } {
  if (!userId) return { sql: "0", params: [] };
  return baseline !== null
    ? { sql: `(${s}.last_in_at IS NOT NULL AND ${s}.last_in_at > COALESCE(${tr}.read_at, ?))`, params: [baseline] }
    : { sql: `(${s}.last_in_at IS NOT NULL AND (${tr}.read_at IS NULL OR ${s}.last_in_at > ${tr}.read_at))`, params: [] };
}

const readJoin = (s: string, tr: string) => `LEFT JOIN thread_read ${tr} ON ${tr}.thread_id = ${s}.thread_id AND ${tr}.user_id = ?`;

// Unread counts straight from the summary rows: a conversation is unread for a reader when its newest incoming mail in a readable mailbox is newer than their read mark.
export function unreadCounts(
  storage: DurableObjectStorage,
  userId: string | null,
  addressIds: string[],
  access: MessageAccess,
  appId?: string,
): { total: number; byAddress: Record<string, number> } {
  const byAddress = Object.fromEntries(addressIds.map((id) => [id, 0]));
  if (!userId) return { total: 0, byAddress };
  const readable = readableAddresses(storage, access);
  if (readable.length === 0) return { total: 0, byAddress };
  const unread = unreadSql(userId, storage.kv.get<number>("mail_read_baseline") ?? null, "s", "tr");
  const app = appId ? " AND s.app_id = ?" : "";
  const base = `FROM thread_summary s ${readJoin("s", "tr")} WHERE s.address_id IN (SELECT value FROM json_each(?))${app} AND ${unread.sql}`;
  const args = (list: string[]) => [userId, JSON.stringify(list), ...(appId ? [appId] : []), ...unread.params];
  const total = storage.sql.exec<{ n: number }>(`SELECT count(DISTINCT s.thread_id) AS n ${base}`, ...args(readable)).one().n;
  const wanted = addressIds.filter((id) => readable.includes(id));
  if (wanted.length > 0) {
    const rows = storage.sql.exec<{ a: string; n: number }>(`SELECT s.address_id AS a, count(*) AS n ${base} GROUP BY s.address_id`, ...args(wanted)).toArray();
    for (const r of rows) byAddress[r.a] = r.n;
  }
  return { total, byAddress };
}

type SummaryRow = {
  thread_id: string;
  app_id: string;
  address_id: string;
  subject: string | null;
  last_at: number;
  message_count: number;
  last_message_id: string;
  last_direction: "in" | "out";
  last_from_email: string | null;
  last_from_name: string | null;
  last_written_by: string | null;
  last_text: string | null;
  cp_direction: "in" | "out";
  cp_from_email: string | null;
  cp_from_name: string | null;
  cp_to_email: string | null;
};

// Each readable mailbox walks its own index, then the walks are merged. A conversation held by several readable mailboxes is listed once, at the
// newest of its rows that passes the filter, so a reader never gets a preview, time or count from a mailbox they cannot read.
export function listThreadRows(
  storage: DurableObjectStorage,
  userId: string | null,
  q: ThreadQuery,
  access: MessageAccess,
): { rows: ThreadRow[]; nextCursor: string | null; unreadCount: number } {
  const cursor = parseCursor(q.cursor);
  let readable = readableAddresses(storage, access);
  if (q.addressId) readable = readable.includes(q.addressId) ? [q.addressId] : [];
  if (readable.length === 0) return { rows: [], nextCursor: null, unreadCount: 0 };
  const baseline = storage.kv.get<number>("mail_read_baseline") ?? null;
  const readerId = userId ?? "";
  const readableJson = JSON.stringify(readable);
  const appSql = (s: string) => (q.appId ? ` AND ${s}.app_id = ?` : "");
  const appParams = q.appId ? [q.appId] : [];
  const filter = (s: string, tr: string): { sql: string; params: (string | number)[] } => {
    if (q.tab === "sent") return { sql: `${s}.has_sent = 1`, params: [] };
    if (q.tab === "unread") {
      const u = unreadSql(userId, baseline, s, tr);
      return { sql: u.sql, params: u.params };
    }
    return { sql: "1", params: [] };
  };
  const fs = filter("s", "tr");
  const fo = filter("o", "tro");
  const newer =
    readable.length > 1
      ? ` AND NOT EXISTS (SELECT 1 FROM thread_summary o ${readJoin("o", "tro")} WHERE o.thread_id = s.thread_id AND o.address_id IN (SELECT value FROM json_each(?))${appSql("o")} AND ${fo.sql} AND (o.last_at > s.last_at OR (o.last_at = s.last_at AND o.address_id < s.address_id)))`
      : "";
  const newerParams = readable.length > 1 ? [readerId, readableJson, ...appParams, ...fo.params] : [];
  const after = cursor ? " AND (s.last_at < ? OR (s.last_at = ? AND s.thread_id < ?))" : "";
  const afterParams = cursor ? [cursor.createdAt, cursor.createdAt, cursor.id] : [];
  const candidates: SummaryRow[] = [];
  for (const address of readable) {
    candidates.push(
      ...storage.sql
        .exec<SummaryRow>(
          `SELECT s.* FROM thread_summary s ${readJoin("s", "tr")} WHERE s.address_id = ?${appSql("s")} AND ${fs.sql}${newer}${after}
           ORDER BY s.last_at DESC, s.thread_id DESC LIMIT ?`,
          readerId, address, ...appParams, ...fs.params, ...newerParams, ...afterParams, PAGE_SIZE + 1,
        )
        .toArray(),
    );
  }
  candidates.sort((a, b) => b.last_at - a.last_at || (a.thread_id < b.thread_id ? 1 : a.thread_id > b.thread_id ? -1 : 0));
  const { page, nextCursor } = keysetSlice(
    candidates.slice(0, PAGE_SIZE + 1).map((r) => ({ ...r, createdAt: r.last_at, id: r.thread_id })),
    PAGE_SIZE,
  );
  const unreadIds = new Set<string>();
  if (userId && page.length > 0) {
    const u = unreadSql(userId, baseline, "s", "tr");
    for (const r of storage.sql
      .exec<{ id: string }>(
        `SELECT DISTINCT s.thread_id AS id FROM thread_summary s ${readJoin("s", "tr")} WHERE s.thread_id IN (SELECT value FROM json_each(?)) AND s.address_id IN (SELECT value FROM json_each(?)) AND ${u.sql}`,
        userId, JSON.stringify(page.map((p) => p.thread_id)), readableJson, ...u.params,
      )
      .toArray()) unreadIds.add(r.id);
  }
  const u = unreadSql(userId, baseline, "s", "tr");
  const unreadCount = userId
    ? storage.sql
        .exec<{ n: number }>(
          `SELECT count(DISTINCT s.thread_id) AS n FROM thread_summary s ${readJoin("s", "tr")} WHERE s.address_id IN (SELECT value FROM json_each(?))${appSql("s")} AND ${u.sql}`,
          userId, readableJson, ...appParams, ...u.params,
        )
        .one().n
    : 0;
  return {
    rows: page.map((r) => ({
      threadId: r.thread_id,
      appId: r.app_id,
      subject: r.subject,
      lastMessageId: r.last_message_id,
      lastDirection: r.last_direction,
      lastFromEmail: r.last_from_email,
      lastFromName: r.last_from_name,
      lastWrittenBy: r.last_written_by,
      lastText: r.last_text,
      lastAt: r.last_at,
      cpDirection: r.cp_direction,
      cpFromEmail: r.cp_from_email,
      cpFromName: r.cp_from_name,
      cpToEmail: r.cp_to_email,
      mailboxAddressId: r.address_id === "" ? null : r.address_id,
      unread: unreadIds.has(r.thread_id),
      messageCount: r.message_count,
    })),
    nextCursor,
    unreadCount,
  };
}
export type ThreadMessageRaw = {
  id: string;
  direction: "in" | "out";
  status: MessageStatus;
  fromEmail: string | null;
  fromName: string | null;
  toEmail: string | null;
  subject: string | null;
  text: string | null;
  html: string | null;
  writtenBy: string | null;
  deliveryStatus: MailDeliveryStatus;
  createdAt: number;
  attachments: AttachmentView[];
};

export type ThreadDetailRaw = {
  threadId: string;
  appId: string;
  subject: string | null;
  counterpartName: string | null;
  counterpartEmail: string | null;
  mailboxAddressIds: string[];
  latestMessageId: string;
  messages: ThreadMessageRaw[];
};

function canSeeAddress(access: MessageAccess, addressId: string): boolean {
  if (access.inbound === "all") return !access.exceptInbound?.includes(addressId);
  return access.inbound.includes(addressId);
}

function deliveryStatusFor(status: MessageStatus, events: string[]): MailDeliveryStatus {
  if (status === "suppressed") return "suppressed";
  if (status === "failed") return "failed";
  if (status === "queued") return "queued";
  if (events.includes("Bounce") || events.includes("Complaint") || events.includes("Reject")) return "bounced";
  if (events.includes("Delivery")) return "delivered";
  return "sent";
}

export async function readThreadDetail(
  db: Db,
  env: Env,
  storage: DurableObjectStorage,
  threadId: string,
  userId: string | null,
  access: MessageAccess,
  opts: { markRead?: boolean } = {},
): Promise<ThreadDetailRaw | null> {
  const m = schema.message;
  const rows = db
    .select()
    .from(m)
    .where(and(eq(m.threadId, threadId), visibleTo(access)))
    .orderBy(asc(m.createdAt), asc(m.id))
    .all();
  if (!rows.some((r) => r.direction === "in" || r.writtenBy !== null)) return null;

  if (userId && opts.markRead !== false) {
    const maxAt = rows.reduce((max, r) => Math.max(max, r.createdAt), rows[0]!.createdAt);
    storage.transactionSync(() => {
      storage.sql.exec(
        `INSERT INTO thread_read (thread_id, user_id, read_at)
         VALUES (?, ?, ?)
         ON CONFLICT (thread_id, user_id) DO UPDATE SET read_at = max(thread_read.read_at, excluded.read_at)`,
        threadId,
        userId,
        maxAt,
      );
    });
  }

  const outIds = rows.filter((r) => r.direction === "out").map((r) => r.id);
  const eventsByMsg = new Map<string, string[]>();
  if (outIds.length > 0) {
    const evRows = db
      .select({ messageId: schema.messageEvent.messageId, type: schema.messageEvent.type })
      .from(schema.messageEvent)
      .where(sql`${schema.messageEvent.messageId} IN (SELECT value FROM json_each(${JSON.stringify(outIds)}))`)
      .all();
    for (const e of evRows) {
      const list = eventsByMsg.get(e.messageId);
      if (list) list.push(e.type);
      else eventsByMsg.set(e.messageId, [e.type]);
    }
  }

  const mailRows = rows.filter((r) => r.direction === "in" || r.writtenBy !== null);
  const mailIds = mailRows.map((r) => r.id);
  const mailboxSet = new Set<string>();
  for (const r of mailRows) {
    if (r.addressId && canSeeAddress(access, r.addressId)) mailboxSet.add(r.addressId);
  }
  if (mailIds.length > 0) {
    const mmRows = db
      .select({ addressId: schema.messageMailbox.addressId })
      .from(schema.messageMailbox)
      .where(sql`${schema.messageMailbox.messageId} IN (SELECT value FROM json_each(${JSON.stringify(mailIds)}))`)
      .all();
    for (const mm of mmRows) {
      if (canSeeAddress(access, mm.addressId)) mailboxSet.add(mm.addressId);
    }
  }

  const messages: ThreadMessageRaw[] = await Promise.all(
    rows.map(async (row) => {
      const body = messageBody(db, row);
      const object = !body && row.htmlKey ? await env.MAIL.get(row.htmlKey) : null;
      const html = body?.html ?? (object ? await object.text() : null);
      const status = row.status as MessageStatus;
      return {
        id: row.id,
        direction: row.direction as "in" | "out",
        status,
        fromEmail: row.fromEmail,
        fromName: row.fromName,
        toEmail: row.toEmail,
        subject: row.subject,
        text: body?.text ?? row.text,
        html,
        writtenBy: row.writtenBy,
        deliveryStatus: deliveryStatusFor(status, eventsByMsg.get(row.id) ?? []),
        createdAt: row.createdAt,
        attachments: attachmentViews(db, row.id),
      };
    }),
  );

  const firstInbound = [...rows].reverse().find((r) => r.direction === "in");
  const lastRow = rows[rows.length - 1]!;
  const subject = [...rows].reverse().find((r) => r.subject?.trim())?.subject ?? lastRow.subject ?? null;

  return {
    threadId,
    appId: lastRow.appId,
    subject,
    counterpartName: firstInbound?.fromName ?? null,
    counterpartEmail: firstInbound?.fromEmail ?? lastRow.toEmail ?? null,
    mailboxAddressIds: [...mailboxSet],
    latestMessageId: lastRow.id,
    messages,
  };
}

export type ReplyContext = { appId: string; addressId: string; to: string; subject: string; inReplyTo: string | null; references: string[] };

// A reply answers the newest received message the reader can see, from the mailbox it arrived at.
export function readReplyContext(db: Db, threadId: string, access: MessageAccess): ReplyContext | null {
  const m = schema.message;
  const rows = db
    .select()
    .from(m)
    .where(and(eq(m.threadId, threadId), visibleTo(access)))
    .orderBy(desc(m.createdAt), desc(m.id))
    .all();
  const target = rows.find((r) => r.direction === "in" && r.addressId && r.fromEmail);
  if (!target) return null;
  // One letter can reach several mailboxes; the reply goes out from one this reader is allowed to use, never another's.
  const linked = db.select({ addressId: schema.messageMailbox.addressId }).from(schema.messageMailbox).where(eq(schema.messageMailbox.messageId, target.id)).all();
  const addressId = [target.addressId!, ...linked.map((l) => l.addressId)].find((id) => canSeeAddress(access, id));
  if (!addressId) return null;
  const subject = (target.subject ?? "").replace(/[\r\n]+/g, " ").trim();
  return {
    appId: target.appId,
    addressId,
    to: target.fromEmail!,
    subject: (/^re:/i.test(subject) ? subject : `Re: ${subject}`).slice(0, 200),
    inReplyTo: target.rfcMessageId,
    references: [...new Set([...referencedIds(target.rfcReferences), ...(target.rfcMessageId ? [target.rfcMessageId] : [])])].slice(-20),
  };
}

// Puts a conversation back to unread: the read mark goes to just before its newest incoming mail.
export function markThreadUnreadRow(storage: DurableObjectStorage, threadId: string, userId: string, access: MessageAccess): boolean {
  const vis = visibleSql(access, "m");
  const row = storage.sql
    .exec<{ lastIn: number | null }>(
      `SELECT MAX(CASE WHEN m.direction = 'in' THEN m.created_at END) AS lastIn FROM message m WHERE m.thread_id = ? AND ${vis.sql}`,
      threadId,
      ...vis.params,
    )
    .one();
  if (row.lastIn === null) return false;
  storage.sql.exec(
    `INSERT INTO thread_read (thread_id, user_id, read_at) VALUES (?, ?, ?)
     ON CONFLICT (thread_id, user_id) DO UPDATE SET read_at = excluded.read_at`,
    threadId,
    userId,
    row.lastIn - 1,
  );
  return true;
}

export function markThreadReadRow(
  storage: DurableObjectStorage,
  threadId: string,
  userId: string,
  access: MessageAccess,
): boolean {
  const vis = visibleSql(access, "m");
  const row = storage.sql
    .exec<{ maxAt: number | null; hasMail: number | null }>(
      `SELECT MAX(m.created_at) AS maxAt,
              MAX(CASE WHEN m.direction = 'in' OR m.written_by IS NOT NULL THEN 1 ELSE 0 END) AS hasMail
       FROM message m
       WHERE m.thread_id = ? AND ${vis.sql}`,
      threadId,
      ...vis.params,
    )
    .one();
  if (!row.hasMail || row.maxAt === null) return false;
  storage.transactionSync(() => {
    storage.sql.exec(
      `INSERT INTO thread_read (thread_id, user_id, read_at)
       VALUES (?, ?, ?)
       ON CONFLICT (thread_id, user_id) DO UPDATE SET read_at = max(thread_read.read_at, excluded.read_at)`,
      threadId,
      userId,
      row.maxAt,
    );
  });
  return true;
}
