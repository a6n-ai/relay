import { toBase64 } from "../core/crypto";
import { and, eq, inArray, or } from "drizzle-orm";
import { ownedBy } from "../core/r2-keys";
import { sanitizeEmailHtml } from "@relay/email/sanitize";
import { clientFor } from "../do/client";
import { downloadResponse, PREVIEW_HEAD_BYTES, previewResponse, previewType } from "../core/download";
import type { AttachmentView } from "../do/types";
import { type MessageAccess, type MessageDetail, type MessageQuery } from "../do/console-reads";
import { decodeCursor } from "../core/cursor";
import { coreDb } from "../db/core/client";
import { address } from "../db/core/schema";
import { getWorkspaceProfile } from "../core/workspace-profile";
import { securityDb } from "../db/security/client";
import { addressGrant, member, team, teamMember } from "../db/security/schema";
import type { Env } from "../env";
import { allows } from "../shared/permissions";
import type { Principal } from "./principal";
import { codeOf, RelayError } from "../shared/errors";
import { type MessageStatus } from "../shared/mail";

type ConsoleMessage = Omit<
  MessageDetail,
  "html" | "htmlKey" | "rawKey" | "claimedUntil" | "idempotencyKey" | "status"
> & {
  status: MessageStatus;
  htmlSafe: string | null;
  blockedRemote: number;
  hasRaw: boolean;
};

export async function messageAccess(env: Env, p: Principal): Promise<MessageAccess> {
  const out = allows(p.grants ?? [], { log: ["read"] });
  if (allows(p.grants ?? [], { mailbox: ["manage"] })) {
    if ((await getWorkspaceProfile(env, p.workspaceId)).adminsReadPersonal) return { out, inbound: "all" };
    const others = await coreDb(env)
      .select({ id: address.id, owner: address.ownerUserId })
      .from(address)
      .where(and(eq(address.workspaceId, p.workspaceId), eq(address.kind, "personal")));
    return { out, inbound: "all", exceptInbound: others.filter((a) => a.owner !== p.userId).map((a) => a.id) };
  }
  if (!allows(p.grants ?? [], { mailbox: ["read"] })) return { out, inbound: [] };
  return { out, inbound: await grantedAddressIds(env, p) };
}

// Plain queries, no subquery: the member row, then the user's teams in this workspace, then the grants that name either.
export async function grantedAddressIds(env: Env, p: Principal): Promise<string[]> {
  if (!p.userId) return [];
  const db = securityDb(env);
  const [self] = await db
    .select({ id: member.id })
    .from(member)
    .where(and(eq(member.organizationId, p.workspaceId), eq(member.userId, p.userId)));
  const teams = await db
    .select({ id: teamMember.teamId })
    .from(teamMember)
    .innerJoin(team, eq(team.id, teamMember.teamId))
    .where(and(eq(teamMember.userId, p.userId), eq(team.organizationId, p.workspaceId)));
  const own = p.userId
    ? await coreDb(env)
        .select({ id: address.id })
        .from(address)
        .where(and(eq(address.workspaceId, p.workspaceId), eq(address.kind, "personal"), eq(address.ownerUserId, p.userId)))
    : [];
  // Without a grantee, the workspace filter alone would match every grant in it.
  if (!self && teams.length === 0) return own.map((a) => a.id);
  const grantee = or(
    self ? eq(addressGrant.memberId, self.id) : undefined,
    teams.length > 0 ? inArray(addressGrant.teamId, teams.map((t) => t.id)) : undefined,
  );
  const rows = await db
    .select({ addressId: addressGrant.addressId })
    .from(addressGrant)
    .where(and(eq(addressGrant.workspaceId, p.workspaceId), grantee));
  return [...new Set([...rows.map((r) => r.addressId), ...own.map((a) => a.id)])];
}

export async function listMessages(env: Env, p: Principal, q: MessageQuery) {
  const access = await messageAccess(env, p);
  const inboundAllowed = allows(p.grants ?? [], { mailbox: ["read"] });
  if (q.direction === "out" ? !access.out : !inboundAllowed) throw new RelayError("forbidden");
  if (q.cursor !== undefined && !decodeCursor(q.cursor)) throw new RelayError("invalid cursor");
  const { rows, nextCursor } = await clientFor(env, p.workspaceId).listMessages(
    p.workspaceId,
    { ...q, email: q.email?.trim().toLowerCase() || undefined },
    access,
  );
  return { rows, nextCursor, restricted: Array.isArray(access.inbound) };
}

export async function listBounces(env: Env, p: Principal, q: { domain?: string; cursor?: string }) {
  const access = await messageAccess(env, p);
  if (!access.out) throw new RelayError("forbidden");
  if (q.cursor !== undefined && !decodeCursor(q.cursor)) throw new RelayError("invalid cursor");
  const { rows, nextCursor, domains } = await clientFor(env, p.workspaceId).listBounces(p.workspaceId, { domain: q.domain?.toLowerCase(), cursor: q.cursor }, access);
  return { rows, nextCursor, domains };
}

// A letter the reader may not see is a 404, the same as one that does not exist.
export async function getMessage(
  env: Env,
  p: Principal,
  id: string,
  opts: { images: boolean },
): Promise<ConsoleMessage> {
  const access = await messageAccess(env, p);
  const view = await clientFor(env, p.workspaceId).getMessageDetail(p.workspaceId, id, access);
  if (!view) throw new RelayError("not found");
  const { html, htmlKey, rawKey, claimedUntil, idempotencyKey, ...rest } = view;
  const inlined = html === null || !opts.images ? html : await inlineCidImages(env, p, access, rest.id, html, rest.attachments);
  const safe = inlined === null ? null : sanitizeEmailHtml(inlined, { remoteImages: opts.images ? "allow" : "block" });
  return {
    ...rest,
    status: rest.status as MessageStatus,
    htmlSafe: safe?.html ?? null,
    blockedRemote: (safe?.blockedRemote ?? 0) + (html !== null && !opts.images ? heldCidImages(html, rest.attachments) : 0),
    hasRaw: rawKey !== null,
  };
}

const CID_SRC = /(\ssrc\s*=\s*)(["'])cid:([^"']*)\2/gi;
const INLINE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const INLINE_MAX_BYTES = 512 * 1024;
const INLINE_BUDGET_BYTES = 2 * 1024 * 1024;

// Block mode drops cid: srcs silently, so count the ones show-images would inline; otherwise a letter with only inline images has no button.
export function heldCidImages(html: string, attachments: AttachmentView[]): number {
  const inlineable = new Set(
    attachments.flatMap((a) =>
      a.contentId && INLINE_TYPES.has(a.contentType) && a.sizeBytes <= INLINE_MAX_BYTES ? [a.contentId.replace(/^<|>$/g, "").trim()] : [],
    ),
  );
  return [...html.matchAll(CID_SRC)].filter((m) => inlineable.has(m[3].trim())).length;
}

// Show-images only. Inline images are written in as data: URIs from this letter's own attachments so the frame
// never needs to fetch attachments with session cookies. Any other cid: src is left for the sanitiser to drop.
async function inlineCidImages(
  env: Env,
  p: Principal,
  access: MessageAccess,
  messageId: string,
  html: string,
  attachments: AttachmentView[],
): Promise<string> {
  const byCid = new Map(attachments.flatMap((a) => (a.contentId ? [[a.contentId.replace(/^<|>$/g, "").trim(), a] as const] : [])));
  const images = new Map<string, { uri: string; size: number }>();
  // The budget also caps what is fetched, so a letter full of images never reads more than INLINE_BUDGET_BYTES.
  let fetched = 0;
  for (const cid of new Set([...html.matchAll(CID_SRC)].map((m) => m[3].trim()))) {
    const att = byCid.get(cid);
    if (!att || !INLINE_TYPES.has(att.contentType)) continue;
    if (att.sizeBytes > INLINE_MAX_BYTES || fetched + att.sizeBytes > INLINE_BUDGET_BYTES) continue;
    const file = await clientFor(env, p.workspaceId)
      .getMessageFile(p.workspaceId, messageId, att.id, access)
      .catch((err: unknown) => {
        if (codeOf(err) === "not found") return null;
        throw err;
      });
    if (!file || !("key" in file) || !ownedBy(p.workspaceId, file.key)) continue;
    const object = await env.MAIL.get(file.key);
    if (!object) continue;
    if (object.size > INLINE_MAX_BYTES || fetched + object.size > INLINE_BUDGET_BYTES) {
      await object.body.cancel();
      continue;
    }
    const bytes = new Uint8Array(await object.arrayBuffer());
    fetched += bytes.byteLength;
    images.set(cid, { uri: `data:${att.contentType};base64,${toBase64(bytes)}`, size: bytes.byteLength });
  }
  let total = 0;
  return html.replace(CID_SRC, (whole, lead: string, quote: string, cid: string) => {
    const img = images.get(cid.trim());
    if (!img || total + img.size > INLINE_BUDGET_BYTES) return whole;
    total += img.size;
    return `${lead}${quote}${img.uri}${quote}`;
  });
}


// view=1 previews only what the first bytes prove is safe to show; anything else falls through to the download.
export async function messageFile(
  env: Env,
  p: Principal,
  id: string,
  part: string,
  view = false,
): Promise<Response> {
  const access = await messageAccess(env, p);
  const file = await clientFor(env, p.workspaceId).getMessageFile(p.workspaceId, id, part, access);
  if ("body" in file) {
    const bytes = new TextEncoder().encode(file.body);
    return downloadResponse(new Blob([bytes]).stream(), bytes.byteLength, file.name);
  }
  if (!ownedBy(p.workspaceId, file.key)) throw new RelayError("not found");
  if (view && file.contentType !== null) {
    // A zero-byte object makes R2 reject the range read; that falls through to the download like any non-preview.
    const head = await env.MAIL.get(file.key, { range: { offset: 0, length: PREVIEW_HEAD_BYTES } }).catch(() => null);
    const type = head && head.size > 0 ? previewType(new Uint8Array(await head.arrayBuffer()), file.contentType) : null;
    if (type) {
      const preview = await env.MAIL.get(file.key);
      if (!preview) throw new RelayError("not found");
      return previewResponse(preview.body, preview.size, file.name, type);
    }
  }
  const object = await env.MAIL.get(file.key);
  if (!object) throw new RelayError("not found");
  return downloadResponse(object.body, object.size, file.name);
}
