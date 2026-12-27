import { eq, inArray } from "drizzle-orm";
import { loadGrants } from "../auth/role-grants";
import type { WhatsAppDraft } from "../core/whatsapp/meta";
import { coreDb } from "../db/core/client";
import { whatsappNumber } from "../db/core/schema";
import { securityDb } from "../db/security/client";
import { member, numberGrant, teamMember, user } from "../db/security/schema";
import { clientFor } from "../do/client";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { allows, type Permission } from "../shared/permissions";
import type { WhatsAppTab } from "../shared/whatsapp";
import { audit, type Principal } from "./principal";
import { uploadWhatsAppFile } from "./whatsapp-media";
import { whatsappAccess } from "./whatsapp-numbers";

type Person = { id: string; name: string };
type Number = { id: string; phone: string; appId: string; accountId: string; active: boolean };

function requireUser(p: Principal, action: "read" | "send"): string {
  if (!p.userId || !allows(p.grants ?? [], { whatsapp: [action] } as Permission)) throw new RelayError("forbidden");
  return p.userId;
}

export async function visibleNumbers(env: Env, p: Principal): Promise<Number[]> {
  const access = await whatsappAccess(env, p);
  const rows = await coreDb(env).select().from(whatsappNumber).where(eq(whatsappNumber.workspaceId, p.workspaceId)).orderBy(whatsappNumber.phone);
  return rows
    .filter((n) => access === "all" || access.includes(n.id))
    .map((n) => ({ id: n.id, phone: n.phone, appId: n.appId, accountId: n.accountId, active: n.status === "active" }));
}

// Everyone who can open the number's conversations, by the same rule as whatsappAccess.
async function peopleOn(env: Env, workspaceId: string, numberIds: string[]): Promise<Map<string, Person[]>> {
  const db = securityDb(env);
  const [members, grants] = await Promise.all([
    db.select({ memberId: member.id, id: user.id, name: user.name, email: user.email, role: member.role }).from(member)
      .innerJoin(user, eq(user.id, member.userId)).where(eq(member.organizationId, workspaceId)),
    db.select().from(numberGrant).where(eq(numberGrant.workspaceId, workspaceId)),
  ]);
  const teamIds = [...new Set(grants.flatMap((g) => g.teamId ?? []))];
  const inTeams = teamIds.length > 0 ? await db.select().from(teamMember).where(inArray(teamMember.teamId, teamIds)) : [];
  const roles = new Map(await Promise.all([...new Set(members.map((m) => m.role))].map(async (r) => [r, await loadGrants(env, workspaceId, r)] as const)));
  return new Map(
    numberIds.map((numberId) => {
      const own = grants.filter((g) => g.numberId === numberId);
      const people = members.filter((m) => {
        const held = roles.get(m.role) ?? [];
        if (allows(held, { whatsapp: ["manage"] })) return true;
        if (!allows(held, { whatsapp: ["read"] })) return false;
        return own.some((g) => g.memberId === m.memberId || inTeams.some((t) => t.teamId === g.teamId && t.userId === m.id));
      });
      return [numberId, people.map((m) => ({ id: m.id, name: m.name || m.email }))];
    }),
  );
}

export async function listWhatsAppConversations(env: Env, p: Principal, q: { tab: WhatsAppTab; numberId?: string; cursor?: string }) {
  const userId = requireUser(p, "read");
  const numbers = await visibleNumbers(env, p);
  if (q.numberId && !numbers.some((n) => n.id === q.numberId)) throw new RelayError("not found");
  const shown = numbers.map(({ id, phone, active, accountId }) => ({ id, phone, active, accountId }));
  const loadedAt = Date.now();
  if (numbers.length === 0) return { rows: [], nextCursor: null, counts: { unread: 0, mine: 0 }, numbers: shown, loadedAt };
  const numberIds = q.numberId ? [q.numberId] : numbers.map((n) => n.id);
  const { rows, nextCursor, counts } = await clientFor(env, p.workspaceId).listWhatsApp(p.workspaceId, { numberIds, tab: q.tab, userId, cursor: q.cursor });
  const people = rows.some((r) => r.assigneeId) ? await peopleOn(env, p.workspaceId, numberIds) : new Map<string, Person[]>();
  return {
    rows: rows.map(({ assigneeId, ...r }) => ({ ...r, assignee: people.get(r.numberId)?.find((x) => x.id === assigneeId) ?? null })),
    nextCursor,
    counts,
    numbers: shown,
    loadedAt,
  };
}

// The one way to a conversation: a number this person cannot see looks the same as no conversation.
async function open(env: Env, p: Principal, conversationId: string, action: "read" | "send") {
  const userId = requireUser(p, action);
  const stub = clientFor(env, p.workspaceId);
  const [numbers, found] = await Promise.all([visibleNumbers(env, p), stub.findWhatsApp(p.workspaceId, conversationId)]);
  const number = found && numbers.find((n) => n.id === found.numberId);
  if (!found || !number) throw new RelayError("not found");
  return { userId, stub, found, number };
}

export async function getWhatsAppConversation(env: Env, p: Principal, conversationId: string) {
  const { stub, number } = await open(env, p, conversationId, "read");
  const [row, audience] = await Promise.all([stub.readWhatsApp(p.workspaceId, conversationId), peopleOn(env, p.workspaceId, [number.id])]);
  if (!row) throw new RelayError("not found");
  const people = audience.get(number.id) ?? [];
  const writers = [...new Set(row.items.flatMap((i) => i.byId ?? []))];
  // Someone who has since lost access still wrote what they wrote.
  const names = new Map(
    writers.length > 0
      ? (await securityDb(env).select({ id: user.id, name: user.name, email: user.email }).from(user).where(inArray(user.id, writers.slice(0, 90)))).map((u) => [u.id, u.name || u.email])
      : [],
  );
  // Named one by one: an answer from the Durable Object carries a disposer, which cannot go to the browser.
  const { assigneeId, items, id, status, customer, readTo, replyUntil, more } = row;
  return {
    id,
    status,
    customer,
    readTo,
    replyUntil,
    more,
    blocked: row.blocked,
    number: { id: number.id, accountId: number.accountId, phone: number.phone, active: number.active },
    assignee: people.find((x) => x.id === assigneeId) ?? null,
    people,
    items: items.map(({ byId, ...i }) => ({ ...i, by: byId ? { id: byId, name: names.get(byId) ?? "Former member" } : null })),
    loadedAt: Date.now(),
  };
}

export type WhatsAppReply = { conversationId: string; idempotencyKey: string; replyTo?: string; content: WhatsAppDraft };

export async function replyWhatsApp(env: Env, p: Principal, input: WhatsAppReply) {
  const { userId, stub, found, number } = await open(env, p, input.conversationId, "send");
  if (!number.active) throw new RelayError("whatsapp_number_not_found");
  const { phone } = found.customer;
  const { messageId, duplicate } = await stub.sendWhatsApp(p.workspaceId, {
    appId: number.appId,
    accountId: number.accountId,
    numberId: number.id,
    ...(phone ? { to: phone } : { recipient: found.bsuid! }),
    content: input.content,
    replyTo: input.replyTo,
    // Kept apart from the app's own keys, and from another person's.
    idempotencyKey: `inbox:${userId}:${input.idempotencyKey}`,
    sentBy: userId,
  });
  return { messageId, duplicate };
}

async function numberToStartFrom(env: Env, p: Principal, numberId: string) {
  const userId = requireUser(p, "send");
  const number = (await visibleNumbers(env, p)).find((n) => n.id === numberId);
  if (!number) throw new RelayError("not found");
  if (!number.active) throw new RelayError("whatsapp_number_not_found");
  return { userId, number };
}

export async function findWhatsAppPeople(env: Env, p: Principal, q: string) {
  requireUser(p, "send");
  if (!allows(p.grants ?? [], { segment: ["read"] })) throw new RelayError("forbidden");
  // Contacts are the whole workspace's, so they open only to someone who has a number to write from.
  if ((await visibleNumbers(env, p)).length === 0) return [];
  const people = await clientFor(env, p.workspaceId).findWhatsAppPeople(p.workspaceId, q);
  // Copied: an answer from the Durable Object carries a disposer, which cannot go to the browser.
  return people.map(({ id, name, phone, stopped }) => ({ id, name, phone, stopped }));
}

export type WhatsAppNewChat = { numberId: string; to: string; idempotencyKey: string; content: Extract<WhatsAppDraft, { type: "template" }> };

export async function startWhatsAppChat(env: Env, p: Principal, input: WhatsAppNewChat): Promise<{ conversationId: string }> {
  const { userId, number } = await numberToStartFrom(env, p, input.numberId);
  const { conversationId } = await clientFor(env, p.workspaceId).sendWhatsApp(p.workspaceId, {
    appId: number.appId,
    accountId: number.accountId,
    numberId: number.id,
    to: input.to,
    content: input.content,
    idempotencyKey: `inbox:${userId}:${input.idempotencyKey}`,
    sentBy: userId,
    opens: true,
  });
  return { conversationId };
}

export async function uploadWhatsAppChatFile(env: Env, p: Principal, numberId: string, request: Request) {
  const { number } = await numberToStartFrom(env, p, numberId);
  return uploadWhatsAppFile(env, { workspaceId: p.workspaceId, appId: number.appId }, request);
}

export async function uploadWhatsAppReplyFile(env: Env, p: Principal, conversationId: string, request: Request) {
  const { number } = await open(env, p, conversationId, "send");
  return uploadWhatsAppFile(env, { workspaceId: p.workspaceId, appId: number.appId }, request);
}

export async function addWhatsAppNote(env: Env, p: Principal, conversationId: string, body: string): Promise<{ id: string }> {
  const { userId, stub } = await open(env, p, conversationId, "send");
  return { id: await stub.noteWhatsApp(p.workspaceId, conversationId, userId, body) };
}

export async function markWhatsAppRead(env: Env, p: Principal, conversationId: string, readTo: number | null): Promise<void> {
  const { userId, stub } = await open(env, p, conversationId, "read");
  await stub.markWhatsAppRead(p.workspaceId, conversationId, userId, readTo === null ? null : Math.min(readTo, Date.now()));
}

export async function setWhatsAppStatus(env: Env, p: Principal, conversationId: string, status: "open" | "solved"): Promise<void> {
  const { stub } = await open(env, p, conversationId, "send");
  await stub.updateWhatsApp(p.workspaceId, conversationId, { status });
}

export async function setWhatsAppBlocked(env: Env, p: Principal, conversationId: string, blocked: boolean): Promise<void> {
  const { stub } = await open(env, p, conversationId, "send");
  await stub.setWhatsAppBlocked(p.workspaceId, conversationId, blocked);
  await audit(env, p, blocked ? "whatsapp_customer.block" : "whatsapp_customer.unblock", conversationId);
}

export async function assignWhatsApp(env: Env, p: Principal, conversationId: string, assigneeId: string | null): Promise<void> {
  const { stub, number } = await open(env, p, conversationId, "send");
  if (assigneeId) {
    const people = (await peopleOn(env, p.workspaceId, [number.id])).get(number.id) ?? [];
    if (!people.some((x) => x.id === assigneeId)) throw new RelayError("whatsapp_assignee_no_access");
  }
  await stub.updateWhatsApp(p.workspaceId, conversationId, { assigneeId });
}
