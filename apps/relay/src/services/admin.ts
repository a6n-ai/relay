import { isSesRegion } from "../shared/regions";
import { and, asc, count, desc, eq, gte, sql } from "drizzle-orm";
import { INBOUND_GRACE_MS } from "../core/addresses";
import { clientFor } from "../do/client";
import { refreshWorkspaceLimits } from "./limits";
import { startTenants } from "./tenants";
import { utcDay } from "../core/usage";
import { SELF_SERVE_QUOTA, updateWorkspaceProfile } from "../core/workspace-profile";
import { coreDb } from "../db/core/client";
import { deadLetter, usageDaily, workspaceProfile } from "../db/core/schema";
import { securityDb } from "../db/security/client";
import { app, member, workspace } from "../db/security/schema";
import type { Env } from "../env";
import { createAuth } from "../auth";
import { writeAudit } from "../auth/audit";
import { storageByWorkspace } from "../core/storage";
import { INVITES_PER_DAY } from "../core/workspace-profile";
import { RelayError } from "../shared/errors";
import { DEFAULT_DAILY_QUOTA, isSuspended, MAX_INVITES_PER_DAY, MAX_MONTHLY_QUOTA, type WorkspaceStatus } from "../shared/limits";


// shortcut: 100M caps a typo, not a plan; no product number yet, so revisit with the first real quota request.

type PlatformAdmin = { userId: string };

// Read from D1 only: the sender snapshot in the DO is not the source for an admin's view.
export async function listWorkspaces(env: Env, now = Date.now()) {
  const d = new Date(now);
  const monthStart = utcDay(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const [rows, members, profiles, usage, storage] = await Promise.all([
    securityDb(env)
      .select({ id: workspace.id, name: workspace.name, slug: workspace.slug, status: workspace.status, suspendedAt: workspace.suspendedAt })
      .from(workspace)
      .orderBy(asc(workspace.createdAt)),
    securityDb(env)
      .select({ workspaceId: member.organizationId, n: count() })
      .from(member)
      .groupBy(member.organizationId),
    coreDb(env)
      .select({
        workspaceId: workspaceProfile.workspaceId,
        quota: workspaceProfile.monthlyMessageQuota,
        dailyQuota: workspaceProfile.dailyMessageQuota,
        selfServe: workspaceProfile.selfServe,
        invitesPerDay: workspaceProfile.invitesPerDay,
        adminsReadPersonal: workspaceProfile.adminsReadPersonal,
        sesRegion: workspaceProfile.defaultSesRegion,
        sesTenants: workspaceProfile.sesTenants,
        sendingPaused: workspaceProfile.sendingPaused,
      })
      .from(workspaceProfile),
    coreDb(env)
      .select({ workspaceId: usageDaily.workspaceId, sent: sql<number>`sum(${usageDaily.sent})` })
      .from(usageDaily)
      .where(gte(usageDaily.day, monthStart))
      .groupBy(usageDaily.workspaceId),
    storageByWorkspace(env, now),
  ]);
  const membersBy = new Map(members.map((m) => [m.workspaceId, m.n]));
  const quotaBy = new Map(profiles.map((p) => [p.workspaceId, p.quota]));
  const dailyBy = new Map(profiles.map((p) => [p.workspaceId, p.dailyQuota]));
  const selfServeBy = new Map(profiles.map((p) => [p.workspaceId, p.selfServe]));
  const invitesBy = new Map(profiles.map((p) => [p.workspaceId, p.invitesPerDay]));
  const personalBy = new Map(profiles.map((p) => [p.workspaceId, p.adminsReadPersonal]));
  const regionBy = new Map(profiles.map((p) => [p.workspaceId, p.sesRegion]));
  const sendingBy = new Map(profiles.map((p) => [p.workspaceId, { paused: p.sendingPaused, tenants: p.sesTenants }]));
  const sentBy = new Map(usage.map((u) => [u.workspaceId, u.sent]));
  return rows.map((ws) => ({
    id: ws.id,
    name: ws.name,
    slug: ws.slug,
    status: ws.status,
    suspendedAt: ws.suspendedAt?.getTime() ?? null,
    inboundUntil: isSuspended(ws.status) && ws.suspendedAt ? ws.suspendedAt.getTime() + INBOUND_GRACE_MS : null,
    // Without a row, show what ensureWorkspaceProfile would enforce (fail closed: self-serve, SELF_SERVE_QUOTA).
    quota: quotaBy.get(ws.id) ?? SELF_SERVE_QUOTA,
    dailyQuota: dailyBy.get(ws.id) ?? DEFAULT_DAILY_QUOTA,
    selfServe: selfServeBy.get(ws.id) ?? true,
    invitesPerDay: invitesBy.get(ws.id) ?? INVITES_PER_DAY,
    adminsReadPersonal: personalBy.get(ws.id) ?? true,
    sesRegion: regionBy.get(ws.id) ?? null,
    sendingPaused: sendingBy.get(ws.id)?.paused ?? false,
    separateReputation: Object.keys(sendingBy.get(ws.id)?.tenants ?? {}).length > 0,
    sentThisMonth: sentBy.get(ws.id) ?? 0,
    storedBytes: storage.get(ws.id)?.stored ?? null,
    storedLastMonth: storage.get(ws.id)?.lastMonth ?? null,
    members: membersBy.get(ws.id) ?? 0,
  }));
}

async function requireWorkspace(env: Env, workspaceId: string): Promise<void> {
  const [ws] = await securityDb(env).select({ id: workspace.id }).from(workspace).where(eq(workspace.id, workspaceId));
  if (!ws) throw new RelayError("not found");
}

export async function setWorkspaceStatus(
  env: Env,
  admin: PlatformAdmin,
  workspaceId: string,
  status: WorkspaceStatus,
): Promise<void> {
  const rows = await securityDb(env)
    .update(workspace)
    // A repeat suspend keeps the first suspended_at so the inbound grace window never extends.
    .set({
      status,
      suspendedAt: isSuspended(status) ? sql`coalesce(${workspace.suspendedAt}, ${Date.now()})` : null,
      updatedAt: new Date(),
    })
    .where(eq(workspace.id, workspaceId))
    .returning({ id: workspace.id });
  if (rows.length === 0) throw new RelayError("not found");
  await writeAudit(env, {
    action: isSuspended(status) ? "workspace.suspend" : "workspace.unsuspend",
    actorUserId: admin.userId,
    workspaceId,
    target: workspaceId,
  });
  await refreshWorkspaceLimits(env, workspaceId);
}

// A super admin opens a workspace only as a member its people can see and remove, never unseen: workspaces hold customers' mail.
export async function joinWorkspace(env: Env, admin: PlatformAdmin, workspaceId: string): Promise<void> {
  await requireWorkspace(env, workspaceId);
  const [joined] = await securityDb(env)
    .select({ id: member.id })
    .from(member)
    .where(and(eq(member.organizationId, workspaceId), eq(member.userId, admin.userId)));
  if (joined) return;
  await createAuth(env).api.addMember({ body: { userId: admin.userId, organizationId: workspaceId, role: "admin" } });
  await writeAudit(env, { action: "workspace.join", actorUserId: admin.userId, workspaceId, target: admin.userId, data: { role: "admin" } });
}

// Null in the profile means the default (INVITES_PER_DAY); this only raises or lowers it for one workspace.
export async function setWorkspaceInviteCap(env: Env, admin: PlatformAdmin, workspaceId: string, cap: number): Promise<void> {
  if (!Number.isInteger(cap) || cap < 1 || cap > MAX_INVITES_PER_DAY) throw new RelayError("invalid input");
  await requireWorkspace(env, workspaceId);
  await updateWorkspaceProfile(env, workspaceId, { invitesPerDay: cap });
  await writeAudit(env, { action: "workspace.invite_cap", actorUserId: admin.userId, workspaceId, target: workspaceId, data: { cap } });
}

export async function setWorkspacePersonalRead(env: Env, admin: PlatformAdmin, workspaceId: string, allowed: boolean): Promise<void> {
  await requireWorkspace(env, workspaceId);
  await updateWorkspaceProfile(env, workspaceId, { adminsReadPersonal: allowed });
  await writeAudit(env, { action: "workspace.personal_read", actorUserId: admin.userId, workspaceId, target: workspaceId, data: { allowed } });
}

// Recomputes the mailbox list rows from stored mail. Run it once per workspace after an update that changes how the list is stored.
export async function rebuildMailList(env: Env, admin: PlatformAdmin, workspaceId: string): Promise<{ conversations: number }> {
  await requireWorkspace(env, workspaceId);
  const conversations = await clientFor(env, workspaceId).rebuildMailSummaries(workspaceId);
  await writeAudit(env, { action: "workspace.mail_list_rebuild", actorUserId: admin.userId, workspaceId, target: workspaceId, data: { conversations } });
  return { conversations };
}
// The region new sending domains in this workspace use. Existing domains keep the region they were added with.
export async function setWorkspaceRegion(env: Env, admin: PlatformAdmin, workspaceId: string, region: string): Promise<void> {
  if (!isSesRegion(region)) throw new RelayError("unknown region");
  await requireWorkspace(env, workspaceId);
  await updateWorkspaceProfile(env, workspaceId, { defaultSesRegion: region });
  await writeAudit(env, { action: "workspace.ses_region", actorUserId: admin.userId, workspaceId, target: workspaceId, data: { region } });
}

// Stops every kind of mail, sign-in codes and receipts included. Unlike a suspension, people keep the console and mail still arrives.
export async function setSendingPaused(env: Env, admin: PlatformAdmin, workspaceId: string, paused: boolean): Promise<void> {
  await requireWorkspace(env, workspaceId);
  await updateWorkspaceProfile(env, workspaceId, { sendingPaused: paused });
  await writeAudit(env, { action: paused ? "workspace.sending_pause" : "workspace.sending_resume", actorUserId: admin.userId, workspaceId, target: workspaceId });
  await refreshWorkspaceLimits(env, workspaceId);
}

// Off sends on the shared reputation again; the tenant stays in AWS, so turning it back on keeps its history.
export async function setSeparateReputation(env: Env, admin: PlatformAdmin, workspaceId: string, on: boolean): Promise<void> {
  await requireWorkspace(env, workspaceId);
  if (on) await startTenants(env, workspaceId);
  else await updateWorkspaceProfile(env, workspaceId, { sesTenants: {} });
  await writeAudit(env, { action: "workspace.separate_reputation", actorUserId: admin.userId, workspaceId, target: workspaceId, data: { on } });
  await refreshWorkspaceLimits(env, workspaceId);
}

// quota 0 means unlimited, matching ClientDO.
export async function setWorkspaceQuota(env: Env, admin: PlatformAdmin, workspaceId: string, quota: number): Promise<void> {
  if (!Number.isInteger(quota) || quota < 0 || quota > MAX_MONTHLY_QUOTA) throw new RelayError("invalid quota");
  await requireWorkspace(env, workspaceId);
  await updateWorkspaceProfile(env, workspaceId, { monthlyMessageQuota: quota });
  await writeAudit(env, { action: "workspace.quota", actorUserId: admin.userId, workspaceId, target: workspaceId, data: { quota } });
  await refreshWorkspaceLimits(env, workspaceId);
}

// 0 means no daily limit. The check runs where mail is queued, so a lower number also stops a campaign mid-run; it carries on the next UTC day.
export async function setWorkspaceDailyQuota(env: Env, admin: PlatformAdmin, workspaceId: string, quota: number): Promise<void> {
  if (!Number.isInteger(quota) || quota < 0 || quota > MAX_MONTHLY_QUOTA) throw new RelayError("invalid quota");
  await requireWorkspace(env, workspaceId);
  await updateWorkspaceProfile(env, workspaceId, { dailyMessageQuota: quota });
  await writeAudit(env, { action: "workspace.daily_quota", actorUserId: admin.userId, workspaceId, target: workspaceId, data: { quota } });
  await refreshWorkspaceLimits(env, workspaceId);
}
export async function workspaceHealth(env: Env, workspaceId: string) {
  await requireWorkspace(env, workspaceId);
  const { sent, bounced, complained, level, reason, rates, overrideUntil, reviewAt } = await clientFor(env, workspaceId).healthSummary(workspaceId);
  return { sent, bounced, complained, level, reason, rates, overrideUntil, reviewAt };
}

// A day's override after the super admin has looked at the segments. It is audited because it lifts the one guard that protects every client's sending reputation.
export async function setHealthOverride(env: Env, admin: PlatformAdmin, workspaceId: string, on: boolean): Promise<number | null> {
  await requireWorkspace(env, workspaceId);
  const until = await clientFor(env, workspaceId).setHealthOverride(workspaceId, on);
  await writeAudit(env, { action: "workspace.health_override", actorUserId: admin.userId, workspaceId, target: workspaceId, data: { on, until } });
  return until;
}

// Super admin only: a binding names a Worker on this deployment, which a tenant must never choose.
export async function setAudienceBinding(
  env: Env,
  admin: PlatformAdmin,
  workspaceId: string,
  appId: string,
  binding: string,
): Promise<{ secret: string | null }> {
  const [row] = await securityDb(env)
    .select({ id: app.id })
    .from(app)
    .where(and(eq(app.id, appId), eq(app.workspaceId, workspaceId)));
  if (!row) throw new RelayError("not found");
  const result = await clientFor(env, workspaceId).setAudienceHook(workspaceId, appId, { kind: "binding", binding });
  await writeAudit(env, { action: "app.audience_hook.set", actorUserId: admin.userId, workspaceId, target: appId, data: { appId } });
  return result;
}

export async function listDeadLetters(env: Env) {
  const rows = await coreDb(env).select().from(deadLetter).orderBy(desc(deadLetter.createdAt)).limit(50);
  if (!rows.length) return [];
  const names = await securityDb(env).select({ id: workspace.id, name: workspace.name }).from(workspace);
  const byId = new Map(names.map((w) => [w.id, w.name]));
  return rows.map((r) => ({
    id: r.id,
    queue: r.queue,
    workspace: r.workspaceId ? (byId.get(r.workspaceId) ?? r.workspaceId) : null,
    reference: r.reference,
    createdAt: r.createdAt,
  }));
}
