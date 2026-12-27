import { and, eq, isNotNull, ne } from "drizzle-orm";
import { coreDb } from "../db/core/client";
import { address, sendingDomain, workspaceProfile } from "../db/core/schema";
import { securityDb } from "../db/security/client";
import { app, workspace } from "../db/security/schema";
import type { Env } from "../env";
import { senderDomainJoin, verifiedSenderWhere } from "./sending-domain";
import { ensureWorkspaceProfile } from "./workspace-profile";
import { DEFAULT_DAILY_QUOTA, DEFAULT_MONTHLY_QUOTA, isSuspended, type WorkspaceStatus } from "../shared/limits";

export const LIMITS_TTL_MS = 300_000;
// A sender miss refreshes only once the snapshot is older than this, so a bad from cannot force a D1 read per send.
export const SENDER_RETRY_MS = 60_000;
// v2 added senders[].appId; a v1 snapshot would refuse every send until it expired.
export const LIMITS_KEY = "limits:v2";

export type WorkspaceLimits = {
  monthlyQuota: number;
  // Missing in snapshots written before the daily limit existed: readers treat it as no daily limit until the snapshot refreshes.
  dailyQuota?: number;
  postalAddress: string | null;
  // Missing in snapshots written before country existed: readers fall back to CA, the rule every workspace had.
  country?: string;
  status: WorkspaceStatus;
  // Both missing in snapshots written before they existed: not paused, and no tenant.
  sendingPaused?: boolean;
  tenants?: Record<string, string>;
  senders: Record<string, { appId: string; name: string | null; replyTo?: string | null; sesRegion: string; personal?: boolean }>;
  fetchedAt: number;
};

// Why nothing may leave this workspace, or null. Every path that sends asks this, for all kinds of mail.
export function sendingStop(limits: Pick<WorkspaceLimits, "status" | "sendingPaused">): "workspace_suspended" | "sending_paused" | null {
  if (isSuspended(limits.status)) return "workspace_suspended";
  return limits.sendingPaused ? "sending_paused" : null;
}

// A missing security row is suspended: a DO never sends for a workspace central does not know.
export async function loadWorkspaceLimits(env: Env, workspaceId: string): Promise<WorkspaceLimits> {
  const [ws] = await securityDb(env).select({ status: workspace.status }).from(workspace).where(eq(workspace.id, workspaceId));
  if (ws) await ensureWorkspaceProfile(env, workspaceId);
  const [profile] = await coreDb(env)
    .select({ quota: workspaceProfile.monthlyMessageQuota, daily: workspaceProfile.dailyMessageQuota, postalAddress: workspaceProfile.physicalAddress, country: workspaceProfile.mailingCountry, paused: workspaceProfile.sendingPaused, tenants: workspaceProfile.sesTenants })
    .from(workspaceProfile)
    .where(eq(workspaceProfile.workspaceId, workspaceId));
  // An archived app cannot send: its addresses are left out, so every send path refuses them as an unknown sender.
  const archived = new Set(
    (await securityDb(env).select({ id: app.id }).from(app).where(and(eq(app.workspaceId, workspaceId), isNotNull(app.archivedAt)))).map((a) => a.id),
  );
  const rows = (await coreDb(env)
    .select({ email: address.email, appId: address.appId, name: address.displayName, replyTo: address.replyTo, sesRegion: sendingDomain.sesRegion, kind: address.kind })
    .from(address)
    .innerJoin(sendingDomain, senderDomainJoin)
    .where(verifiedSenderWhere(workspaceId))).filter((r) => !archived.has(r.appId));
  return {
    monthlyQuota: profile?.quota ?? DEFAULT_MONTHLY_QUOTA,
    dailyQuota: profile?.daily ?? DEFAULT_DAILY_QUOTA,
    postalAddress: profile?.postalAddress ?? null,
    country: profile?.country ?? "CA",
    status: ws?.status ?? "suspended",
    sendingPaused: profile?.paused ?? false,
    tenants: profile?.tenants ?? {},
    senders: Object.fromEntries(rows.map((r) => [r.email, { appId: r.appId, name: r.name, replyTo: r.replyTo, sesRegion: r.sesRegion, personal: r.kind === "personal" }])),
    fetchedAt: Date.now(),
  };
}

/** The workspace's personal mailboxes, or every other address. */
export async function addressIds(env: Env, workspaceId: string, which: "personal" | "shared"): Promise<string[]> {
  const rows = await coreDb(env)
    .select({ id: address.id })
    .from(address)
    .where(and(eq(address.workspaceId, workspaceId), (which === "personal" ? eq : ne)(address.kind, "personal")));
  return rows.map((a) => a.id);
}
