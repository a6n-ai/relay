import { sanitizeEmailHtml } from "@relay/email/sanitize";
import type { z } from "zod";
import { attachmentsSchema } from "../shared/schemas";
import { htmlToText } from "@relay/email/text";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { decodeCursor } from "../core/cursor";
import { coreDb } from "../db/core/client";
import { address } from "../db/core/schema";
import { securityDb } from "../db/security/client";
import { user } from "../db/security/schema";
import { clientFor } from "../do/client";
import type { ThreadQuery } from "../do/console-reads";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { newId } from "../shared/ids";
import { snippetFromText } from "../shared/mail-display";
import { allows } from "../shared/permissions";
import type { MailRailView, ReplyView, SentCampaignView, ThreadDetailView, ThreadMessageView, ThreadSummaryView } from "../shared/views";
import { heldCidImages, messageAccess } from "./inbox";
import type { Principal } from "./principal";

function requireMailboxRead(p: Principal) {
  if (!allows(p.grants ?? [], { mailbox: ["read"] })) throw new RelayError("forbidden");
}

function requireMailboxSend(p: Principal) {
  if (!allows(p.grants ?? [], { mailbox: ["send"] })) throw new RelayError("forbidden");
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const htmlFromText = (text: string) => `<div style="white-space:pre-wrap">${escapeHtml(text)}</div>`;

async function replyState(env: Env, p: Principal, threadId: string, access: Awaited<ReturnType<typeof messageAccess>>): Promise<ReplyView> {
  const no = (reason: string): ReplyView => ({ allowed: false, reason, from: null, to: null });
  if (!allows(p.grants ?? [], { mailbox: ["send"] })) return no("Your role cannot send mail.");
  const ctx = await clientFor(env, p.workspaceId).replyContext(p.workspaceId, threadId, access);
  if (!ctx) return no("There is no received message in this conversation to reply to.");
  const [box] = await coreDb(env)
    .select({ email: address.email, canSend: address.canSend })
    .from(address)
    .where(and(eq(address.id, ctx.addressId), eq(address.workspaceId, p.workspaceId)));
  if (!box) return no("The mailbox this arrived at no longer exists.");
  if (!box.canSend) return no("This mailbox only receives mail, so it cannot reply. Change it to send and receive in Domains.");
  return { allowed: true, reason: null, from: box.email, to: ctx.to };
}

async function resolveAddressEmails(env: Env, workspaceId: string, addressIds: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(addressIds.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await coreDb(env)
    .select({ id: address.id, email: address.email })
    .from(address)
    .where(and(eq(address.workspaceId, workspaceId), inArray(address.id, unique)));
  return new Map(rows.map((r) => [r.id, r.email]));
}

async function resolveUserNames(env: Env, userIds: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = await securityDb(env)
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .where(inArray(user.id, unique));
  return new Map(rows.map((r) => [r.id, r.name || r.email]));
}

export async function listThreads(
  env: Env,
  p: Principal,
  q: ThreadQuery,
): Promise<{
  rows: ThreadSummaryView[];
  nextCursor: string | null;
  unreadCount: number;
  restricted: boolean;
  loadedAt: number;
  campaigns: SentCampaignView[];
}> {
  requireMailboxRead(p);
  if (q.cursor !== undefined && !decodeCursor(q.cursor)) throw new RelayError("invalid cursor");
  const access = await messageAccess(env, p);
  // The Campaigns tab lists campaign emails only; there are no conversations to read for it.
  const found = q.tab === "campaigns" ? null : await clientFor(env, p.workspaceId).listThreads(p.workspaceId, p.userId, q, access);
  const rows = found?.rows ?? [];
  const nextCursor = found?.nextCursor ?? null;
  const unreadCount = found?.unreadCount ?? 0;
  const addresses = await resolveAddressEmails(
    env,
    p.workspaceId,
    rows.flatMap((r) => (r.mailboxAddressId ? [r.mailboxAddressId] : [])),
  );
  const views: ThreadSummaryView[] = rows.map((r) => {
    const counterpartEmail = r.cpDirection === "in" ? r.cpFromEmail : r.cpToEmail;
    const counterpartName = r.cpDirection === "in" ? r.cpFromName : null;
    const lastIsMine = r.lastDirection === "out" && r.lastWrittenBy !== null && r.lastWrittenBy === p.userId;
    return {
      threadId: r.threadId,
      appId: r.appId,
      subject: r.subject,
      counterpartName,
      counterpartEmail,
      mailboxEmail: r.mailboxAddressId ? (addresses.get(r.mailboxAddressId) ?? null) : null,
      lastDirection: r.lastDirection,
      lastIsMine,
      snippet: snippetFromText(r.lastText, r.subject || ""),
      lastAt: r.lastAt,
      unread: r.unread,
      messageCount: r.messageCount,
    };
  });
  // Campaign mail has no thread, so Sent lists each sent campaign as one entry on the first page.
  const showCampaigns = (q.tab === "sent" || q.tab === "campaigns") && q.cursor === undefined && allows(p.grants ?? [], { campaign: ["read"] });
  let sentCampaigns: (SentCampaignView & { fromEmail: string | null })[] = showCampaigns
    ? await clientFor(env, p.workspaceId).listSentCampaigns(p.workspaceId, q.appId)
    : [];
  // A mailbox's Sent holds only what went out from its address; a campaign with no sender of its own belongs to no single mailbox.
  if (q.addressId && sentCampaigns.length > 0) {
    const mailbox = (await resolveAddressEmails(env, p.workspaceId, [q.addressId])).get(q.addressId)?.toLowerCase();
    sentCampaigns = sentCampaigns.filter((c) => mailbox !== undefined && c.fromEmail?.toLowerCase() === mailbox);
  }
  return {
    rows: views,
    nextCursor,
    unreadCount,
    restricted: Array.isArray(access.inbound),
    loadedAt: Date.now(),
    campaigns: sentCampaigns.map(({ fromEmail: _from, ...c }) => c),
  };
}

// The mailboxes this reader may open: inbox kinds the role grants, not closed.
async function readableMailboxes(env: Env, p: Principal, access: Awaited<ReturnType<typeof messageAccess>>, appId?: string) {
  const rows = await coreDb(env)
    .select({ id: address.id, email: address.email, appId: address.appId, canSend: address.canSend })
    .from(address)
    .where(
      and(
        eq(address.workspaceId, p.workspaceId),
        inArray(address.kind, ["inbox", "both", "personal"]),
        isNull(address.closedAt),
        appId ? eq(address.appId, appId) : undefined,
      ),
    )
    .orderBy(asc(address.email));
  const allowed = new Set(Array.isArray(access.inbound) ? access.inbound : []);
  const except = new Set(access.exceptInbound ?? []);
  return rows.filter((r) => (access.inbound === "all" ? !except.has(r.id) : allowed.has(r.id)));
}
export async function mailRail(env: Env, p: Principal, q: { appId?: string } = {}): Promise<MailRailView> {
  requireMailboxRead(p);
  const access = await messageAccess(env, p);
  const readable = await readableMailboxes(env, p, access, q.appId);
  const counts = await clientFor(env, p.workspaceId).unreadByAddress(
    p.workspaceId,
    p.userId,
    readable.map((r) => r.id),
    access,
    q.appId,
  );
  return { mailboxes: readable.map((r) => ({ id: r.id, email: r.email, unread: counts.byAddress[r.id] ?? 0 })), unread: counts.total };
}
export async function getThread(
  env: Env,
  p: Principal,
  threadId: string,
  opts: { markRead?: boolean } = {},
): Promise<ThreadDetailView & { loadedAt: number }> {
  requireMailboxRead(p);
  const access = await messageAccess(env, p);
  const detail = await clientFor(env, p.workspaceId).getThreadDetail(
    p.workspaceId,
    threadId,
    p.userId,
    access,
    opts,
  );
  if (!detail) throw new RelayError("not found");

  const [reply, addresses, names] = await Promise.all([
    replyState(env, p, threadId, access),
    resolveAddressEmails(env, p.workspaceId, detail.mailboxAddressIds),
    resolveUserNames(
      env,
      detail.messages.flatMap((m) => (m.writtenBy ? [m.writtenBy] : [])),
    ),
  ]);

  const messages: ThreadMessageView[] = detail.messages.map((m) => {
    const safe = m.html === null ? null : sanitizeEmailHtml(m.html, { remoteImages: "block" });
    const blockedRemote = (safe?.blockedRemote ?? 0) + (m.html !== null ? heldCidImages(m.html, m.attachments) : 0);
    return {
      id: m.id,
      direction: m.direction,
      fromEmail: m.fromEmail,
      fromName: m.fromName,
      toEmail: m.toEmail,
      subject: m.subject,
      text: m.text?.trimEnd() ?? null,
      htmlSafe: safe?.html ?? null,
      blockedRemote,
      writtenBy: m.writtenBy,
      writtenByName: m.writtenBy ? (names.get(m.writtenBy) ?? null) : null,
      deliveryStatus: m.deliveryStatus,
      createdAt: m.createdAt,
      attachments: m.attachments,
    };
  });

  return {
    threadId: detail.threadId,
    appId: detail.appId,
    subject: detail.subject,
    counterpartName: detail.counterpartName,
    counterpartEmail: detail.counterpartEmail,
    mailboxEmails: detail.mailboxAddressIds.flatMap((id) => {
      const email = addresses.get(id);
      return email ? [email] : [];
    }),
    latestMessageId: detail.latestMessageId,
    messages,
    reply,
    loadedAt: Date.now(),
  };
}

export async function markThreadRead(env: Env, p: Principal, threadId: string, read = true): Promise<void> {
  requireMailboxRead(p);
  if (!p.userId) return;
  const access = await messageAccess(env, p);
  const client = clientFor(env, p.workspaceId);
  const ok = read ? await client.markThreadRead(p.workspaceId, threadId, p.userId, access) : await client.markThreadUnread(p.workspaceId, threadId, p.userId, access);
  if (!ok) throw new RelayError("not found");
}

// The browser sends only which conversation and what to say. The mailbox, recipient, subject and threading headers come from the received message.
export async function replyToThread(env: Env, p: Principal, input: { threadId: string; text: string; html?: string; attachments?: z.input<typeof attachmentsSchema>; idempotencyKey: string }) {
  requireMailboxSend(p);
  if (!p.userId) throw new RelayError("forbidden");
  const access = await messageAccess(env, p);
  const client = clientFor(env, p.workspaceId);
  const ctx = await client.replyContext(p.workspaceId, input.threadId, access);
  if (!ctx) throw new RelayError("not found");
  const [box] = await coreDb(env)
    .select({ email: address.email, canSend: address.canSend })
    .from(address)
    .where(and(eq(address.id, ctx.addressId), eq(address.workspaceId, p.workspaceId)));
  if (!box) throw new RelayError("not found");
  if (!box.canSend) throw new RelayError("mailbox cannot send");
  const text = input.text.trim();
  // The editor sends formatted HTML; it is cleaned the way mail we show is, so nothing that runs script goes to the recipient.
  const html = input.html === undefined ? htmlFromText(text) : sanitizeEmailHtml(input.html, { remoteImages: "allow" }).html;
  if (!text || !htmlToText(html)) throw new RelayError("invalid input");
  const files = attachmentsSchema.safeParse(input.attachments ?? []);
  if (!files.success) throw new RelayError("invalid input");
  const sent = await client.send(
    p.workspaceId,
    { appId: ctx.appId, stream: "transactional", from: box.email, to: ctx.to, subject: ctx.subject, text, html, ...(files.data.length ? { attachments: files.data } : {}), idempotencyKey: input.idempotencyKey },
    { threadId: input.threadId, writtenBy: p.userId, addressId: ctx.addressId, inReplyTo: ctx.inReplyTo, rfcReferences: ctx.references.join(" ") || null },
  );
  return { messageId: sent.messageId, status: sent.status, duplicate: sent.duplicate };
}

// Where a new message can come from: a mailbox the reader may open and that is allowed to send.
export async function composeBoxes(env: Env, p: Principal): Promise<{ id: string; email: string }[]> {
  requireMailboxSend(p);
  const boxes = await readableMailboxes(env, p, await messageAccess(env, p));
  return boxes.filter((b) => b.canSend).map(({ id, email }) => ({ id, email }));
}

// A message that starts a conversation. It goes out the way a reply does, with a new thread, so it lands in Sent and replies join it.
export async function composeMessage(
  env: Env,
  p: Principal,
  input: { addressId: string; to: string; subject: string; text: string; html?: string; idempotencyKey: string },
) {
  requireMailboxSend(p);
  if (!p.userId) throw new RelayError("forbidden");
  const box = (await readableMailboxes(env, p, await messageAccess(env, p))).find((b) => b.id === input.addressId);
  if (!box) throw new RelayError("not found");
  if (!box.canSend) throw new RelayError("mailbox cannot send");
  const text = input.text.trim();
  const html = input.html === undefined ? htmlFromText(text) : sanitizeEmailHtml(input.html, { remoteImages: "allow" }).html;
  if (!text || !htmlToText(html)) throw new RelayError("invalid input");
  const threadId = newId("thr");
  const sent = await clientFor(env, p.workspaceId).send(
    p.workspaceId,
    { appId: box.appId, stream: "transactional", from: box.email, to: input.to, subject: input.subject.trim(), text, html, idempotencyKey: input.idempotencyKey },
    { threadId, writtenBy: p.userId, addressId: box.id, inReplyTo: null, rfcReferences: null },
  );
  return { threadId, messageId: sent.messageId, status: sent.status, duplicate: sent.duplicate };
}
