import { sanitizeEmailHtml } from "@relay/email/sanitize";
import { and, eq, inArray } from "drizzle-orm";
import { decodeCursor } from "../core/cursor";
import { coreDb } from "../db/core/client";
import { address } from "../db/core/schema";
import { securityDb } from "../db/security/client";
import { user } from "../db/security/schema";
import { clientFor } from "../do/client";
import type { ThreadQuery } from "../do/console-reads";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { snippetFromText } from "../shared/mail-display";
import { allows } from "../shared/permissions";
import type { ThreadDetailView, ThreadMessageView, ThreadSummaryView } from "../shared/views";
import { heldCidImages, messageAccess } from "./inbox";
import type { Principal } from "./principal";

function requireMailboxRead(p: Principal) {
  if (!allows(p.grants ?? [], { mailbox: ["read"] })) throw new RelayError("forbidden");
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
}> {
  requireMailboxRead(p);
  if (q.cursor !== undefined && !decodeCursor(q.cursor)) throw new RelayError("invalid cursor");
  const access = await messageAccess(env, p);
  const { rows, nextCursor, unreadCount } = await clientFor(env, p.workspaceId).listThreads(
    p.workspaceId,
    p.userId,
    q,
    access,
  );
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
  return {
    rows: views,
    nextCursor,
    unreadCount,
    restricted: Array.isArray(access.inbound),
    loadedAt: Date.now(),
  };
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

  const [addresses, names] = await Promise.all([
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
    loadedAt: Date.now(),
  };
}

export async function markThreadRead(env: Env, p: Principal, threadId: string): Promise<void> {
  requireMailboxRead(p);
  if (!p.userId) return;
  const access = await messageAccess(env, p);
  const ok = await clientFor(env, p.workspaceId).markThreadRead(p.workspaceId, threadId, p.userId, access);
  if (!ok) throw new RelayError("not found");
}
