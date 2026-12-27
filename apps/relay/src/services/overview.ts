import { and, asc, count, eq, gte, lt, ne } from "drizzle-orm";
import { latestStorage } from "../core/storage";
import { utcDay } from "../core/usage";
import { getWorkspaceProfile } from "../core/workspace-profile";
import { coreDb } from "../db/core/client";
import { address, sendingDomain, usageDaily } from "../db/core/schema";
import { securityDb } from "../db/security/client";
import { invitation, member } from "../db/security/schema";
import type { Env } from "../env";
import { allows, type Grants } from "../shared/permissions";
import { listFailures } from "./failures";
import { mailRail } from "./mail";
import type { Principal } from "./principal";
import { sendingHealth, type SendingHealth } from "./sending-health";

export type Usage = {
  month: string;
  quota: number;
  sent: number;
  delivered: number;
  bounced: number;
  inbound: number;
  storedBytes: number | null;
  days: { day: string; sent: number; inbound: number }[];
};

// One card per thing the viewer may act on. A card the role cannot use is null, so each role gets its own dashboard.
export type Overview = {
  usage: Usage | null;
  mail: { unread: number; mailboxes: number; canSend: boolean } | null;
  attention: { unverifiedDomains: number; expiredInvites: number; failedInbound: number; failedInboundMore: boolean } | null;
  people: { members: number; pendingInvites: number; personalMailboxes: number } | null;
  health: SendingHealth | null;
};

export async function getOverview(env: Env, p: Principal, now = Date.now()): Promise<Overview> {
  const grants = p.grants ?? [];
  const [usage, mail, attention, people, health] =await Promise.all([
    allows(grants, { workspace: ["usage"] }) ? getUsage(env, p, now) : null,
    allows(grants, { mailbox: ["read"] }) ? mailCard(env, p, allows(grants, { mailbox: ["send"] })) : null,
    allows(grants, { sending: ["write"] }) || allows(grants, { member: ["create"] }) || allows(grants, { mailbox: ["read"] }) ? attentionCard(env, p, grants) : null,
    allows(grants, { member: ["update"] }) ? peopleCard(env, p) : null,
    allows(grants, { campaign: ["read"] }) ? sendingHealth(env, p) : null,
  ]);
  return { usage, mail, attention, people, health };
}

async function mailCard(env: Env, p: Principal, canSend: boolean) {
  const rail = await mailRail(env, p);
  return { unread: rail.unread, mailboxes: rail.mailboxes.length, canSend };
}

async function attentionCard(env: Env, p: Principal, grants: Grants) {
  const [domains, invites, failures] = await Promise.all([
    allows(grants, { sending: ["write"] })
      ? coreDb(env)
          .select({ n: count() })
          .from(sendingDomain)
          .where(and(eq(sendingDomain.workspaceId, p.workspaceId), ne(sendingDomain.status, "verified")))
      : [{ n: 0 }],
    allows(grants, { member: ["create"] })
      ? securityDb(env)
          .select({ n: count() })
          .from(invitation)
          .where(and(eq(invitation.organizationId, p.workspaceId), eq(invitation.status, "pending"), lt(invitation.expiresAt, new Date())))
      : [{ n: 0 }],
    // Mail that reached Relay but could not be filed; the list is paged, so a full page reads as "N or more".
    allows(grants, { mailbox: ["read"] }) ? listFailures(env, p) : { rows: [], nextCursor: null },
  ]);
  return { unverifiedDomains: domains[0].n, expiredInvites: invites[0].n, failedInbound: failures.rows.length, failedInboundMore: failures.nextCursor !== null };
}

async function peopleCard(env: Env, p: Principal) {
  const [members, invites, boxes] = await Promise.all([
    securityDb(env).select({ n: count() }).from(member).where(eq(member.organizationId, p.workspaceId)),
    securityDb(env)
      .select({ n: count() })
      .from(invitation)
      .where(and(eq(invitation.organizationId, p.workspaceId), eq(invitation.status, "pending"), gte(invitation.expiresAt, new Date()))),
    coreDb(env)
      .select({ n: count() })
      .from(address)
      .where(and(eq(address.workspaceId, p.workspaceId), eq(address.kind, "personal"))),
  ]);
  return { members: members[0].n, pendingInvites: invites[0].n, personalMailboxes: boxes[0].n };
}

// quota 0 means unlimited.
async function getUsage(env: Env, p: Principal, now: number): Promise<Usage> {
  const d = new Date(now);
  const monthStart = utcDay(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const nextMonthStart = utcDay(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  const [rows, profile, storedBytes] = await Promise.all([
    coreDb(env)
      .select({
        day: usageDaily.day,
        sent: usageDaily.sent,
        delivered: usageDaily.delivered,
        bounced: usageDaily.bounced,
        inbound: usageDaily.inbound,
      })
      .from(usageDaily)
      .where(
        and(
          eq(usageDaily.workspaceId, p.workspaceId),
          gte(usageDaily.day, monthStart),
          lt(usageDaily.day, nextMonthStart),
        ),
      )
      .orderBy(asc(usageDaily.day)),
    getWorkspaceProfile(env, p.workspaceId),
    latestStorage(env, p.workspaceId),
  ]);

  const total = { sent: 0, delivered: 0, bounced: 0, inbound: 0 };
  for (const r of rows) {
    total.sent += r.sent;
    total.delivered += r.delivered;
    total.bounced += r.bounced;
    total.inbound += r.inbound;
  }
  return {
    month: monthStart.slice(0, 7),
    quota: profile.monthlyMessageQuota,
    storedBytes,
    ...total,
    days: rows.map((r) => ({ day: r.day, sent: r.sent, inbound: r.inbound })),
  };
}
